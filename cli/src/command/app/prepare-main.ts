import { existsSync } from "node:fs"
import { basename, join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import type { ToolRun } from "../../shared/exec.js"
import { CHECK_CACHE_DIR, gitOutcome } from "../../shared/git.js"
import { loadDevSettings } from "../../shared/config/machines.js"
import { inAppWorktree } from "../../shared/lane/app-worktree.js"
import { autoRelease, failureFile, realAutoReleaseDeps } from "../../shared/lane/auto-release.js"
import type { AutoRelease, AutoReleaseDeps } from "../../shared/lane/auto-release.js"
import { appCli, lockScope } from "../../shared/lane/land-profile.js"
import { landPaths, releaseLockFile, takeDevLock } from "../../shared/lane/lane-state.js"
import { owedAt, owedLine, settledTrailer } from "../../shared/lane/owed-check.js"
import { allowsDispatch, ensureCiRun, judgingRuns, realCiRunDeps } from "../../shared/lane/dev-ci-run.js"
import type { CiRunDeps, CiRunFound, DevCiRun } from "../../shared/lane/dev-ci-run.js"
import { RED, realCiWatchDeps, watchDevCi } from "../../shared/lane/dev-ci-watch.js"
import type { CiWatchDeps } from "../../shared/lane/dev-ci-watch.js"
import type { DevCiVerdict } from "../../shared/check/ci.js"

/**
 * An app whose landings start no CI (`land.unchecked`) prepares `main` when somebody asks (contexts/work/release.md): the CI of dev's tip is started by
 * hand or followed, and once it is green the full check a landing still owes runs here over the whole tree, as against `main`, and settles it on dev; then the release
 * goes on as the automatic one does. A dev that moves under it releases nothing and is refused APP_RELEASE_AUTO_MOVED: nothing else would release it later.
 */

/** What the CI of dev's tip answered: green, what was said, and, when not green, what to do about that very answer. */
export interface CiOutcome {
    readonly green: boolean
    readonly said: string
    readonly advice?: string
}

/** The seams of preparing main, real by default; a spec hands in its own. */
export interface PrepareDeps extends AutoReleaseDeps {
    /** Follows the `ci` run of `sha`, dev's tip, starting it when there is none or it was cancelled. */
    readonly ci: (repo: string, lanes: string, sha: string, say: (line: string) => void) => Promise<CiOutcome>
    /** Says, reading only, how the CI of `sha` stands and whether preparing main would start a run. */
    readonly look: (repo: string, sha: string) => Promise<readonly string[]>
    /** The full check at `sha` and, green, the commit that settles the debt, pushed to dev: the commit that then stands on dev, or the failing step. */
    readonly settle: (repo: string, sha: string, lanes: string, say: (line: string) => void) => Promise<{ readonly tip: string } | { readonly step: string; readonly run: ToolRun }>
}

interface Given {
    readonly repo: string
    readonly lanes: string
    readonly say: (line: string) => void
}

const PUSH_STEP = "starci app push origin HEAD:refs/heads/dev"
const CHECK_COMMAND = ["app", "check", "--env", "prod"] as const
const AGAIN = "prepare main again"
/** What the release's cache warm step says when dev moves under it (command/app/push.ts `warmReleaseCut`). */
const MOVED_WHILE_WARMING = /dev moved from ([0-9a-f]+) to ([0-9a-f]+) while the cache warmed/u

const tail = (run: ToolRun): string => `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-6).join(" ").slice(0, 700)

/** The lock of one preparing of main per app, beside the release lock. Pure. */
export const prepareLock = (lanes: string, repo: string): string => join(lanes, `_app-prepare-${basename(repo)}.lock`)

const movedRefusal = (from: string, to: string): Refusal =>
    new Refusal("APP_RELEASE_AUTO_MOVED", `dev moved from ${from.slice(0, 9)} to ${to.slice(0, 9)}: nothing was released; run starci app auto-release --prepare-main --execute again`)

const assertStill = async (repo: string, from: string, deps: PrepareDeps): Promise<void> => {
    const fetched = await deps.git(repo, ["fetch", "--quiet", "origin", "dev"])
    if (!fetched.ok) throw new Refusal("APP_RELEASE_AUTO_FETCH", `git fetch origin dev: ${fetched.err}`)
    const now = (await deps.git(repo, ["rev-parse", "origin/dev"])).out
    if (now !== from) throw movedRefusal(from, now)
}

/** The full check `sha` owes: green, the commit it left on dev; red or thrown, recorded for the owner and refused. */
const settleOwed = async (given: Given, seen: AutoRelease, deps: PrepareDeps): Promise<string> => {
    const { repo, lanes, say } = given
    const record = (step: string, reason: string): void => {
        deps.record(failureFile(lanes, repo, seen.dev), { schema: "starci/app-release-failure", repo, sha: seen.dev, tag: seen.tag, step, reason, at: new Date().toISOString() })
    }
    let settled: Awaited<ReturnType<PrepareDeps["settle"]>>
    try {
        settled = await deps.settle(repo, seen.dev, lanes, say)
    } catch (error) {
        record("the full check", (error instanceof Error ? error.message : String(error)).slice(0, 700))
        throw error
    }
    if ("tip" in settled) return settled.tip
    // A push git refused because somebody else's commit came first is no red check.
    if (settled.step === PUSH_STEP) await assertStill(repo, seen.dev, deps)
    const reason = tail(settled.run)
    record(settled.step, reason)
    throw new Refusal("APP_RELEASE_AUTO_RED", `${settled.step} is red for ${seen.tag} at ${seen.dev.slice(0, 9)}: nothing was pushed; fix it in a lane on dev and ${AGAIN}: ${reason}`)
}

/** A version that is released already is this run's success only when its tag names the very commit it prepared. */
const releasedHere = async (done: AutoRelease, tip: string, deps: PrepareDeps): Promise<AutoRelease> => {
    const tagged = (await deps.git(done.repo, ["rev-parse", "--verify", "--quiet", `refs/tags/${done.tag}^{commit}`])).out
    if (tagged === tip) return { ...done, lines: [`${done.tag} is released already, from the very commit prepared here (${tip.slice(0, 9)})`] }
    throw new Refusal("APP_RELEASE_AUTO_TAKEN", `${done.tag} is released already from ${tagged.slice(0, 9)}, not from ${tip.slice(0, 9)} prepared here: nothing was released; raise the version in a lane on dev and ${AGAIN}`)
}

/** The release's own steps, where a dev that moved under its cache warm is a moved dev, not a red release. */
const releasing = (deps: PrepareDeps): PrepareDeps => ({
    ...deps,
    release: async (repo, sha, lanes, say) => {
        const failed = await deps.release(repo, sha, lanes, say)
        const moved = failed === undefined ? null : MOVED_WHILE_WARMING.exec(`${failed.run.stdout}\n${failed.run.stderr}`)
        if (moved !== null) throw movedRefusal(moved[1] ?? "", moved[2] ?? "")
        return failed
    },
})

const prepareHeld = async (given: Given, seen: AutoRelease, deps: PrepareDeps): Promise<AutoRelease> => {
    const { repo, lanes, say } = given
    const ci = await deps.ci(repo, lanes, seen.dev, say)
    await assertStill(repo, seen.dev, deps)
    if (!ci.green) throw new Refusal("APP_RELEASE_AUTO_CI", `the CI of dev ${seen.dev.slice(0, 9)} is not green (${ci.said}): nothing is released; ${ci.advice ?? AGAIN}`)
    const tip = (await owedAt(repo, seen.dev, deps.git)).length > 0 ? await settleOwed(given, seen, deps) : seen.dev
    const done = await autoRelease({ repo, lanes, sha: tip, execute: true, say }, releasing(deps))
    if (done.state === "moved") throw movedRefusal(tip, done.dev)
    if (done.state === "owed") throw new Refusal("APP_RELEASE_AUTO_OWED", `${done.lines.join("; ")}; dev ${tip.slice(0, 9)} still owes it, so ${AGAIN}`)
    if (done.state === "released-already") return releasedHere(done, tip, deps)
    if (done.state === "busy") throw new Refusal("APP_RELEASE_AUTO_BUSY", `another release of ${basename(repo)} is running: nothing was released here; ${AGAIN} once it ends`)
    return done
}

/** The dry answer: what is owed, how the CI stands, and the release that would follow. Reads only. */
const wouldPrepare = async (given: Given, seen: AutoRelease, deps: PrepareDeps): Promise<AutoRelease> => {
    const short = seen.dev.slice(0, 9)
    const owed = await owedAt(given.repo, seen.dev, deps.git)
    const debt = owed.length === 0 ? `no full check is owed at dev ${short}` : `${owedLine(owed)}: --execute runs it after a green CI, then releases the commit that settles it`
    const release = `would release ${seen.tag} from dev ${short}${owed.length === 0 ? "" : " and its settlement"}: app check --release --execute, then app release push --execute (dry run; add --execute)`
    return { ...seen, state: "would-release", lines: [debt, ...(await deps.look(given.repo, seen.dev)), release] }
}

/** Prepares main of the app at `repo` from dev's tip; dry unless `execute`; one at a time for an app. */
export const prepareMain = async (given: { readonly repo: string; readonly lanes: string; readonly execute: boolean; readonly say?: (line: string) => void }, deps: PrepareDeps = realPrepareDeps): Promise<AutoRelease> => {
    const { repo, lanes, execute } = given
    const say = given.say ?? (() => undefined)
    const seen = await autoRelease({ repo, lanes, execute: false, say }, deps)
    if (seen.state === "released-already") return seen
    if (!execute) return wouldPrepare({ repo, lanes, say }, seen, deps)
    const lock = prepareLock(lanes, repo)
    if (!deps.lock(lock)) throw new Refusal("APP_RELEASE_AUTO_BUSY", `another prepare-main of ${basename(repo)} holds ${lock}: nothing was done here; ${AGAIN} once it ends`)
    try {
        return await prepareHeld({ repo, lanes, say }, seen, deps)
    } finally {
        deps.unlock(lock)
    }
}

/** The runs of the `ci` workflow of a commit that can answer for it: a pull request, or another workflow, asks another question. */
const ciRunsOf = (runs: readonly DevCiRun[]): DevCiRun[] => judgingRuns(runs).filter((run) => run.workflowName === "ci")

const isLive = (run: DevCiRun): boolean => run.conclusion !== "cancelled"

const ids = (runs: readonly DevCiRun[]): string => runs.map((run) => `ci run ${String(run.databaseId)}`).join(", ")

const stateOf = (run: DevCiRun): string => (run.status === "completed" ? run.conclusion : run.status)

/** Why ci.yml of `sha` cannot be started by hand, or undefined when it allows it. */
const noDispatch = (text: string | undefined): string | undefined => {
    if (text === undefined) return ".github/workflows/ci.yml does not exist"
    return allowsDispatch(text) ? undefined : ".github/workflows/ci.yml has no workflow_dispatch"
}

const adviceForNoRun = async (run: CiRunDeps, repo: string, sha: string, found: CiRunFound, refused: string | undefined): Promise<string> => {
    if (found.state === "superseded") return AGAIN
    const missing = noDispatch(await run.workflow(repo, sha))
    if (missing !== undefined) return `${missing} on dev: add it there (a workflow_dispatch under its on), then ${AGAIN}`
    if (refused !== undefined) return `GitHub refused to start it for this login: start it with a login that may (gh workflow run ci.yml --ref dev, or Actions, ci, Run workflow on GitHub), then ${AGAIN}`
    return `GitHub does not show the started run yet: ${AGAIN} in a few minutes`
}

const adviceFor = (verdict: DevCiVerdict): string => {
    if (verdict.state === "pending") return `it is still going: wait for it (${verdict.runs.map((run) => run.url).join(", ")}), then ${AGAIN}; it follows the same run`
    if (verdict.state === "unreadable") return `gh could not read the run: check gh auth status and the network, then ${AGAIN}`
    if (verdict.state === "superseded") return `it was cancelled again: see what cancels it (a concurrency rule of ci.yml, or somebody), then ${AGAIN}`
    const red = verdict.runs.filter((run) => RED.has(run.conclusion))
    if (red.length === 0) return `GitHub does not show its run: ${AGAIN} in a few minutes`
    const named = red.map((run) => `run ${String(run.id)} (${run.url})`).join(", ")
    return `${named} is red: if it was not the code, run it again on GitHub (gh run rerun ${String(red[0]?.id)} --failed) and ${AGAIN}; else mend it on dev`
}

/** The advice for runs that ended with no failure and no success. */
const adviceForIdle = (verdict: DevCiVerdict): string =>
    `${verdict.runs.map((run) => `run ${String(run.id)} (${run.url})`).join(", ")} proves nothing: see why it ran nothing, start ci.yml again (gh workflow run ci.yml --ref dev), then ${AGAIN}`

/** The seams of following the CI: GitHub and git to find or start the run, the watch, and how long to wait. */
export interface CiSeams {
    readonly run: CiRunDeps
    readonly watch: CiWatchDeps
    readonly limitMs: () => number
}

/** A run cancelled before or while it is followed is said, and started again once. */
export const followCi = (seams: CiSeams): PrepareDeps["ci"] => async (repo, lanes, sha, say) => {
    const short = sha.slice(0, 10)
    let refused: string | undefined
    const run: CiRunDeps = {
        ...seams.run,
        listRuns: async (root, at) => ciRunsOf(await seams.run.listRuns(root, at)).filter(isLive),
        dispatch: async (root, branch) => {
            refused = await seams.run.dispatch(root, branch)
            return refused
        },
    }
    // A cancelled run answers nothing while another does; alone, it is the answer.
    const watch: CiWatchDeps = {
        ...seams.watch,
        listRuns: async (root, at) => {
            const all = ciRunsOf(await seams.watch.listRuns(root, at))
            const live = all.filter(isLive)
            return live.length > 0 ? live : all
        },
    }
    for (let attempt = 1; ; attempt += 1) {
        const before = ciRunsOf(await seams.run.listRuns(repo, sha))
        const cancelled = before.length > 0 && !before.some(isLive) ? `${ids(before)} was cancelled, so a new run is needed` : ""
        if (cancelled !== "") say(`dev CI of ${short}: ${cancelled}`)
        const found = await ensureCiRun(repo, sha, run)
        say(`dev CI of ${short}: ${found.said}`)
        if (found.state !== "run") return { green: false, said: cancelled === "" ? found.said : `${cancelled}; ${found.said}`, advice: await adviceForNoRun(seams.run, repo, sha, found, refused) }
        const verdict = await watchDevCi({ root: repo, dir: lanes, sha, lanes: [], limitMs: seams.limitMs(), say }, watch)
        if (verdict.state === "superseded" && attempt < 2) continue
        // The watcher counts a skipped, neutral or stale run as green; a release counts only a success.
        if (verdict.state === "green") return verdict.runs.some((each) => each.conclusion === "success") ? { green: true, said: verdict.reason } : { green: false, said: `no run succeeded: ${verdict.reason}`, advice: adviceForIdle(verdict) }
        const word = verdict.state === "superseded" ? "cancelled" : verdict.state
        return { green: false, said: `${word}: ${verdict.reason}`, advice: adviceFor(verdict) }
    }
}

/** What --execute would hold against runs that are there, for the dry answer. */
const heldAgainst = (live: readonly DevCiRun[]): string => {
    if (live.some((run) => run.status === "completed" && RED.has(run.conclusion))) return "; it refuses a red one: if that was not the code, run it again on GitHub first"
    return live.every((run) => run.status === "completed") && !live.some((run) => run.conclusion === "success") ? "; none succeeded, so it refuses them" : ""
}

/** The CI half of the dry answer: the run of `sha` and its state, or whether one would be started. Reads only. */
export const lookCi = (seams: Pick<CiRunDeps, "listRuns" | "workflow">): PrepareDeps["look"] => async (repo, sha) => {
    const short = sha.slice(0, 9)
    let runs: DevCiRun[]
    try {
        runs = ciRunsOf(await seams.listRuns(repo, sha))
    } catch (error) {
        return [`CI of dev ${short}: could not be read (${error instanceof Error ? error.message : String(error)})`]
    }
    const live = runs.filter(isLive)
    if (live.length > 0) {
        const listed = live.map((run) => `ci run ${String(run.databaseId)}: ${stateOf(run)}`).join(", ")
        return [`CI of dev ${short}: ${listed}; --execute follows it and starts none${heldAgainst(live)}`]
    }
    const first = runs.length === 0 ? `no ci run of dev ${short}` : `${ids(runs)} of dev ${short} was cancelled, so a new one is needed`
    const missing = noDispatch(await seams.workflow(repo, sha))
    return [missing === undefined ? `${first}; --execute would start ci.yml on dev (dev's ci.yml allows it; whether this login may is known only when it tries)` : `${first}; --execute could start none: ${missing} on dev`]
}

/** The seams of the full check: the worktree it runs in, git there, the tools it starts, and the dev lock (the answer releases it). */
export interface SettleSeams {
    readonly worktree: typeof inAppWorktree
    readonly git: AutoReleaseDeps["git"]
    readonly tool: typeof captureTool
    readonly devLock: (lanes: string, say: (line: string) => void) => Promise<() => void>
}

export const fullCheck = (seams: SettleSeams): PrepareDeps["settle"] => (repo, sha, lanes, say) =>
    seams.worktree({ repo, sha, lanes, holder: `prepare-${basename(repo)}-${sha.slice(0, 9)}`, label: "APP_RELEASE_AUTO", say }, async (tree, spawned) => {
        const git = async (args: readonly string[]): Promise<string> => {
            const run = await seams.git(tree, args)
            if (!run.ok) throw new Refusal("APP_RELEASE_AUTO_SETTLE", `git ${args[0] ?? ""}: ${run.err}`)
            return run.out
        }
        say(`starci ${CHECK_COMMAND.join(" ")} in ${tree}: the full check dev owes`)
        const checked = await seams.tool(process.execPath, [appCli(tree), ...CHECK_COMMAND], tree, { env: { STARCI_JUDGED_BRANCH: "main" }, onSpawn: spawned })
        if (checked.exitCode !== 0) return { step: `starci ${CHECK_COMMAND.join(" ")}`, run: checked }
        if (existsSync(join(tree, CHECK_CACHE_DIR))) await git(["add", "--all", "--", CHECK_CACHE_DIR])
        const written = await git(["write-tree"])
        await git(["-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "-m", `check: the full check dev owed is green at ${sha.slice(0, 9)}\n\n${settledTrailer(written)}`])
        const release = await seams.devLock(lanes, say)
        try {
            const pushed = await seams.tool(process.execPath, [appCli(tree), "app", "push", "origin", "HEAD:refs/heads/dev"], tree, { onSpawn: spawned })
            if (pushed.exitCode !== 0) return { step: PUSH_STEP, run: pushed }
            // Read after the push, in this worktree: the push may have added a cache commit on top, and origin may hold a newer commit of somebody else.
            return { tip: await git(["rev-parse", "HEAD"]) }
        } finally {
            release()
        }
    })

const realDevLock: SettleSeams["devLock"] = async (lanes, say) => {
    const scope = lockScope("app")
    await takeDevLock(lanes, say, scope)
    return () => { releaseLockFile(landPaths(lanes, scope).devLock, process.pid); }
}

export const realPrepareDeps: PrepareDeps = {
    ...realAutoReleaseDeps,
    ci: followCi({ run: realCiRunDeps, watch: realCiWatchDeps, limitMs: () => loadDevSettings().ciWatch.minutes * 60_000 }),
    look: lookCi(realCiRunDeps),
    settle: fullCheck({ worktree: inAppWorktree, git: gitOutcome, tool: captureTool, devLock: realDevLock }),
}
