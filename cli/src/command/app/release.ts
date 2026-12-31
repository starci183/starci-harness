import { checkAppPlacement } from "../../shared/infra/app-placement.js"
import { repositoryRoot } from "../../shared/git.js"
import { assertRole, callerRole } from "../../shared/role.js"
import { assertNothingOwed } from "../../shared/lane/owed-check.js"
import { judgePush } from "../../shared/packages/push-gate.js"
import { defineVerb } from "../../shared/verb.js"
import { argSet, argValue, FORWARDED, runHfs } from "../../shared/hfs/hfs.js"
import type { HfsRunData } from "../../shared/hfs/hfs.js"
import type { AnyVerb, VerbContext, VerbResult } from "../../shared/verb.js"

/**
 * Runs `verb` (`check` with `--release`, or `release`) of @starci/hfs for a release: an executed check or push is judged
 * installable first (`judgePush`: its @starci pins must be installable and no local copy may run ahead of npm).
 */
export const runRelease = async (context: VerbContext, verb: "check" | "release", args: readonly string[]): Promise<VerbResult<HfsRunData>> => {
    // `app check` is open to every writer; its --release form tags a release, so it holds the roles of `app release`.
    if (verb === "check") assertRole({ ...appReleaseVerb, path: ["app", "check"] } as unknown as AnyVerb)
    checkAppPlacement(context.cwd)
    const execute = argSet(args, "execute")
    if (execute) {
        const root = await repositoryRoot(context.cwd)
        // Main and a tag, the urgent path's too, wait for the full check a landing owes; a back-fill records a release that stands.
        if (argValue(args, "backfill") === undefined) await assertNothingOwed(root, "HEAD", "a release")
        await judgePush(root)
    }
    return runHfs(context, verb, args, true, undefined, { role: callerRole() ?? "owner" })
}

/**
 * `starci app release`: push branch and tag atomically (or the urgent path); @starci/hfs runs it in-process in the app.
 */
export const appReleaseVerb = defineVerb({
    path: ["app", "release"],
    summary: "push branch and tag atomically (or the urgent path)",
    effect: "remote",
    roles: ["owner", "release"],
    schema: "starci/app-release",
    forward: true,
    flags: FORWARDED,
    run: async (context, flags) => runRelease(context, "release", flags.args),
})
