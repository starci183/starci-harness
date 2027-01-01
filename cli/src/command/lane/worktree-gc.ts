import { existsSync, readdirSync, realpathSync, statSync } from "node:fs"
import { join, relative, resolve, sep } from "node:path"
import { git, gitCommonDir, mainCheckout, samePath } from "../../shared/git.js"
import { Refusal } from "../../shared/errors.js"
import { removeWorktreeFolder } from "./land-checkout.js"
import { openExistingLedger, openCore, projectDir } from "../../shared/state/ledger.js"
import { inOrder } from "../../shared/sequential.js"
import { busyDue, busyRecordOf, clearBusy, recordBusy, recordWorktreeEvent } from "./worktree-busy.js"
import { listProcesses } from "../../shared/process-table.js"
import { processBlockReason } from "./worktree-reap.js"
import { landedWorktrees } from "./worktree-landed.js"
import { inspectRemnant, preserveCheckout, quarantineRemnant } from "./worktree-preserve.js"

/** `orphan`: of a retired project or no longer listed by git. `linked`: a worktree of this repository, collected when its work is in the trunk. */
export type WorktreeKind = "orphan" | "linked"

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
    /** True when the folder was left busy (something holds it) for a later gc to retry with backoff (command/lane/worktree-busy.ts). */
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
const selectOne = async (requested: string, found: { readonly root: string; readonly listed: readonly Listed[]; readonly selection: GcSelection; readonly main: string; readonly callers: readonly string[]; readonly processes: Awaited<ReturnType<typeof listProcesses>> }): Promise<Collected> => {
    const { root, listed, selection, main, callers, processes } = found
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
    const held = liveReason(actual, processes)
    if (held !== undefined) return blocked(held)
    return { ...base, path: entry?.path ?? path, due: true, reason: entry === undefined ? "explicitly selected project remnant; quarantine all bytes and unlink dependency links without deleting" : "explicitly selected linked worktree; preserve its work and references before removal", ...(entry === undefined ? { remnant: true } : {}) }
}

const selectedPaths = async (root: string, listed: readonly Listed[], selection: GcSelection): Promise<Collected[]> => {
    const main = canonical(await mainCheckout(root))
    const callers = [canonical(process.cwd()), canonical(selection.caller ?? process.cwd())]
    const processes = await listProcesses(true)
    return inOrder([...new Set(selection.paths ?? [])], async (requested): Promise<Collected> => {
        return selectOne(requested, { root, listed, selection, main, callers, processes })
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
const quarantineSelected = async (root: string, found: { readonly entry: GcEntry; readonly selection: GcSelection }): Promise<GcEntry> => {
    const { entry, selection } = found
    const custody = await quarantineRemnant(root, entry.path, async () => {
        const fresh = (await selectedPaths(root, await listWorktrees(root), { paths: [entry.path], caller: selection.caller ?? process.cwd() }))[0]
        if (fresh === undefined || fresh.blocked === true || !fresh.due) throw new Refusal("LANE_GC_BLOCKED", fresh?.reason ?? "selected remnant scope cannot be proved; nothing moved")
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
    const [fresh] = await selectedPaths(root, await listWorktrees(root), { paths: [collected.path], caller: selection.caller ?? process.cwd() })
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

/** The linked worktrees of the repository, each with the reason it may go or stays. */
const linkedWorktrees = async (root: string, selection: GcSelection, only?: string): Promise<Collected[]> => {
    const processes = await listProcesses(true)
    if (typeof processes === "string") throw new Refusal("LANE_GC_BLOCKED", `the processes of this computer could not be read, so nobody can say which worktree is in use: ${processes}`)
    const callers = [canonical(process.cwd()), canonical(selection.caller ?? process.cwd())]
    const found = await landedWorktrees(root, { processes, callers, ...(only === undefined ? {} : { only }) })
    return found.map(({ path, branch, due, reason }) => ({ path, kind: "linked", owner: branch, due, reason, preserved: null, removed: false, detail: "" }))
}

/** Removes a worktree whose work is in the trunk, judged once more right before: it holds nothing to preserve, and its branch stays. */
const collectLinked = async (root: string, entry: GcEntry, selection: GcSelection): Promise<GcEntry> => {
    const removal = await removeWorktreeFolder(root, entry.path, async () => {
        const fresh = (await linkedWorktrees(root, selection, entry.path))[0]
        if (fresh?.due !== true) throw new Refusal("LANE_GC_BLOCKED", fresh?.reason ?? "git no longer lists it")
    })
    const result = { ...entry, ...removal }
    if (removal.busy) recordBusy(root, { path: entry.path, repo: root, owner: entry.owner, kind: entry.kind, holders: removal.detail, detail: removal.detail })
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

/** Keep a live checkout in place. Check it again after making the recovery copy. */
const collect = async (root: string, collected: Collected, selection: GcSelection, now: boolean): Promise<GcEntry> => {
    const entry = reported(collected)
    if (!entry.due) return entry
    const waiting = busyHold(root, entry, now)
    if (waiting !== undefined) return waiting
    if (entry.kind === "linked") return collectLinked(root, entry, selection)
    const blocked = await blockedNow(root, collected, selection)
    if (blocked !== undefined) return blocked
    if (collected.remnant === true) {
        if (!selection.paths?.length) throw new Refusal("WORKTREE_PRESERVE_UNSAFE", "existing folder lacks Git metadata; select it explicitly for quarantine")
        return quarantineSelected(root, { entry, selection })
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

/** What a run without a selection judges. */
const collectable = async (root: string, listed: readonly Listed[], selection: GcSelection, now: boolean): Promise<Collected[]> => {
    const state = retired(root) ? stateCheckouts(root, listed) : []
    const linked = listed.length === state.length ? [] : await linkedWorktrees(root, selection)
    return [...state, ...remnantsUnder(root, listed, now), ...linked.filter(({ path }) => !state.some((entry) => samePath(entry.path, path)))]
}

/** An explicit selection is exclusive. Without one every linked worktree is judged, with the state checkouts of a retired project and the remnants. */
export const worktreeGc = async (root: string, dryRun: boolean, now = false, selection: GcSelection = {}): Promise<GcEntry[]> => {
    const listed = await listWorktrees(root)
    const explicit = (selection.paths?.length ?? 0) > 0
    const judged = explicit
        ? await selectedPaths(root, listed, selection)
        : await collectable(root, listed, selection, now)
    if (dryRun || (explicit && judged.some((entry) => entry.blocked === true))) return judged.map(reported)
    const done = await inOrder(judged, async (entry) => collect(root, entry, selection, now))
    return done
}
