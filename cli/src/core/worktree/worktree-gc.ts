import { existsSync, readdirSync, realpathSync, statSync } from "node:fs"
import { join, relative, resolve, sep } from "node:path"
import { git, gitCommonDir, isAncestor, mainCheckout, samePath } from "../../shared/git.js"
import { Refusal } from "../../shared/errors.js"
import { pruneVerifyWorktrees } from "../testing/clean-verify.js"
import { removeWorktreeFolder } from "../landing/land.js"
import { openExistingLedger, openCore, projectDir } from "../../shared/state/ledger.js"
import { inOrder } from "../../shared/sequential.js"
import { busyDue, busyRecordOf, clearBusy, recordBusy, recordWorktreeEvent } from "./worktree-busy.js"
import { listProcesses } from "../../shared/process-table.js"
import { processBlockReason } from "./reap.js"
import { inspectRemnant, preserveCheckout, quarantineRemnant } from "./worktree-preserve.js"

export type WorktreeKind = "package" | "orphan"

/** One worktree the collector judged: whose it is, why it is due (or why it stays), and what a gc did to it. */
export interface GcEntry {
    readonly path: string
    readonly kind: WorktreeKind
    readonly owner: string | null
    readonly due: boolean
    readonly reason: string
    readonly preserved: string | null
    readonly removed: boolean
    readonly detail: string
    /** True when the folder was left busy (something holds it) for a later gc to retry with backoff (core/worktree/worktree-busy.ts). */
    readonly busy?: boolean
    /** A selected path failed a scope or liveness guard; no removal is attempted. */
    readonly blocked?: boolean
    /** An explicitly selected Git-less remnant was retained whole under verified project custody. */
    readonly quarantine?: "complete" | "held" | "changed"
}

export interface Listed {
    readonly path: string
    readonly branch: string | null
}

/** The linked worktrees git lists for a repository (its main checkout aside). */
export const listWorktrees = async (root: string): Promise<Listed[]> => {
    const out = await git(root, ["worktree", "list", "--porcelain"])
    const main = await mainCheckout(root)
    return out
        .split(/\r?\n\r?\n/)
        .map((block) => ({ path: /^worktree (.+)$/m.exec(block)?.[1]?.trim() ?? "", branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1]?.trim() ?? null }))
        .filter((entry) => entry.path !== "" && !samePath(entry.path, main))
}

/** `path` relative to `folder` with forward slashes, or undefined when it lies outside it. */
export const inside = (folder: string, path: string): string | undefined => {
    const rel = relative(folder, path)
    return rel === "" || rel.startsWith("..") || rel.includes(":") ? undefined : rel.split(sep).join("/")
}

/** Canonical Git identity, including when a caller reaches a repository through a directory link. */
export const sameRepository = async (left: string, right: string): Promise<boolean> => {
    try {
        return samePath(realpathSync(await gitCommonDir(left)), realpathSync(await gitCommonDir(right)))
    } catch {
        return false
    }
}

/** How long an unlisted folder under the state worktrees folder must be untouched to count as a remnant: one git is still making is listed within moments. */
const REMNANT_QUIET_MS = 10 * 60_000

/** A collector entry, including whether the path is a remnant. */
type Collected = GcEntry & { readonly remnant?: boolean }

/** The entry a collector run reports, without the routing fields it was collected with. */
const reported = (entry: Collected): GcEntry => ({
    path: entry.path,
    kind: entry.kind,
    owner: entry.owner,
    due: entry.due,
    reason: entry.reason,
    preserved: entry.preserved,
    removed: entry.removed,
    detail: entry.detail,
    ...(entry.busy === undefined ? {} : { busy: entry.busy }),
    ...(entry.blocked === undefined ? {} : { blocked: entry.blocked }),
    ...(entry.quarantine === undefined ? {} : { quarantine: entry.quarantine }),
})

