import { existsSync } from "node:fs"
import { join } from "node:path"
import { knowledgeDir, regenerateContexts } from "../contexts/anatomy.js"
import { Refusal } from "../../shared/errors.js"
import { CHECK_CACHE_DIR, HARNESS_CACHE_DIR, captureGit, isCacheRecordPath, trackedChanges } from "../../shared/git.js"
import type { LandProfileName } from "./land-profile.js"

/**
 * The generated files of a harness lane (contexts/authority/lanes.md "Gate and land"): `contexts/project/index.md`, the slices of anatomy.md, the section
 * indexes and the `pick.md` of each grammar record the size and first sentence of every page of the tree, so a lane that edits a page makes them stale, and the full release gate (`contexts
 * anatomy`) goes red on the first stale line after forty minutes. `lane gate` of a harness lane therefore regenerates them in its own worktree before it gates
 * and commits what changed as part of the lane, so a docs-changing lane never lands a stale index. A lane that changed nothing generated commits nothing.
 */

/** What the regeneration did. */
export interface GeneratedCommit {
    /** The files that were stale, relative to the worktree. Empty when the tree already matched the generator. */
    readonly files: readonly string[]
    /** The commit that carries them, when one was made. */
    readonly sha?: string
}

/** The message of the commit: names the verb that wrote it, so a reader of the lane's history knows no person edited those files. */
export const GENERATED_COMMIT_MESSAGE = "regenerate the generated contexts files (lane gate)"

/**
 * Regenerates the generated contexts files of the harness worktree `root` and commits those that changed (only them: nothing else in the tree is staged).
 * A tree that is no harness (no contexts/hfs/slots.yaml) is left alone. Refuses LANE_GATE_GENERATED when the commit fails.
 */
export const commitGenerated = async (root: string, say: (line: string) => void = () => undefined): Promise<GeneratedCommit> => {
    if (!existsSync(join(root, "contexts", "hfs", "slots.yaml"))) return { files: [] }
    const files = regenerateContexts(knowledgeDir(root))
    if (files.length === 0) return { files }
    const added = await captureGit(["add", "--", ...files], root)
    if (added.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git add of the regenerated files failed: ${added.stderr.trim()}`)
    const committed = await captureGit(["commit", "-m", GENERATED_COMMIT_MESSAGE, "--", ...files], root)
    if (committed.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git commit of the regenerated files failed: ${`${committed.stdout}\n${committed.stderr}`.trim().split("\n").slice(-3).join(" ")}`)
    const sha = (await captureGit(["rev-parse", "HEAD"], root)).stdout.trim()
    say(`regenerated ${String(files.length)} generated file(s) and committed them with the lane (${sha.slice(0, 10)}): ${files.join(", ")}`)
    return { files, sha }
}

/** The committed check cache folder of each profile: an app's `.starcistacks/cache` (contexts/project/check-cache.md), the harness's `.cache` (contexts/harness/check-cache.md). */
export const cacheFolderOf = (profile: LandProfileName): string => (profile === "harness" ? HARNESS_CACHE_DIR : CHECK_CACHE_DIR).replace(/[/]$/u, "")

/** The message of the commit that carries the check cache records a lane's gate (or its landing's re-check) wrote. */
export const cacheCommitMessage = (profile: LandProfileName): string => `chore(cache): ${profile === "harness" ? "harness " : ""}check records (lane gate)`

/**
 * Commits the records a gate wrote into the check cache folder of `profile` in the worktree `root` (and only them), so a lane lands its records with its code and the
 * next gate, on any lane, reuses them: the harness gate's before its push, an app's (written by the pre-push hook while the push ran) and the landing re-check's
 * before the landing merges and squashes. Nothing to commit commits nothing. Refuses LANE_GATE_GENERATED when the commit fails.
 */
export const commitCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined): Promise<GeneratedCommit> => {
    const folder = cacheFolderOf(profile)
    if (!existsSync(join(root, folder))) return { files: [] }
    const added = await captureGit(["add", "--all", "--", folder], root)
    if (added.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git add of the cache records failed: ${added.stderr.trim()}`)
    const staged = await captureGit(["diff", "--cached", "--name-only", "-z", "--", folder], root)
    const files = staged.stdout.split("\0").filter((file) => file !== "")
    if (files.length === 0) return { files }
    const committed = await captureGit(["commit", "-m", cacheCommitMessage(profile), "--", folder], root)
    if (committed.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git commit of the cache records failed: ${`${committed.stdout}\n${committed.stderr}`.trim().split("\n").slice(-3).join(" ")}`)
    const sha = (await captureGit(["rev-parse", "HEAD"], root)).stdout.trim()
    say(`committed ${String(files.length)} ${profile === "harness" ? "harness " : ""}check cache record file(s) with the lane (${sha.slice(0, 10)})`)
    return { files, sha }
}

/**
 * Before a gate merges the base: the check cache records an earlier gate left modified in the tree (a check without --push, a red run, a cancelled one) are the gate's own
 * output, so they are committed with the lane (`commitCacheRecords`) instead of being left for the merge to trip on ("local changes would be overwritten"). Only a tree whose
 * every tracked change is a cache record is settled; any other change is work and is left to the caller's LANE_GATE_DIRTY. Refuses LANE_GATE_CACHE_DIRTY when the records cannot be committed.
 */
export const settleCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined): Promise<GeneratedCommit> => {
    const dirty = await trackedChanges(root)
    if (dirty.length === 0 || dirty.some((file) => !isCacheRecordPath(file))) return { files: [] }
    try {
        const settled = await commitCacheRecords(root, profile, say)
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
