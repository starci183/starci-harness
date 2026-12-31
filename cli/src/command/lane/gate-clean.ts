import { Refusal } from "../../shared/errors.js"
import { captureGit } from "../../shared/git.js"

/** The paths `git status --porcelain` lists (tracked changes and untracked files that are not ignored), one per line, as git prints them. */
export const dirtyPaths = async (root: string): Promise<string[]> => {
    const status = await captureGit(["status", "--porcelain", "--untracked-files=normal"], root)
    if (status.exitCode !== 0) throw new Refusal("LANE_GATE_DIRTY_AFTER", `git status failed after the gate: ${status.stderr.trim()}`)
    return status.stdout.split("\n").filter((line) => line.trim() !== "")
}

/**
 * The last step of a harness gate: the worktree is clean. A gate writes only what is ignored, so a tree that `git status --porcelain` still lists
 * would make the next gate's merge abort; it is refused LANE_GATE_DIRTY_AFTER with the paths, rather than left for that merge to fail generically.
 */
export const assertCleanAfterGate = async (root: string): Promise<void> => {
    const dirty = await dirtyPaths(root)
    if (dirty.length > 0) throw new Refusal("LANE_GATE_DIRTY_AFTER", `the gate left ${String(dirty.length)} path(s) uncommitted in the worktree (${dirty.slice(0, 4).map((line) => line.trim()).join(", ")}${dirty.length > 4 ? ", ..." : ""}): a gate writes only what it ignores; commit or remove them`)
}