/** Git-less folders are reported for explicit quarantine, never deleted by a sweep. */
const remnantsUnder = (repo: string, listed: readonly Listed[], now = false): Collected[] => {
    const state = join(projectDir(repo), "worktrees")
    if (!existsSync(state)) return []
    const folders = (at: string): string[] => readdirSync(at, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(at, entry.name))
    return folders(state)
        .filter((path) => !existsSync(join(path, ".git")) && !listed.some((entry) => samePath(entry.path, path)) && (now || Date.now() - statSync(path).mtimeMs > REMNANT_QUIET_MS))
        .map((path) => ({ path, kind: "orphan", owner: null, due: true, reason: "git no longer lists it: a removal stopped half way", preserved: null, removed: false, detail: "", remnant: true }))
}

/** The package edit worktrees of this Git repository whose handed-off head is on main. */
const landedPackages = async (root: string): Promise<GcEntry[]> => {
    const machine = openCore()
    let rows: Record<string, unknown>[]
    try {
        rows = machine.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'package_handoffs'").get() === undefined ? [] : machine.prepare("SELECT branch, head, harness, worktree FROM package_handoffs").all()
    } finally {
        machine.close()
    }
    const found = await inOrder(rows, async (row): Promise<GcEntry | undefined> => {
        const harness = String(row.harness)
        const worktree = String(row.worktree)
        if (!existsSync(worktree) || !(await sameRepository(root, harness)) || !(await sameRepository(root, worktree))) return undefined
        const branch = await git(worktree, ["branch", "--show-current"])
        if (branch !== String(row.branch) || (await git(worktree, ["rev-parse", "HEAD"])) !== String(row.head)) return undefined
        const landed = await isAncestor(harness, String(row.head), "main")
        return { path: worktree, kind: "package", owner: String(row.branch), due: landed, reason: landed ? `${String(row.branch)} is on main` : `${String(row.branch)} is not landed yet`, preserved: null, removed: false, detail: "" }
    })
    return found.filter((entry): entry is GcEntry => entry !== undefined)
}

/** Explicit paths are an exclusive selection; caller identifies the directory invoking the verb. */
export interface GcSelection {
    readonly paths?: readonly string[]
    readonly caller?: string
}

const canonical = (path: string): string => realpathSync(resolve(path))
const contains = (folder: string, path: string): boolean => samePath(folder, path) || inside(folder, path) !== undefined

/** Why a selected path is neither a listed linked worktree of this repository nor a proven project remnant; undefined when it is one. */
const provenanceGap = async (root: string, path: string, actual: string, entry: Listed | undefined): Promise<string | undefined> => {
    if (entry !== undefined) return (await sameRepository(root, actual)) ? undefined : "selected path is not a listed linked worktree of this repository"
    try {
        inspectRemnant(root, path)
        return undefined
    } catch (error: unknown) {
        return `selected path is not a listed linked worktree or a proven project remnant: ${error instanceof Error ? error.message : "provenance unavailable"}`
    }
}

/** Why a selected path still has a live holder: a process working in it, or an unreadable process inventory. */
const liveReason = (actual: string, processes: Awaited<ReturnType<typeof listProcesses>>): string | undefined =>
    (typeof processes === "string" ? "process inventory unavailable; liveness cannot be proved" : processBlockReason(actual, processes))

