import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync, isCacheRecordPath, mainCheckout, samePath } from "../../shared/git.js"
import { isGeneratedContextsFile, laneTrees, liveContext, liveReasons } from "../dependencies/install-janitor.js"
import type { LaneTree, LiveContext } from "../dependencies/install-janitor.js"
import { releaseLaneLocks } from "../resources/locks.js"
import { loadLaneRules } from "../resources/lanes.js"
import type { LaneRules } from "../resources/lanes.js"
import { WORKTREE_BORROWED, planRemoval, removeWorktree } from "../worktree/worktree-remove.js"
import type { RemovePlan, Removed } from "../worktree/worktree-remove.js"

/**
 * The cleanup after a landing (`lane gate --push --land`, contexts/authority/lanes.md "Gate and land" step 5): once the push of dev
 * succeeded, the lane's worktree is removed to save disk, the branch kept, local and remote. It is the same removal as `starci lane remove`
 * (core/worktree/worktree-remove.ts: the removal lock, every link unlinked as a link, a lstat-checked delete) behind the install janitor's in-use guard
 * (core/dependencies/install-janitor.ts `liveReasons`, told the lane just landed): a removal lock, a lock of the lane, a git operation, a process working
 * inside the worktree, uncommitted work, commits after the landed sha keep it. A worktree kept only because a process works in it (the agent's own shell, a
 * shot's browser), a lock of the moment or a link of another worktree into it holds it leaves the marker too, so the next `lane remove` or janitor run finishes it. The check-cache records under
 * `.starcistacks/cache/` and the generated contexts files (the next gate rewrites them) are no work and
 * are discarded with the worktree.
 *
 * The command runs inside the worktree, and Windows cannot delete a folder a live process stands in. So the process leaves it first (`process.chdir`
 * to the repository's main checkout) and removes in-process, which lets the one line the command prints be true. A node_modules delete can still hit
 * EBUSY, EPERM or ENOTEMPTY while an antivirus scans (or a shell of the caller stands in the folder): the removal is retried with backoff, and when
 * it still fails a marker is left in `<lanes>/_land-cleanup/<lane>.json` for the next `starci lane remove` (which clears it), the next landing
 * (`sweepEarlierLandings`) or the next `starci lane prune-installs --execute` (the janitor, `sweepCleanupMarkers`), never failing the landing. This module
 * never throws.
 */

/** What the cleanup did: the one line printed, and the data of it. */
export interface LandCleanup {
    readonly removed: boolean
    /** `worktree removed` or `kept: <reason>`. */
    readonly line: string
    /** The marker left for a later removal, when the worktree was busy. */
    readonly marker?: string
}

/** What a marker says. */
export interface CleanupMarker {
    readonly lane: string
    readonly worktree: string
    readonly branch: string
    /** The lane's own sha at the landing: the janitor guard keeps the worktree when its branch moved past it. */
    readonly laneSha: string
    readonly at: string
    readonly reason: string
}

/** The seams of a cleanup, real by default; the specs hand in their own. */
export interface CleanupDeps {
    /** Leaves the worktree: the process's working folder becomes `folder`. */
    readonly leave: (folder: string) => void
    readonly sleep: (ms: number) => Promise<void>
    readonly remove: (plan: RemovePlan, lane: string) => Promise<Removed>
    /** The live context the in-use guard reads (the process table, the locks). */
    readonly live: (dir: string, rules: LaneRules) => Promise<LiveContext>
    readonly attempts: number
    readonly baseMs: number
    readonly capMs: number
}

