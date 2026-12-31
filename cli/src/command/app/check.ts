import { requireHostServices } from "../../shared/infra/host-needs.js"
import { checkAppPlacement } from "../../shared/infra/app-placement.js"
import { registerRun } from "../../shared/state/runs.js"
import type { RunHandle } from "../../shared/state/runs.js"
import { loadLaneRules, lanesRoot } from "../../shared/config/lanes.js"
import { appRootOf } from "../../shared/heavy/memory-plan.js"
import { captureGitSync } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { judgePushed } from "../../shared/packages/push-gate.js"
import { refuseFiles, refuseLevel, runAppCheck } from "./check-run.js"
import type { CheckPorts } from "./check-run.js"
import { assertNothingOwed } from "../../shared/lane/owed-check.js"
import { passFor } from "../../shared/lane/hotfix-pass.js"
import { applyHfsEnv, argSet, argValue, FORWARDED, runHfs } from "../../shared/hfs/hfs.js"
import { isProdEnv } from "../../shared/stack-units.js"
import { runRelease } from "./release.js"

/**
 * The host services the app's environments declare (`environments.<env>/<stack>.hostServices`, contexts/machine/host-stack/app-needs.yaml), judged
 * against this host's settings.yaml before a production-mode check or a deploy: HOST_SERVICE_MISSING, HOST_ROLE_MISSING or HOST_MACHINE_UNKNOWN
 * refuses; a host with no settings.yaml (a CI runner) says it did not judge.
 */
export const judgeHostServices = (context: VerbContext, env?: string): void => {
    for (const verdict of requireHostServices(context.cwd, env)) context.progress(`host services ${verdict.env} (on ${verdict.target}): ${verdict.detail}`)
}

/** The app's branch profile of this run, read by @starci/hfs's one reader. */
const profileOf = async (root: string): Promise<{ readonly modes: Readonly<Record<string, string>>; readonly profile: string | null }> => {
    applyHfsEnv()
    const { activeProfile } = await import("@starci/hfs/runtime/scripts/hfs/branch-profile.mjs")
    return activeProfile(root, process.env)
}

/** The ports of one run on this checkout: the deps push gate, and @starci/hfs in-process. */
const checkPorts = (context: VerbContext, root: () => string): CheckPorts => {
    return {
        depsOff: async () => (await profileOf(root())).modes.deps === "off",
        deps: (target) => {
            // The check loads while npm answers; a load that fails is reported where the check asks for it.
            applyHfsEnv()
            import("@starci/hfs").catch(() => undefined)
            return judgePushed(root(), target)
        },
        hfs: (forwarded) => runHfs(context, "check", forwarded, true),
        say: (line) => {
            process.stderr.write(`${line}\n`)
        },
        owed: (sha, ref) => assertNothingOwed(root(), sha, `the push of ${ref}`),
        hotfix: (refs) => refs === undefined ? undefined : passFor(root(), refs),
    }
}

/** Records an app check as a harness run in the lanes folder; a host with none it can read records nothing. */
const recordCheck = async (cwd: string): Promise<RunHandle> => {
    try {
        return await registerRun(lanesRoot(undefined, loadLaneRules()), `app check in ${cwd}`, cwd)
    } catch {
        return { child: () => undefined, done: () => undefined }
    }
}

/** `starci app check`: with --release the release check (`runRelease`); else run the app ESLint canons and judge the tree, managed output, contracts, formatting and architecture under the branch profile, or with --staged the pre-commit guard; --fix, --out and the result cache write; @starci/hfs runs it in-process in the app. */
export const appCheckVerb = defineVerb({
    path: ["app", "check"],
    summary: "--release is the release check: every row of the release on a clean HEAD, reusing the committed check cache while the newest cache verify is green and running fresh otherwise or with --fresh, then with --execute the L4 record and the annotated tag; without --release, run the app ESLint canons and judge the tree, managed output, contracts, formatting and architecture, and run the project checks ext/manifest.json `checks` declares as their own step wherever the hfs gate runs (a red one is HFS_PROJECT_CHECK_FAILED with its exit and output); there is ONE level: a lane gate, a push of dev or main, the release and CI run the same whole check, which judges the whole tree and reuses every record that still stands (a push first runs the deps gate, always for main and a release tag, and reuses results only after validating the inputs of each gate); audit and the Sonar server answer ask an outside service, so on a person's computer they run only when asked by --gate (CI runs them on every push of dev and main); --save-baseline saves local input hashes, --compute-diff lists changed inputs or passes source changes to --files with an explicit --gate, --cache-status inspects schema compatibility and per-gate reuse, --gate selects, --files <path,...> with one or more --gate selections runs local PARTIAL diagnostics without renewing check records, --side limits the lint, --fix fixes it, --out writes the Sonar import, --staged is the pre-commit guard; --env local|prod (default local) judges the same code checks in both (prod first refuses HOST_SERVICE_MISSING when an environment's declared hostServices are hosted by none of its machines in this host's settings.yaml) and checks live dev state only in local mode. A lane skips the shared dev stack entirely and checks its migrations with starci app db drift. The dev checkout checks ports, pending migrations and repeated dead letters. Findings a local-registry loop alone causes (a pin the lockfile resolved from the local registry, a cache written from a build with no source digest) are report-only (local) or block (prod: the pre-push hook, CI, the release gate); every run is under the branch profile of the branch it judges (`branches` of .starcistacks/application-stacks.yaml, chosen in CI from GITHUB_BASE_REF, where a pull request into main is the full gate, then GITHUB_HEAD_REF, then GITHUB_REF, else the checked-out branch): a gate the profile reports runs and records but never counts, an off gate does not run, and where lint reports the lint ratchet blocks a commit that adds lint findings to a file it touches; --profile prints the profile (with one --gate, that gate's mode), --ratchet is the pre-commit lint ratchet; an app may also declare gates off for the whole app on every branch (`gates` of .starcistacks/application-stacks.yaml: any gate but hfs and secrets, each `{ run: off, reason }`, contexts/lane/lint/gate-off.yaml): a declared gate does not run, is listed `off (declared: <reason>)` and is never counted as passed",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/app-check",
    forward: true,
    flags: FORWARDED,
    run: async (context, flags) => {
        refuseLevel(flags.args)
        // --release is the release check: every release row, the L4 record and the tag; @starci/hfs owns its flags.
        if (argSet(flags.args, "release")) {
            refuseFiles(flags.args, "--release")
            return await runRelease(context, "check", flags.args)
        }
        checkAppPlacement(context.cwd)
        const env = argValue(flags.args, "env") ?? "local"
        if (isProdEnv(env)) {
            refuseFiles(flags.args, "--env prod")
            judgeHostServices(context)
        }
        // The check records itself with its launchers, so the reaper (shared/state/runs.ts) stops it once its caller is gone.
        const run = await recordCheck(context.cwd)
        try {
            const asMain = process.env.STARCI_JUDGED_BRANCH === "main"
            let checkout: string | undefined
            const root = () => checkout ??= appRootOf(context.cwd)
            return await runAppCheck(flags.args, checkPorts(context, root), {
                asMain,
                get current() {
                    const branch = captureGitSync(["rev-parse", "--abbrev-ref", "HEAD"], root()).stdout.trim()
                    return branch === "" || branch === "HEAD" ? undefined : branch
                },
            })
        } finally {
            run.done()
        }
    },
})
