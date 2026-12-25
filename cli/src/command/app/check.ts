import { requireHostServices } from "../../shared/infra/host-needs.js"
import { checkAppPlacement } from "../../shared/infra/app-placement.js"
import { registerRun } from "../../shared/state/runs.js"
import type { RunHandle } from "../../shared/state/runs.js"
import { loadLaneRules, lanesRoot } from "../../shared/config/lanes.js"
import { appRootOf } from "../../shared/heavy/memory-plan.js"
import { captureGitSync } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import type { VerbContext } from "../../shared/verb.js"
import { packageVersion } from "../../shared/cli-package.js"
import { integrationRefs } from "../../shared/packages/dev-local.js"
import { judgePush } from "../../shared/packages/push-gate.js"
import { LEVEL_FLAG, levelOfCheck, memoStore, pushRefsOf, runFastCheck, runFullCheck, treeMemoKey } from "./fast-check.js"
import type { FastPorts } from "./fast-check.js"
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

/** Whether the app declares the deps gate off for every branch (`gates` of .starcistacks/application-stacks.yaml), read by @starci/hfs's one reader. */
const depsDeclaredOff = async (context: VerbContext, root: string): Promise<boolean> => {
    applyHfsEnv(context)
    const { activeProfile } = await import("@starci/hfs/runtime/scripts/hfs/branch-profile.mjs")
    return activeProfile(root, process.env).modes.deps === "off"
}

/** What both levels run: the deps gate of `root` and @starci/hfs in-process. */
const gatePorts = (context: VerbContext, root: string, off: boolean): Pick<FastPorts, "depsOff" | "deps" | "hfs" | "say"> => ({
    depsOff: () => off,
    deps: async (target) => (await judgePush(root, "HEAD", { target })).notes,
    hfs: (args) => runHfs(context, "check", args, true),
    say: (line) => {
        process.stderr.write(`${line}\n`)
    },
})

/** The full level's ports; only a run that names a push reads the app's declaration for them. */
const fullPorts = async (context: VerbContext, args: readonly string[]): Promise<ReturnType<typeof gatePorts>> => {
    const root = appRootOf(context.cwd)
    return gatePorts(context, root, pushRefsOf(args) !== undefined && (await depsDeclaredOff(context, root)))
}

/** The fast level's ports on this checkout: the memo of the repository, the deps push gate, and @starci/hfs in-process. */
const fastPorts = async (context: VerbContext, env: string): Promise<FastPorts> => {
    const root = appRootOf(context.cwd)
    const dev = captureGitSync(["rev-parse", "--verify", "-q", "origin/dev"], root)
    // The judged set of the fast level is the diff from origin/dev: a moved dev is another verdict, as a new harness or another env is.
    const salt = `level dev; env ${env}; harness ${packageVersion()}; origin/dev ${dev.exitCode === 0 ? dev.stdout.trim() : "none"}`
    return {
        ...gatePorts(context, root, await depsDeclaredOff(context, root)),
        memoKey: () => treeMemoKey(root, salt),
        ...memoStore(root),
        json: context.json,
        hotfix: (pushRefs) => passFor(root, pushRefs),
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
    summary: "--release is the release check: every row of the release on a clean HEAD, reusing the committed check cache while the newest cache verify is green and running fresh otherwise or with --fresh, then with --execute the L4 record and the annotated tag; without --release, run the app ESLint canons and judge the tree, managed output, contracts, formatting and architecture, and run the project checks ext/manifest.json `checks` declares as their own step wherever the hfs gate runs (a red one is HFS_PROJECT_CHECK_FAILED with its exit and output); --level full|dev (default full) is the two-level gate: dev is the FAST level of a landing on dev (a lane push, a push of dev and lane gate): every static gate (the hfs rules without their heavy parts, the secret scan, format, db, the ui-audit list; packages/hfs/cache/gate-cost.mts), the deps gate (local-registry pins allowed where hfs.json deps.devAllowsLocalRegistry is declared; --push-refs <the pre-push stdin> names the target, else dev), types with its package builds and codegen, the lane's own tests (the changed and related unit specs) and db; it prints one line naming the gates it skips, which run once at the main cut, and a tree it already judged green is not judged again (one pass per push); full is every gate, run by a push of main or a release tag, release promote and app release, and with --push-refs it runs the deps gate for that push first (always for main and a release tag); --gate selects, --side limits the lint, --fix fixes it, --out writes the Sonar import, --staged is the pre-commit guard; --env local|prod (default local) judges the same code checks in both (prod first refuses HOST_SERVICE_MISSING when an environment's declared hostServices are hosted by none of its machines in this host's settings.yaml) and only decides whether the findings a local-registry loop alone causes (a pin the lockfile resolved from the local registry, a cache written from a build with no source digest) are report-only (local) or block (prod: the pre-push hook, CI, the release gate); every run is under the branch profile of the branch it judges (`branches` of .starcistacks/application-stacks.yaml, chosen in CI from GITHUB_BASE_REF, where a pull request into main is the full gate, then GITHUB_HEAD_REF, then GITHUB_REF, else the checked-out branch): a gate the profile reports runs and records but never counts, an off gate does not run, and where lint reports the lint ratchet blocks a commit that adds lint findings to a file it touches; --profile prints the profile (with one --gate, that gate's mode), --ratchet is the pre-commit lint ratchet; an app may also declare gates off for the whole app on every branch (`gates` of .starcistacks/application-stacks.yaml: any gate but hfs, secrets and db, each `{ run: off, reason }`, contexts/lane/lint/gate-off.yaml): a declared gate does not run, is listed `off (declared: <reason>)` and is never counted as passed",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/app-check",
    forward: true,
    flags: FORWARDED,
    run: async (context, flags) => {
        // --release is the release check: every release row, the L4 record and the tag; @starci/hfs owns its flags.
        if (argSet(flags.args, "release")) return await runRelease(context, "check", flags.args)
        checkAppPlacement(context.cwd)
        const env = argValue(flags.args, "env") ?? "local"
        if (isProdEnv(env)) judgeHostServices(context)
        // The check records itself with its launchers, so the reaper (shared/state/runs.ts) stops it once its caller is gone.
        const run = await recordCheck(context.cwd)
        try {
            const given = argValue(flags.args, LEVEL_FLAG)
            const asMain = process.env.STARCI_JUDGED_BRANCH === "main"
            if (levelOfCheck(given, pushRefsOf(flags.args), integrationRefs(context.cwd), asMain) === "full") return await runFullCheck(flags.args, await fullPorts(context, flags.args), asMain)
            // An unwarmed cache is an error of a full push gate only (hfs cache/freshness.mts).
            delete process.env.STARCI_PUSH_GATE
            return await runFastCheck(given === undefined ? [`--${LEVEL_FLAG}`, "dev", ...flags.args] : flags.args, await fastPorts(context, env))
        } finally {
            run.done()
        }
    },
})
