import { existsSync } from "node:fs"
import { basename, join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { captureGit, CHECK_CACHE_DIR } from "../../shared/git.js"
import { loadDevSettings } from "../../shared/config/machines.js"
import { inAppWorktree } from "../../shared/lane/app-worktree.js"
import { autoRelease, failureFile, realAutoReleaseDeps } from "../../shared/lane/auto-release.js"
import type { AutoRelease, AutoReleaseDeps } from "../../shared/lane/auto-release.js"
import { appCli, lockScope } from "../../shared/lane/land-profile.js"
import { landPaths, releaseLockFile, takeDevLock } from "../../shared/lane/lane-state.js"
import { owedAt, settledTrailer } from "../../shared/lane/owed-check.js"
import { ensureCiRun, listCommitRuns, realCiRunDeps } from "../../shared/lane/dev-ci-run.js"
import type { DevCiRun } from "../../shared/lane/dev-ci-run.js"
import { realCiWatchDeps, watchDevCi } from "../../shared/lane/dev-ci-watch.js"

/**
 * An app whose landings start no CI (`land.unchecked`) prepares `main` when somebody asks (contexts/release/train/app-release.yaml): the CI of dev's tip is started by
 * hand or followed, and once it is green the full check a landing still owes runs here over the whole tree, as against `main`, and settles it on dev; then the release
 * goes on as the automatic one does.
 */

/** The seams of preparing main, real by default; a spec hands in its own. */
export interface PrepareDeps extends AutoReleaseDeps {
    /** Follows the `ci` run of `sha`, dev's tip, starting it when there is none: its verdict and what it said. */
    readonly ci: (repo: string, lanes: string, sha: string, say: (line: string) => void) => Promise<{ readonly green: boolean; readonly said: string }>
    /** The full check at `sha` and, green, the commit that settles the debt, pushed to dev: its sha, or the failing step. */
    readonly settle: (repo: string, sha: string, lanes: string, say: (line: string) => void) => Promise<{ readonly tip: string } | { readonly step: string; readonly run: ToolRun }>
}

const tail = (run: ToolRun): string => `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-6).join(" ").slice(0, 700)

/** Prepares main of the app at `repo` from dev's tip; dry unless `execute`. */
export const prepareMain = async (given: { readonly repo: string; readonly lanes: string; readonly execute: boolean; readonly say?: (line: string) => void }, deps: PrepareDeps = realPrepareDeps): Promise<AutoRelease> => {
    const { repo, lanes, execute } = given
    const say = given.say ?? (() => undefined)
    const seen = await autoRelease({ repo, lanes, execute: false, say }, deps)
    if (seen.state === "released-already") return seen
    const short = seen.dev.slice(0, 9)
    if (!execute) return { ...seen, state: "would-release", lines: [`would start ci.yml on dev ${short} or follow its run, then, green, run the full check a landing owes and release ${seen.tag} (dry run; add --execute)`] }
    const ci = await deps.ci(repo, lanes, seen.dev, say)
    if (!ci.green) throw new Refusal("APP_RELEASE_AUTO_CI", `the CI of dev ${short} is not green (${ci.said}): nothing is released; mend it on dev and prepare main again`)
    let tip = seen.dev
    if ((await owedAt(repo, seen.dev, deps.git)).length > 0) {
        const settled = await deps.settle(repo, seen.dev, lanes, say)
        if ("step" in settled) {
            const reason = tail(settled.run)
            deps.record(failureFile(lanes, repo, seen.dev), { schema: "starci/app-release-failure", repo, sha: seen.dev, tag: seen.tag, step: settled.step, reason, at: new Date().toISOString() })
            throw new Refusal("APP_RELEASE_AUTO_RED", `${settled.step} is red for ${seen.tag} at ${short}: nothing was pushed; fix it in a lane on dev and prepare main again: ${reason}`)
        }
        tip = settled.tip
    }
    return autoRelease({ repo, lanes, sha: tip, execute: true, say }, deps)
}

/** Runs of the `ci` workflow of a commit that can still answer for it: a pull request asks another question, and a cancelled run answers none. */
const ciRuns = async (root: string, sha: string): Promise<readonly DevCiRun[]> =>
    (await listCommitRuns(root, sha)).filter((run) => run.workflowName === "ci" && run.event !== "pull_request" && run.conclusion !== "cancelled")

const followCi: PrepareDeps["ci"] = async (repo, lanes, sha, say) => {
    const found = await ensureCiRun(repo, sha, { ...realCiRunDeps, listRuns: ciRuns })
    say(`dev CI of ${sha.slice(0, 10)}: ${found.said}`)
    if (found.state !== "run") return { green: false, said: found.said }
    const verdict = await watchDevCi({ root: repo, dir: lanes, sha, lanes: [], limitMs: loadDevSettings().ciWatch.minutes * 60_000, say }, { ...realCiWatchDeps, listRuns: ciRuns })
    return { green: verdict.state === "green", said: `${verdict.state}: ${verdict.reason}` }
}

const fullCheck: PrepareDeps["settle"] = (repo, sha, lanes, say) =>
    inAppWorktree({ repo, sha, lanes, holder: `prepare-${basename(repo)}-${sha.slice(0, 9)}`, label: "APP_RELEASE_AUTO", say }, async (tree, spawned) => {
        const git = async (args: readonly string[]): Promise<string> => {
            const run = await captureGit([...args], tree)
            if (run.exitCode !== 0) throw new Refusal("APP_RELEASE_AUTO_SETTLE", `git ${args[0] ?? ""}: ${run.stderr.trim()}`)
            return run.stdout.trim()
        }
        const command = ["app", "check", "--env", "prod"]
        say(`starci ${command.join(" ")} in ${tree}: the full check dev owes`)
        const checked = await captureTool(process.execPath, [appCli(tree), ...command], tree, { env: { STARCI_JUDGED_BRANCH: "main" }, onSpawn: spawned })
        if (checked.exitCode !== 0) return { step: `starci ${command.join(" ")}`, run: checked }
        if (existsSync(join(tree, CHECK_CACHE_DIR))) await git(["add", "--all", "--", CHECK_CACHE_DIR])
        const written = await git(["write-tree"])
        await git(["-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "-m", `check: the full check dev owed is green at ${sha.slice(0, 9)}\n\n${settledTrailer(written)}`])
        const tip = await git(["rev-parse", "HEAD"])
        const scope = lockScope("app")
        await takeDevLock(lanes, say, scope)
        try {
            const pushed = await captureTool(process.execPath, [appCli(tree), "app", "push", "origin", "HEAD:refs/heads/dev"], tree, { onSpawn: spawned })
            return pushed.exitCode === 0 ? { tip } : { step: "starci app push origin HEAD:refs/heads/dev", run: pushed }
        } finally {
            releaseLockFile(landPaths(lanes, scope).devLock, process.pid)
        }
    })

export const realPrepareDeps: PrepareDeps = { ...realAutoReleaseDeps, ci: followCi, settle: fullCheck }