/** One explicitly selected path: blocked when it is protected or live, else due with its owner's judgement or as a project remnant. */
const selectOne = async (requested: string, found: { readonly root: string; readonly listed: readonly Listed[]; readonly known: readonly Collected[]; readonly selection: GcSelection; readonly main: string; readonly callers: readonly string[]; readonly processes: Awaited<ReturnType<typeof listProcesses>> }): Promise<Collected> => {
    const { root, listed, known, selection, main, callers, processes } = found
    const path = resolve(selection.caller ?? process.cwd(), requested)
    const base: Collected = { path, kind: "orphan", owner: null, due: false, reason: "", preserved: null, removed: false, detail: "" }
    const blocked = (reason: string): Collected => ({ ...base, reason, blocked: true })
    if (!existsSync(path)) return blocked("selected path does not exist")
    const actual = canonical(path)
    if (samePath(main, actual)) return blocked("the primary checkout is protected")
    if (callers.some((caller) => contains(actual, caller))) return blocked("the caller's checkout is protected")
    const entry = listed.find((one) => existsSync(one.path) && samePath(canonical(one.path), actual))
    const unprovable = await provenanceGap(root, path, actual, entry)
    if (unprovable !== undefined) return blocked(unprovable)
    const owner = entry === undefined ? undefined : known.find((one) => samePath(one.path, entry.path))
    if (owner !== undefined && !owner.due) return blocked(owner.reason)
    const held = liveReason(actual, processes)
    if (held !== undefined) return blocked(held)
    return { ...base, ...owner, path: entry?.path ?? path, due: true, reason: entry === undefined ? "explicitly selected project remnant; quarantine all bytes and unlink dependency links without deleting" : "explicitly selected linked worktree; preserve its work and references before removal", ...(entry === undefined ? { remnant: true } : {}) }
}

const selectedPaths = async (root: string, listed: readonly Listed[], known: readonly Collected[], selection: GcSelection): Promise<Collected[]> => {
    const main = canonical(await mainCheckout(root))
    const callers = [canonical(process.cwd()), canonical(selection.caller ?? process.cwd())]
    const processes = await listProcesses(true)
    return inOrder([...new Set(selection.paths ?? [])], async (requested): Promise<Collected> => {
        return selectOne(requested, { root, listed, known, selection, main, callers, processes })
    })
}

/** The busy record of a worktree folder in the ledger of `root`, if one is held. */
const busyOf = (root: string, path: string): ReturnType<typeof busyRecordOf> => {
    const db = openExistingLedger(root)
    try {
        return db === undefined ? undefined : busyRecordOf(db, path)
    } finally {
        db?.close()
    }
}

/** An explicitly selected project remnant: every byte quarantined (re-judged first), recorded as a gc event. */
const quarantineSelected = async (root: string, found: { readonly collected: Collected; readonly entry: GcEntry; readonly selection: GcSelection }): Promise<GcEntry> => {
    const { collected, entry, selection } = found
    const custody = await quarantineRemnant(root, entry.path, async () => {
        const fresh = (await selectedPaths(root, await listWorktrees(root), [collected], { paths: [entry.path], caller: selection.caller ?? process.cwd() }))[0]
        if (fresh === undefined || fresh.blocked === true || !fresh.due) throw new Refusal("WORKTREE_GC_BLOCKED", fresh?.reason ?? "selected remnant scope cannot be proved; nothing moved")
    })
    const result = { ...entry, preserved: custody.directory, removed: custody.removed, quarantine: custody.quarantine, detail: custody.detail }
    const db = openExistingLedger(root)
    try {
        if (db !== undefined) recordWorktreeEvent(db, "worktree-gc", entry.owner, result)
    } finally {
        db?.close()
    }
    return result
}

/** The selected path as it stands now, when it became blocked since it was judged; undefined while it still may go. */
const blockedNow = async (root: string, collected: Collected, selection: GcSelection): Promise<GcEntry | undefined> => {
    const [fresh] = await selectedPaths(root, await listWorktrees(root), [collected], { paths: [collected.path], caller: selection.caller ?? process.cwd() })
    if (fresh === undefined || fresh.remnant !== collected.remnant) return { ...reported(collected), blocked: true, due: false, reason: "worktree registration changed" }
    return fresh.blocked === true ? reported(fresh) : undefined
}

