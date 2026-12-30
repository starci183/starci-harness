import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { gitOutcome } from "../../shared/git.js"
import type { LandProfileName } from "../../shared/lane/land-profile.js"
import { switchOnIn, switchedOff } from "../../shared/lane/owed-check.js"
import { runtimeRoot } from "../../shared/state/ledger.js"

/** The first words a landing says when it takes this road, and the last ones its result says. */
export const UNCHECKED = "landed unchecked, full check owed"

/** Why a landing runs its full gate, or undefined when it lands before it: on dev, not asked for --full, and a switch on (contexts/lane/land/unchecked.yaml). */
export const fullGateReason = (given: { readonly root: string; readonly profile: LandProfileName; readonly into: string; readonly full: boolean }): string | undefined => {
    if (given.full) return "asked for (--full)"
    if (given.into !== "dev") return `only dev takes a landing before its full check, not ${given.into}`
    return switchedOff(given.root, given.profile)
}

/**
 * The same question before `ref` is merged into the worktree `root`, asked for the hooks of that merge: the switch may reach the joined tree from either side.
 * `fullGateReason` of the merged tree stays the word on what the landing runs.
 */
export const mayLandUnchecked = async (given: { readonly root: string; readonly profile: LandProfileName; readonly into: string; readonly full: boolean; readonly ref: string }): Promise<boolean> =>
    fullGateReason(given) === undefined || (!given.full && given.into === "dev" && (await switchOnIn(given.root, given.profile, given.ref, gitOutcome)))

/**
 * The words before a git subcommand that make that one command start no hook of the repository: `core.hooksPath` at a folder of the CLI that stays empty, for this
 * command alone, never written to a config. A landing before its full check gives them to the commands that put it on dev; everything else gets none.
 */
export const withoutHooks = (unchecked: boolean): readonly string[] => {
    if (!unchecked) return []
    const empty = join(runtimeRoot(), ".runtime", "no-hooks")
    mkdirSync(empty, { recursive: true })
    return ["-c", `core.hooksPath=${empty}`]
}
