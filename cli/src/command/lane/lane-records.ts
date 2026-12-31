import { existsSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { CHECK_CACHE_DIR, HARNESS_CACHE_DIR, captureGit, isCacheRecordPath, trackedChanges } from "../../shared/git.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"

/** What a gate committed of the check cache records it wrote. */
export interface RecordsCommit {
    /** The records committed, relative to the worktree. Empty when there was none. */
    readonly files: readonly string[]
    /** The commit that carries them, when one was made. */
    readonly sha?: string
}

/** The committed check cache folder of each profile: an app's `.starcistacks/cache` (contexts/work/lane.md), the harness's `.cache` (contexts/work/lane.md). */
export const cacheFolderOf = (profile: LandProfileName): string => (profile === "harness" ? HARNESS_CACHE_DIR : CHECK_CACHE_DIR).replace(/[/]$/u, "")

/** The message of the commit that carries the check cache records a lane's gate (or its landing's re-check) wrote. */
export const cacheCommitMessage = (profile: LandProfileName): string => `chore(cache): ${profile === "harness" ? "harness " : ""}check records (lane gate)`

/**
 * Commits the records a gate wrote into the check cache folder of `profile` in the worktree `root` (and only them), so a lane lands its records with its code and the
 * next gate, on any lane, reuses them: the harness gate's before its push, an app's (written by the pre-push hook while the push ran) and the landing re-check's
 * before the landing merges and squashes. Nothing to commit commits nothing. Refuses LANE_GATE_CACHE_COMMIT when the commit fails.
 */
export const commitCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined, config: readonly string[] = []): Promise<RecordsCommit> => {
    const folder = cacheFolderOf(profile)
    if (!existsSync(join(root, folder))) return { files: [] }
    const added = await captureGit(["add", "--all", "--", folder], root)
    if (added.exitCode !== 0) throw new Refusal("LANE_GATE_CACHE_COMMIT", `git add of the cache records failed: ${added.stderr.trim()}`)
    const staged = await captureGit(["diff", "--cached", "--name-only", "-z", "--", folder], root)
    const files = staged.stdout.split("\0").filter((file) => file !== "")
    if (files.length === 0) return { files }
    const committed = await captureGit([...config, "commit", "-m", cacheCommitMessage(profile), "--", folder], root)
    if (committed.exitCode !== 0) throw new Refusal("LANE_GATE_CACHE_COMMIT", `git commit of the cache records failed: ${`${committed.stdout}\n${committed.stderr}`.trim().split("\n").slice(-3).join(" ")}`)
    const sha = (await captureGit(["rev-parse", "HEAD"], root)).stdout.trim()
    say(`committed ${String(files.length)} ${profile === "harness" ? "harness " : ""}check cache record file(s) with the lane (${sha.slice(0, 10)})`)
    return { files, sha }
}

/**
 * Before a gate merges the base: the check cache records an earlier gate left modified in the tree (a check without --push, a red run, a cancelled one) are the gate's own
 * output, so they are committed with the lane (`commitCacheRecords`) instead of being left for the merge to trip on ("local changes would be overwritten"). Only a tree whose
 * every tracked change is a cache record is settled; any other change is work and is left to the caller's LANE_GATE_DIRTY. Refuses LANE_GATE_CACHE_DIRTY when the records cannot be committed.
 */
export const settleCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined, config: readonly string[] = []): Promise<RecordsCommit> => {
    const dirty = await trackedChanges(root)
    if (dirty.length === 0 || dirty.some((file) => !isCacheRecordPath(file))) return { files: [] }
    try {
        const settled = await commitCacheRecords(root, profile, say, config)
        return settled
    } catch (error) {
        throw new Refusal("LANE_GATE_CACHE_DIRTY", `the check cache records an earlier gate left modified could not be committed before the merge: ${error instanceof Error ? error.message : String(error)}`)
    }
}

/** The paths `git status --porcelain` lists (tracked changes and untracked files that are not ignored), one per line, as git prints them. */
export const dirtyPaths = async (root: string): Promise<string[]> => {
    const status = await captureGit(["status", "--porcelain", "--untracked-files=normal"], root)
    if (status.exitCode !== 0) throw new Refusal("LANE_GATE_DIRTY_AFTER", `git status failed after the gate: ${status.stderr.trim()}`)
    return status.stdout.split("\n").filter((line) => line.trim() !== "")
}

/**
 * The last step of a harness gate: the worktree is clean. A gate's own output is committed (`commitCacheRecords`) or ignored, so a tree that `git status --porcelain` still lists
 * would make the next gate's merge abort; it is refused LANE_GATE_DIRTY_AFTER with the paths, rather than left for that merge to fail generically.
 */
export const assertCleanAfterGate = async (root: string): Promise<void> => {
    const dirty = await dirtyPaths(root)
    if (dirty.length > 0) throw new Refusal("LANE_GATE_DIRTY_AFTER", `the gate left ${String(dirty.length)} path(s) uncommitted in the worktree (${dirty.slice(0, 4).map((line) => line.trim()).join(", ")}${dirty.length > 4 ? ", ..." : ""}): a gate writes only what it commits or ignores; commit or remove them`)
}
