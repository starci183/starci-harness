import { existsSync } from "node:fs"
import { join, relative } from "node:path"
import { z } from "zod"
import { runStep } from "../../shared/release/check-steps.js"
import type { StepRunner } from "../../shared/release/check-steps.js"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { CHECK_CACHE_DIR, HARNESS_CACHE_DIR, captureGit, isCacheRecordPath, trackedChanges } from "../../shared/git.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"

/**
 * The generated files of a harness lane (contexts/lane/land/refused.yaml): contexts/index/ repeats the questions of the truths and the `when` of
 * the flows and hooks, so a lane that edits one of those makes it stale, and the full release
 * gate (`contexts anatomy`) goes red on the first stale line after forty minutes. `lane gate` of a harness lane therefore regenerates
 * them in its own worktree before it gates and commits what changed as part of the lane. A lane that changed nothing generated commits nothing.
 * The writer is the lane's own CLI, built from its tree, since that is the CLI whose `contexts anatomy` then judges them: a lane may change the generator itself.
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

/** What `contexts anatomy --execute --json` answers of the files it wrote, and of the gaps no writing mends. */
const writtenSchema = z.looseObject({ data: z.looseObject({ files: z.array(z.looseObject({ file: z.string().min(1) })), gaps: z.array(z.looseObject({ code: z.string(), detail: z.string() })).optional() }) })

/** How many findings a refusal names; the command lists them all. */
const NAMED = 5

/** The gaps an answer of that command names; none when it is no such answer. */
const gapsOf = (stdout: string): readonly string[] => {
    try {
        return (writtenSchema.parse(JSON.parse(stdout)).data.gaps ?? []).map((gap) => `${gap.code}: ${gap.detail}`)
    } catch {
        return []
    }
}

/** Builds the CLI of the worktree `root` (`run`: the gate's own install and build steps) and lets it write the generated files. Returns those it changed, relative to `root`. */
const regenerateWithOwnCli = async (root: string, run: StepRunner): Promise<string[]> => {
    for (const kind of ["install", "build"] as const) {
        const step = await run(root, { dir: "cli", kind })
        if (!step.ok) throw new Refusal("LANE_GATE_GENERATED", `the ${kind} of the lane's own CLI failed, and that CLI writes the generated contexts files: ${step.output}`)
    }
    const written = await captureTool(process.execPath, [join(root, "cli", "dist", "main.js"), "contexts", "anatomy", "--execute", "--json"], root)
    if (written.exitCode !== 0) {
        const gaps = gapsOf(written.stdout)
        if (gaps.length > 0) throw new Refusal("LANE_GATE_GENERATED", `the gate would end red on ${String(gaps.length)} finding(s) of contexts anatomy: ${gaps.slice(0, NAMED).join("; ")}${gaps.length > NAMED ? `; and ${String(gaps.length - NAMED)} more` : ""}. Mend them, run starci contexts anatomy --execute and commit`)
        const said = [written.stdout, written.stderr].join("\n").trim().split("\n").slice(-3).join(" ")
        throw new Refusal("LANE_GATE_GENERATED", `contexts anatomy --execute of the lane's own CLI failed: ${said}`)
    }
    return writtenSchema.parse(JSON.parse(written.stdout)).data.files.map((each) => relative(root, each.file).replaceAll("\\", "/"))
}

/**
 * Regenerates the generated contexts files of the harness worktree `root` with its own CLI and commits those that changed (only them: nothing else in the tree is staged).
 * A tree that is no harness (no contexts/hfs/slot) is left alone. Refuses LANE_GATE_GENERATED when that CLI
 * does not build or write, finds a gap in contexts/, flows/ or hooks/ (named, before the gate's long steps), or the commit fails.
 */
export const commitGenerated = async (root: string, say: (line: string) => void = () => undefined, run: StepRunner = runStep): Promise<GeneratedCommit> => {
    if (!existsSync(join(root, "contexts", "hfs", "slot"))) return { files: [] }
    const files = await regenerateWithOwnCli(root, run)
    if (files.length === 0) return { files }
    const added = await captureGit(["add", "--", ...files], root)
    if (added.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git add of the regenerated files failed: ${added.stderr.trim()}`)
    const committed = await captureGit(["commit", "-m", GENERATED_COMMIT_MESSAGE, "--", ...files], root)
    if (committed.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git commit of the regenerated files failed: ${`${committed.stdout}\n${committed.stderr}`.trim().split("\n").slice(-3).join(" ")}`)
    const sha = (await captureGit(["rev-parse", "HEAD"], root)).stdout.trim()
    say(`regenerated ${String(files.length)} generated file(s) and committed them with the lane (${sha.slice(0, 10)}): ${files.join(", ")}`)
    return { files, sha }
}

/** The committed check cache folder of each profile: an app's `.starcistacks/cache` (contexts/lane/cache/what.yaml), the harness's `.cache` (contexts/lane/cache/harness.yaml). */
export const cacheFolderOf = (profile: LandProfileName): string => (profile === "harness" ? HARNESS_CACHE_DIR : CHECK_CACHE_DIR).replace(/[/]$/u, "")

/** The message of the commit that carries the check cache records a lane's gate (or its landing's re-check) wrote. */
export const cacheCommitMessage = (profile: LandProfileName): string => `chore(cache): ${profile === "harness" ? "harness " : ""}check records (lane gate)`

/**
 * Commits the records a gate wrote into the check cache folder of `profile` in the worktree `root` (and only them), so a lane lands its records with its code and the
 * next gate, on any lane, reuses them: the harness gate's before its push, an app's (written by the pre-push hook while the push ran) and the landing re-check's
 * before the landing merges and squashes. Nothing to commit commits nothing. Refuses LANE_GATE_GENERATED when the commit fails.
 */
export const commitCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined, config: readonly string[] = []): Promise<GeneratedCommit> => {
    const folder = cacheFolderOf(profile)
    if (!existsSync(join(root, folder))) return { files: [] }
    const added = await captureGit(["add", "--all", "--", folder], root)
    if (added.exitCode !== 0) throw new Refusal("LANE_GATE_GENERATED", `git add of the cache records failed: ${added.stderr.trim()}`)
    const staged = await captureGit(["diff", "--cached", "--name-only", "-z", "--", folder], root)
    const files = staged.stdout.split("\0").filter((file) => file !== "")
    if (files.length === 0) return { files }
    const committed = await captureGit([...config, "commit", "-m", cacheCommitMessage(profile), "--", folder], root)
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
export const settleCacheRecords = async (root: string, profile: LandProfileName, say: (line: string) => void = () => undefined, config: readonly string[] = []): Promise<GeneratedCommit> => {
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
