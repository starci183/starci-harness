import { Refusal } from "../../shared/errors.js"
import { currentBranch } from "../../shared/git.js"
import { checkHolder } from "../resources/lanes.js"

/** The variable a chat lane sets to its lane name, so no verb has to be told it. */
export const LANE_ENV = "STARCI_LANE"

/**
 * The lane a command works for: `--lane`, else STARCI_LANE, else the current branch without its `lane/` prefix
 * (a lane worktree's branch is `lane/<lane>`). Refused LANE_UNSET when none names one.
 */
export const laneHolder = async (cwd: string, flag: string | undefined): Promise<string> => {
    if (flag !== undefined && flag !== "") return checkHolder(flag)
    const env = process.env[LANE_ENV]
    if (env !== undefined && env !== "") return checkHolder(env)
    let branch: string | undefined
    try {
        branch = await currentBranch(cwd)
    } catch {
        branch = undefined
    }
    if (branch?.startsWith("lane/") === true) return checkHolder(branch.slice("lane/".length))
    throw new Refusal("LANE_UNSET", `name the lane with --lane or ${LANE_ENV} (the branch is ${branch ?? "none"}, not lane/<lane>)`)
}

/** The lane the caller works in, or undefined outside one: for a command that only records whose it is. */
export const laneIfAny = async (cwd: string): Promise<string | undefined> => {
    try {
        return await laneHolder(cwd, undefined)
    } catch (error: unknown) {
        if (error instanceof Refusal && error.code === "LANE_UNSET") return undefined
        throw error
    }
}

/** A `--wait <s>` value as seconds, or undefined (wait until free). */
export const waitSeconds = (flag: string | undefined): number | undefined => {
    if (flag === undefined) return undefined
    const seconds = Number(flag)
    if (!Number.isFinite(seconds) || seconds < 0) throw new Refusal("CLI_USAGE", `--wait takes seconds, not "${flag}"`)
    return seconds
}

/** A positive integer flag, or undefined. */
export const positiveInt = (name: string, flag: string | undefined): number | undefined => {
    if (flag === undefined) return undefined
    const value = Number(flag)
    if (!Number.isSafeInteger(value) || value < 1) throw new Refusal("CLI_USAGE", `--${name} takes a positive integer, not "${flag}"`)
    return value
}