/** A folder left busy waits for its backoff: the entry says so, and nothing is preserved again or tried before then. */
const busyHold = (root: string, entry: GcEntry, now: boolean): GcEntry | undefined => {
    const busy = busyOf(root, entry.path)
    if (busy !== undefined && !now && !busyDue(busy) && existsSync(entry.path)) {
        const holdersSuffix = busy.holders === "" ? "" : `; ${busy.holders}`
        return { ...entry, due: false, busy: true, detail: `left busy (attempt ${String(busy.attempt)}${holdersSuffix}); retried from ${busy.nextAt}` }
    }
    return undefined
}

/** Keep a live checkout in place. Check it again after making the recovery copy. */
const collect = async (root: string, collected: Collected, selection: GcSelection, now: boolean): Promise<GcEntry> => {
    const entry = reported(collected)
    if (!entry.due) return entry
    const waiting = busyHold(root, entry, now)
    if (waiting !== undefined) return waiting
    const blocked = await blockedNow(root, collected, selection)
    if (blocked !== undefined) return blocked
    if (collected.remnant === true) {
        if (!selection.paths?.length) throw new Refusal("WORKTREE_PRESERVE_UNSAFE", "existing folder lacks Git metadata; select it explicitly for quarantine")
        return quarantineSelected(root, { collected, entry, selection })
    }
    const snapshot = await preserveCheckout(root, entry.path)
    if (snapshot === null) return { ...entry, blocked: true, detail: "checkout disappeared before preservation" }
    const removal = await removeWorktreeFolder(root, entry.path, () => snapshot.verify())
    const result = { ...entry, preserved: snapshot.directory, ...removal }
    if (removal.busy) {
        recordBusy(root, { path: entry.path, repo: root, owner: entry.owner, kind: entry.kind, holders: removal.detail, detail: removal.detail })
    }
    const db = openExistingLedger(root)
    try {
        if (db !== undefined) {
            if (removal.removed) clearBusy(db, entry.path, removal.detail)
            recordWorktreeEvent(db, "worktree-gc", entry.owner, result)
        }
    } finally {
        db?.close()
    }
    return result
}

/** Only registered retired projects can release their state checkouts without an explicit selection. */
const retired = (root: string): boolean => {
    const machine = openCore()
    try {
        return machine.prepare("SELECT repo_root FROM ledgers WHERE state = 'retired'").all().some((row) => samePath(String(row.repo_root), root))
    } finally {
        machine.close()
    }
}

const stateCheckouts = (root: string, listed: readonly Listed[]): GcEntry[] => {
    const state = join(projectDir(root), "worktrees")
    return listed.filter((entry) => inside(state, entry.path) !== undefined)
        .map(({ path }) => ({ path, kind: "orphan", owner: null, due: true, reason: "its project is retired", preserved: null, removed: false, detail: "" }))
}

export const retireWorktrees = async (root: string): Promise<GcEntry[]> =>
    inOrder(stateCheckouts(root, await listWorktrees(root)), async (entry) => collect(root, entry, {}, false))

/** An explicit selection is exclusive. Automatic collection is limited to landed packages and retired state checkouts. */
export const worktreeGc = async (root: string, dryRun: boolean, now = false, selection: GcSelection = {}): Promise<GcEntry[]> => {
    const listed = await listWorktrees(root)
    const packages = await landedPackages(root)
    const explicit = (selection.paths?.length ?? 0) > 0
    const judged = explicit
        ? await selectedPaths(root, listed, packages, selection)
        : [...packages, ...(retired(root) ? stateCheckouts(root, listed) : []), ...remnantsUnder(root, listed, now)]
    if (dryRun || (explicit && judged.some((entry) => entry.blocked === true))) return judged.map(reported)
    const done = await inOrder(judged, async (entry) => collect(root, entry, selection, now))
    if (explicit) return done
    const verify = (await pruneVerifyWorktrees(root, true)).map((path): GcEntry => ({ path, kind: "orphan", owner: null, due: true, reason: "a clean-verify checkout whose verifier is gone", preserved: null, removed: true, detail: "pruned" }))
    return [...done, ...verify]
}