export const realCleanupDeps: CleanupDeps = {
    leave: (folder) => {
        process.chdir(folder)
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    remove: (plan, lane) => removeWorktree(plan, lane, () => undefined),
    live: liveContext,
    attempts: 6,
    baseMs: 500,
    capMs: 8000,
}

/** The folder of the markers. */
export const markerFolder = (dir: string): string => join(dir, "_land-cleanup")

const markerFile = (dir: string, lane: string): string => join(markerFolder(dir), `${lane}.json`)

/** Errors a host throws while it still holds a file: an antivirus scan, a shell standing in the folder. */
const TRANSIENT = new Set(["EBUSY", "EPERM", "ENOTEMPTY", "EACCES", "EMFILE"])

/** The code of an error when it is a busy host, else undefined. */
export const transientCode = (error: unknown): string | undefined => {
    const code = error instanceof Error && "code" in error ? String(error.code) : undefined
    if (code !== undefined && TRANSIENT.has(code)) return code
    const found = /\b(EBUSY|EPERM|ENOTEMPTY|EACCES)\b/.exec(error instanceof Error ? error.message : String(error))
    return found?.[1]
}

/** The first line of an error, short enough for the one line printed. */
const firstLine = (error: unknown): string => ((error instanceof Error ? error.message : String(error)).split(/\r?\n/)[0] ?? "").slice(0, 600)

/** Writes the marker of a worktree that could not be removed yet. */
const leaveMarker = (dir: string, marker: CleanupMarker): string => {
    mkdirSync(markerFolder(dir), { recursive: true })
    const file = markerFile(dir, marker.lane)
    writeFileSync(file, `${JSON.stringify(marker, null, 2)}\n`)
    return file
}

/** The markers of the lanes folder, unreadable files skipped. */
export const readMarkers = (dir: string): CleanupMarker[] => {
    let names: string[]
    try {
        names = readdirSync(markerFolder(dir))
    } catch {
        return []
    }
    return names.flatMap((name) => {
        try {
            const marker = JSON.parse(readFileSync(join(markerFolder(dir), name), "utf8")) as Partial<CleanupMarker>
            return typeof marker.lane === "string" && typeof marker.worktree === "string" ? [{ lane: marker.lane, worktree: marker.worktree, branch: marker.branch ?? "", laneSha: marker.laneSha ?? "", at: marker.at ?? "", reason: marker.reason ?? "" }] : []
        } catch {
            return []
        }
    })
}

/** Deletes the marker of a lane (its worktree is gone, or `lane remove` took it). */
export const clearMarker = (dir: string, lane: string): void => {
    rmSync(markerFile(dir, lane), { force: true })
}

/** Deletes the markers that name `worktree` (`lane remove` took it): the folder is gone, nothing is left to retry. */
export const clearMarkersOf = (dir: string, worktree: string): void => {
    for (const marker of readMarkers(dir)) if (samePath(marker.worktree, worktree)) clearMarker(dir, marker.lane)
}

/** The lane worktree at `path` as the janitor sees it, or undefined when it is none (the main checkout, a `_` folder, a folder outside the lanes folder, a non-lane branch). */
const treeAt = (dir: string, path: string): LaneTree | undefined => laneTrees(dir).find((tree) => samePath(tree.path, path))

/** The path of a `git status --porcelain` line, whether or not its leading space survived the capture. */
const pathOf = (line: string): string => line.replace(/^\s*\S+\s+/u, "").replace(/^"|"$/gu, "")

/** True for a change a landed worktree may lose: the check-cache records and the generated contexts files (the next gate rewrites them). */
const isCacheChange = (line: string): boolean => isCacheRecordPath(pathOf(line)) || isGeneratedContextsFile(pathOf(line))

/**
 * Whether a reason the in-use guard gave passes by itself: a process working in the folder (the agent's own shell, a shot's browser), another removal, a slot or
 * a git operation of the moment. Work and commits after the landed sha do not pass; the lane's owner decides about them.
 */
const isPassing = (reason: string): boolean => /^(?:pid \d+ |being removed by |lane \S+ holds |a git operation is under way|the process table could not be read)/u.test(reason)

/** Another worktree still links into this one: that passes once its lane installs for itself or goes, so the marker stays for the next sweep. */
const isBorrowed = (error: unknown): boolean => error instanceof Refusal && error.code === WORKTREE_BORROWED

/**
 * The result of one removal attempt chain: removed, kept for a reason that stays until someone acts (`kept`), kept because the worktree is in use right now
 * (`held`: the next `lane remove` or janitor run finishes it), or busy past the retries.
 */
type Attempt = { readonly state: "removed" } | { readonly state: "kept"; readonly reason: string } | { readonly state: "held"; readonly reason: string } | { readonly state: "busy"; readonly reason: string }

/** The removal alone, retried with backoff while the host keeps a file of it busy; undefined once it is done. */
const removeRetrying = async (plan: Parameters<CleanupDeps["remove"]>[0], lane: string, deps: CleanupDeps): Promise<Attempt | undefined> => {
    let last: Attempt | undefined
    for (let tried = 1; tried <= deps.attempts; tried += 1) {
        try {
            await deps.remove(plan, lane)
            return undefined
        } catch (error) {
            const reason = firstLine(error)
            if (isBorrowed(error)) return { state: "held", reason }
            const code = transientCode(error)
            if (code === undefined) return { state: "kept", reason }
            last = { state: "busy", reason: `${code} after ${String(tried)} attempt(s): ${reason}` }
            if (tried < deps.attempts) await deps.sleep(Math.min(deps.capMs, deps.baseMs * 2 ** (tried - 1)))
        }
    }
    return last
}

/**
 * Judges and removes the worktree of `tree` from `main`: the in-use guard first, then the plan (refusing a non-cache tracked change that appeared since),
 * then the removal retried with backoff on a busy host, then the lane's locks let go. `main` is where this process stands (never inside the worktree).
 * Never throws.
 */
const attempt = async (tree: LaneTree, given: { readonly dir: string; readonly main: string; readonly laneSha: string; readonly rules: LaneRules }, deps: CleanupDeps): Promise<Attempt> => {
    try {
        const reasons = liveReasons(tree, await deps.live(given.dir, given.rules), given.laneSha === "" ? undefined : given.laneSha, Date.now(), true)
        if (reasons.length > 0) return { state: reasons.every(isPassing) ? "held" : "kept", reason: reasons.join("; ") }
        const plan = await planRemoval(tree.path, given.main, true)
        const work = plan.dirty.filter((line) => !isCacheChange(line))
        if (work.length > 0) return { state: "kept", reason: `uncommitted work (${work.slice(0, 3).map(pathOf).join(", ")})` }
        const failed = await removeRetrying(plan, tree.lane, deps)
        if (failed !== undefined) return failed
        releaseLaneLocks(tree.lane, `land cleanup (pid ${String(process.pid)})`)
        return { state: "removed" }
    } catch (error) {
        return { state: isBorrowed(error) ? "held" : "kept", reason: firstLine(error) }
    }
}

/**
 * The cleanup of a landed lane: remove `root` (the worktree the command runs in) unless `keep` or the guard holds it. Returns the line to print.
 * `laneSha` is the lane's own sha at the landing, `dir` the lanes folder.
 */
export const cleanupLanded = async (given: { readonly root: string; readonly lane: string; readonly branch: string; readonly laneSha: string; readonly dir: string; readonly keep: boolean }, deps: CleanupDeps = realCleanupDeps): Promise<LandCleanup> => {
    if (given.keep) return { removed: false, line: `kept: --keep given; remove it when you are done with \`starci lane remove ${given.root} --execute\` (the disk warning of lane gate lists landed worktrees left behind)` }
    try {
        const tree = treeAt(given.dir, given.root)
        if (tree === undefined) return { removed: false, line: `kept: ${given.root} is not a lane worktree under the lanes folder ${given.dir}` }
        // The folder this process stands in cannot be deleted on Windows: stand in the main checkout, and read it before leaving.
        const main = await mainCheckout(given.root)
        deps.leave(main)
        const rules = loadLaneRules()
        const done = await attempt(tree, { dir: given.dir, main, laneSha: given.laneSha, rules }, deps)
        if (done.state === "removed") {
            clearMarker(given.dir, tree.lane)
            return { removed: true, line: "worktree removed" }
        }
        if (done.state === "kept") return { removed: false, line: `kept: ${done.reason}${done.reason.includes("uncommitted work (") ? `; ${tree.path} holds non-generated changes the landing did not take: commit or discard them, then \`starci lane remove ${tree.path} --execute\`` : ""}` }
        const held = done.state === "held"
        try {
            const marker = leaveMarker(given.dir, { lane: tree.lane, worktree: tree.path, branch: given.branch, laneSha: given.laneSha, at: new Date().toISOString(), reason: done.reason })
            return { removed: false, line: held ? `kept: ${done.reason}; marked for the next lane remove or janitor run` : `kept: busy (${done.reason}); marked for the next lane remove or janitor run`, marker }
        } catch (error) {
            return { removed: false, line: `kept: ${held ? "" : "busy "}(${done.reason}); the marker could not be written (${firstLine(error)}): run starci lane remove ${tree.path} --execute` }
        }
    } catch (error) {
        return { removed: false, line: `kept: ${firstLine(error)}` }
    }
}

/** What a sweep of the markers did to one. */
export interface SweptMarker {
    readonly lane: string
    readonly worktree: string
    /** `gone` (nothing there any more), `removed`, `kept` with why, or `later` (the time of the sweep was up before it was judged). */
    readonly state: "gone" | "removed" | "kept" | "later"
    readonly reason?: string
}

/** The bounds of one sweep. */
export interface SweepLimits {
    /** The worktree the caller deals with itself: its marker is passed over. */
    readonly except?: string
    /** No marker is judged after this many milliseconds; a removal under way ends. */
    readonly budgetMs?: number
}

/** Why a marker proves too little to remove its worktree, or undefined: without the landed sha nobody can say that no commit came after it. */
const unproven = (marker: CleanupMarker): string | undefined => {
    if (marker.laneSha === "") return "its marker names no landed sha"
    return captureGitSync(["cat-file", "-e", `${marker.laneSha}^{commit}`], marker.worktree).exitCode === 0 ? undefined : `the landed sha ${marker.laneSha.slice(0, 10)} is not in its repository`
}

/**
 * The janitor's side of a marker (`starci lane prune-installs --execute`, and each landing for the ones before it): each marked worktree, the oldest
 * first, is judged and removed as the cleanup did, from `main`; one that is gone only loses its marker, one still busy or live keeps it for the next
 * sweep. The process table is read once for all, and again for a worktree about to be removed. Only this process is spared: a worktree the caller's own
 * shell stands in is another lane's, and it is in use. Never throws.
 */
export const sweepCleanupMarkers = async (dir: string, main: string, rules: LaneRules, deps: CleanupDeps = realCleanupDeps, limits: SweepLimits = {}): Promise<SweptMarker[]> => {
    const strict: CleanupDeps = { ...deps, live: async (folder, given) => ({ ...(await deps.live(folder, given)), spared: new Set([process.pid]) }) }
    const markers = readMarkers(dir)
        .filter((marker) => limits.except === undefined || !samePath(marker.worktree, limits.except))
        .sort((left, right) => left.at.localeCompare(right.at))
    const until = limits.budgetMs === undefined ? Infinity : Date.now() + limits.budgetMs
    let live: Promise<LiveContext> | undefined
    const liveOnce = (): Promise<LiveContext> => {
        live ??= strict.live(dir, rules)
        return live
    }
    const sweepOne = async (marker: CleanupMarker): Promise<Pick<SweptMarker, "state" | "reason">> => {
        if (!existsSync(marker.worktree)) return { state: "gone" }
        if (Date.now() >= until) return { state: "later" }
        const tree = treeAt(dir, marker.worktree)
        if (tree === undefined) return { state: "kept", reason: "the folder is no lane worktree of the lanes folder any more" }
        const reason = unproven(marker) ?? liveReasons(tree, await liveOnce(), marker.laneSha, Date.now(), true).join("; ")
        if (reason !== "") return { state: "kept", reason }
        const done = await attempt(tree, { dir, main, laneSha: marker.laneSha, rules }, strict)
        return done.state === "removed" ? { state: "removed" } : { state: "kept", reason: done.reason }
    }
    const swept: SweptMarker[] = []
    for (const marker of markers) {
        const done = await sweepOne(marker).catch((error: unknown) => ({ state: "kept" as const, reason: firstLine(error) }))
        if (done.state === "gone" || done.state === "removed") clearMarker(dir, marker.lane)
        swept.push({ lane: marker.lane, worktree: marker.worktree, ...done })
    }
    return swept
}

/** How long a landing goes on judging the worktrees of earlier ones. */
const LANDING_SWEEP_MS = 60_000

/**
 * A landing finishes what earlier ones left: their marked worktrees, `root` (its own) aside. A busy one is tried twice, not six times, since the next
 * landing asks again. Never throws: the landing stands whatever happens here.
 */
export const sweepEarlierLandings = async (given: { readonly root: string; readonly dir: string }, deps: CleanupDeps = { ...realCleanupDeps, attempts: 2 }, budgetMs: number = LANDING_SWEEP_MS): Promise<SweptMarker[]> => {
    try {
        return await sweepCleanupMarkers(given.dir, process.cwd(), loadLaneRules(), deps, { except: given.root, budgetMs })
    } catch {
        return []
    }
}

/** The lines a landing prints of its sweep: what went, and what stays with why. None when no marker was left. */
export const describeSweep = (swept: readonly SweptMarker[]): string[] => {
    const named = (state: SweptMarker["state"]): SweptMarker[] => swept.filter((one) => one.state === state)
    const gone = [...named("removed"), ...named("gone")]
    const later = named("later").length
    return [
        ...(gone.length === 0 ? [] : [`earlier landings: cleared ${gone.map((one) => one.lane).join(", ")}`]),
        ...named("kept").map((one) => `earlier landings: ${one.lane} kept (${one.reason ?? ""}): ${one.worktree}`),
        ...(later === 0 ? [] : [`earlier landings: ${String(later)} not judged, the time was up; the next landing goes on`]),
    ]
}
