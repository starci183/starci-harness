import { git, gitOutcome } from "./git.js"
import { inOrder } from "./sequential.js"
import { committedFiles, localReferences, LOCKFILE } from "./local-refs.js"

/**
 * A commit on dev may hold pins only the local registry serves (contexts/authority/packages.md "Dev-only local pins"). GitHub's runners cannot reach a registry on this
 * machine, so the `npm ci` of its CI fails whatever the code is. The landing says so in the commit itself: GitHub starts no run for a push whose newest commit carries
 * SKIP_CI. Such a commit never reaches main or a tag, whose push refuses the same lockfile (core/deps/push-gate.ts `judgePush`).
 */
const SKIP_CI = "[skip ci]"

/** The words GitHub reads as "start no run", wherever they stand in the message. */
const SKIPS = /\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]/u

/** What a commit of the tree `tree` must say for GitHub to start no run, or undefined when CI can install it. Said with its reason. */
export const skipCiOf = async (root: string, tree: string, say: (line: string) => void): Promise<string | undefined> => {
    const files = await committedFiles(root, tree, (base) => LOCKFILE.test(base))
    const local = (await inOrder(files, async (file) => localReferences(file, await git(root, ["show", `${tree}:${file}`])))).flat()
    if (local.length === 0) return undefined
    const named = [...new Set(local.map((one) => one.file))].join(", ")
    say(`${SKIP_CI}: ${named} of the landed tree installs from the registry of this machine, which GitHub cannot reach, so no CI runs for this commit and nothing waits for one; main and tags refuse it until the pins are npm's again`)
    return `${SKIP_CI} ${named}: installs from the registry of a developer's machine, which GitHub cannot reach.`
}

/** `message` with the line of `skipCiOf` as its own paragraph: never in the subject, which a later merge commit may quote and would then skip its own CI. Pure. */
export const withSkipCi = (message: string, line: string | undefined): string => {
    if (line === undefined) return message
    const [subject = "", ...rest] = message.split("\n")
    const body = rest.join("\n").trim()
    return [subject, "", line, ...(body === "" ? [] : ["", body])].join("\n")
}

/** Whether GitHub starts no run for a push whose newest commit is `sha`. A commit that cannot be read is no such commit. */
export const skipsCi = async (root: string, sha: string): Promise<boolean> => {
    const message = await gitOutcome(root, ["log", "-1", "--format=%B", sha])
    return message.ok && SKIPS.test(message.out)
}
