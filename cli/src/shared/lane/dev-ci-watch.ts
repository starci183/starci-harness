import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import { captureTool } from "../exec.js"
import type { ToolRun } from "../exec.js"
import { gitOutcome } from "../git.js"
import { profileNameFor } from "./land-profile.js"
import { SWITCH_FILES, switchOnIn } from "./owed-check.js"
import { startRelayed } from "../relay.js"
import { skipsCi } from "../skip-ci.js"
import { ensureCiRun, judgingRuns, listCommitRuns, realCiRunDeps } from "./dev-ci-run.js"
import type { CiRunDeps, CiRunFound, DevCiRun } from "./dev-ci-run.js"
import { landPaths, writeJsonWhole, writeStatus } from "./lane-state.js"
import type { LaneStatus } from "./lane-state.js"
import { loadDevSettings } from "../config/machines.js"
import type { DevCiVerdict } from "../check/ci.js"

/** The conclusions that make a run red. */
export const RED: ReadonlySet<string> = new Set(["failure", "timed_out", "startup_failure", "action_required"])

/**
 * The verdict of the runs of one sha, pure. Only the runs that judge a landed commit count (`judgingRuns`). No run yet is
 * `none`; a run still going is `pending`; any red conclusion is `red`; a run cancelled with none red is `superseded` (a newer push cancels the run of
 * the commit it replaces, contexts/work/release.md); every run success, skipped or neutral is `green`.
 */
export const devCiVerdict = (sha: string, runs: readonly DevCiRun[], at: string = new Date().toISOString()): DevCiVerdict => {
    const pushed = judgingRuns(runs)
    const listed = pushed.map((run) => ({ id: run.databaseId, workflow: run.workflowName, conclusion: run.status === "completed" ? run.conclusion : run.status, url: run.url }))
    const said = listed.map((run) => `${run.workflow} ${String(run.id)}: ${run.conclusion}`).join(", ")
    if (pushed.length === 0) return { sha, state: "none", reason: "GitHub has no run of this commit yet", runs: listed, at }
    const red = pushed.filter((run) => run.status === "completed" && RED.has(run.conclusion))
    if (red.length > 0) return { sha, state: "red", reason: said, runs: listed, at }
    if (pushed.some((run) => run.status !== "completed")) return { sha, state: "pending", reason: said, runs: listed, at }
    if (pushed.some((run) => run.conclusion === "cancelled")) return { sha, state: "superseded", reason: said, runs: listed, at }
    return { sha, state: "green", reason: said, runs: listed, at }
}

/** The seams of the watch: the real ones ask gh, sleep and notify; the specs hand in their own. */
export interface CiWatchDeps {
    readonly listRuns: (root: string, sha: string) => Promise<readonly DevCiRun[]>
    readonly pause: (ms: number) => Promise<void>
    readonly now: () => number
    readonly notify: (session: string, message: string) => Promise<ToolRun>
    /** The step after a green verdict: an app's automatic release (command/app/auto-release.ts `releaseAfterGreen`, which `lane ci-watch` hands in); said, never thrown. */
    readonly afterGreen?: (root: string, dir: string, sha: string, say: (line: string) => void) => Promise<void>
}

/**
 * Tells the coordinator session: a headless `claude -p --resume <session>` with the message, one turn, no tool allowed beyond the defaults of print mode.
 * Whether a resumed print turn reaches a session that is open in a desktop window is the host's; the loud log line is the verdict's record either way.
 */
const realNotify = (session: string, message: string): Promise<ToolRun> => captureTool("claude", ["-p", "--resume", session, "--max-turns", "1", message], process.cwd(), { timeoutMs: 120_000 })

export const realCiWatchDeps: CiWatchDeps = { listRuns: listCommitRuns, pause: (ms) => sleep(ms).then(() => undefined), now: Date.now, notify: realNotify }

export interface CiWatchGiven {
    readonly root: string
    readonly dir: string
    readonly sha: string
    readonly lanes: readonly string[]
    /** Give up after this long and write `pending` (default `ciWatch.minutes`, 45). */
    readonly limitMs: number
    readonly pollMs?: number
    /** A commit nothing may have a run of: with none after three minutes the verdict is `skipped`, not red (land.unchecked of this computer). */
    readonly mayStartNone?: boolean
    readonly notifySession?: string
    readonly say: (line: string) => void
}

/** How long a commit may stand without any run before that is the verdict: the landing has already looked for one and tried to start it. */
const NO_RUN_MS = 3 * 60_000

/** Where the verdict of a dev sha is kept. */
export const devCiFile = (dir: string, sha: string): string => join(landPaths(dir).status, "_dev-ci", `${sha}.json`)

const readLaneStatus = (dir: string, lane: string): LaneStatus | undefined => {
    const file = join(landPaths(dir).status, `${lane}.json`)
    if (!existsSync(file)) return undefined
    try {
        return JSON.parse(readFileSync(file, "utf8")) as LaneStatus
    } catch {
        return undefined
    }
}

/** Writes the verdict: its own file, and the `ci` of each lane whose status still says it landed as this sha (a lane registered again keeps its new status). */
export const writeDevCiVerdict = (dir: string, lanes: readonly string[], verdict: DevCiVerdict): void => {
    writeJsonWhole(devCiFile(dir, verdict.sha), { ...verdict, lanes })
    for (const lane of lanes) {
        const status = readLaneStatus(dir, lane)
        if (status?.state === "landed" && status.sha === verdict.sha) writeStatus(dir, { ...status, ci: verdict })
    }
}

/** The loud lines of a red dev, for the log and the landing's output. */
export const redBanner = (verdict: DevCiVerdict, lanes: readonly string[]): string[] => {
    const bar = "!".repeat(78)
    return [bar, `!!! DEV CI IS RED at ${verdict.sha.slice(0, 10)} (landed: ${lanes.join(", ")})`, ...verdict.runs.filter((run) => RED.has(run.conclusion)).map((run) => `!!! ${run.workflow} ${String(run.id)}: ${run.conclusion} ${run.url}`), "!!! dev is not reverted or blocked: fix it in a lane (gh run view <id> --log-failed)", bar]
}

/**
 * Follows the runs of `sha` until they settle or `limitMs` passes, then writes the verdict (pending when the limit came first, unreadable when gh
 * could not answer the last time it was asked). A commit GitHub still has no run of after three minutes is red: nothing judges it, and waiting starts none; where `mayStartNone` it is skipped. A red verdict is said loudly and sent to `notifySession` when one is set; a failed send is said, never
 * thrown. Never touches dev.
 */
export const watchDevCi = async (given: CiWatchGiven, deps: CiWatchDeps = realCiWatchDeps): Promise<DevCiVerdict> => {
    const { root, dir, sha, lanes, limitMs, say } = given
    const pollMs = given.pollMs ?? 30_000
    const until = deps.now() + limitMs
    const runBy = deps.now() + Math.min(limitMs, NO_RUN_MS)
    let verdict: DevCiVerdict
    for (;;) {
        try {
            verdict = devCiVerdict(sha, await deps.listRuns(root, sha), new Date(deps.now()).toISOString())
        } catch (error) {
            verdict = { sha, state: "unreadable", reason: error instanceof Error ? error.message : String(error), runs: [], at: new Date(deps.now()).toISOString() }
        }
        if (verdict.state === "red" || verdict.state === "green" || verdict.state === "superseded") break
        if (verdict.state === "none" && deps.now() + pollMs > runBy) {
            verdict = given.mayStartNone === true
                ? { ...verdict, state: "skipped", reason: "GitHub started no run of this commit, and land.unchecked asks for none" }
                : { ...verdict, state: "red", reason: "GitHub has no run of this commit, so nothing judged it: start ci.yml on its branch (gh workflow run ci.yml --ref <branch>)" }
            break
        }
        if (deps.now() + pollMs > until) {
            if (verdict.state === "pending") verdict = { ...verdict, reason: `still running after ${String(Math.round(limitMs / 60_000))} min: ${verdict.reason}` }
            break
        }
        await deps.pause(pollMs)
    }
    writeDevCiVerdict(dir, lanes, verdict)
    say(`dev CI of ${sha.slice(0, 10)}: ${verdict.state} (${verdict.reason})`)
    if (verdict.state === "green" && deps.afterGreen !== undefined) await deps.afterGreen(root, dir, sha, say)
    if (verdict.state === "red") {
        for (const line of redBanner(verdict, lanes)) say(line)
        if (given.notifySession === undefined) say("no ciWatch.notifySession in the local settings: the red verdict is in this log and the lanes' status files only")
        else {
            const message = `[lane ci-watch] dev CI is RED at ${sha} after landing ${lanes.join(", ")}: ${verdict.reason}. Dev was not reverted; fix it in a lane.`
            try {
                const sent = await deps.notify(given.notifySession, message)
                say(sent.exitCode === 0 ? `told session ${given.notifySession}` : `could not tell session ${given.notifySession} (claude exited ${String(sent.exitCode)}): ${sent.stderr.trim().split("\n")[0] ?? ""}`)
            } catch (error) {
                say(`could not tell session ${given.notifySession}: ${error instanceof Error ? error.message : String(error)}`)
            }
        }
    }
    return verdict
}

const mainScript = (): string => join(dirname(fileURLToPath(import.meta.url)), "..", "..", "main.js")

/**
 * The script the detached watcher runs. It lives up to `ciWatch.minutes` (45), and a process running from `<app>/node_modules/starci-harness/dist/main.js` holds that
 * folder, so the lane pull that swaps the checkout's node_modules refused LANE_PULL_SWAP (EPERM) for as long as the watcher lived. The watcher therefore runs the
 * machine's own CLI copy, `<lanes>/_cli-current/cli/dist/main.js` (command/lane/cli-copy.ts), a folder no app's sync or lane removal ever moves; only a host that has
 * no such copy yet runs the script of the caller, and says so.
 */
export const watcherScript = (dir: string, running: string = mainScript(), exists: (file: string) => boolean = existsSync): { readonly script: string; readonly note: string | undefined } => {
    const machine = join(dir, "_cli-current", "cli", "dist", "main.js")
    if (exists(machine)) return { script: machine, note: undefined }
    return { script: running, note: `no machine CLI copy at ${machine}: the watcher runs ${running}, which holds that install until it ends` }
}

/** The search never stops a landing: what GitHub or git did not answer is said, and the watcher asks again. */
const findRun = async (root: string, sha: string, deps: CiRunDeps, dispatch: boolean): Promise<CiRunFound> => {
    try {
        return await ensureCiRun(root, sha, deps, dispatch)
    } catch (error) {
        return { state: "none", said: `its run could not be looked up (${error instanceof Error ? error.message : String(error)})` }
    }
}

/**
 * Starts the watch of a landed sha detached (the relay), so the landing returns at once; its output goes to `<lanes>/_land-status/_dev-ci/<sha>.log`.
 * A failure to start is said, never thrown: the landing stands. A commit that says GitHub shall start no run (shared/skip-ci.ts) is not watched: its verdict is `skipped` at
 * once, and so is one of a repository whose own switch lands before the full check (`land.unchecked` as the commit holds it): a landing starts no CI there and waits for
 * none. With the switch of this computer alone nothing is started, and a run GitHub started by itself is followed. Any other needs a run: the landing says which one it
 * is, or starts it (dev-ci-run.ts), or says there is none, and then the watcher ends red.
 */
export const startDevCiWatch = async (root: string, dir: string, sha: string, lanes: readonly string[], say: (line: string) => void, seams: { readonly start: typeof startRelayed; readonly run: CiRunDeps } = { start: startRelayed, run: realCiRunDeps }): Promise<void> => {
    if (await skipsCi(root, sha)) {
        writeDevCiVerdict(dir, lanes, { sha, state: "skipped", reason: "the commit says [skip ci]: GitHub starts no run", runs: [], at: new Date().toISOString() })
        say(`dev CI of ${sha.slice(0, 10)}: skipped by the commit itself, so nothing is watched`)
        return
    }
    const profile = profileNameFor(root, undefined)
    if (await switchOnIn(root, profile, sha, gitOutcome)) {
        const reason = `land.unchecked of ${SWITCH_FILES[profile]}: a landing starts no CI run`
        writeDevCiVerdict(dir, lanes, { sha, state: "skipped", reason, runs: [], at: new Date().toISOString() })
        say(`dev CI of ${sha.slice(0, 10)}: ${reason}, and none is watched`)
        return
    }
    const found = await findRun(root, sha, seams.run, !loadDevSettings().land.unchecked)
    say(`dev CI of ${sha.slice(0, 10)}: ${found.said}`)
    if (found.state === "superseded") {
        writeDevCiVerdict(dir, lanes, { sha, state: "superseded", reason: found.said, runs: [], at: new Date().toISOString() })
        return
    }
    const log = join(landPaths(dir).status, "_dev-ci", `${sha}.log`)
    try {
        const { script, note } = watcherScript(dir)
        const pid = await seams.start([process.execPath, script, "lane", "ci-watch", sha, "--dir", dir, "--lanes", lanes.join(",")], root, log)
        say(`dev CI of ${sha.slice(0, 10)}: watched in the background (pid ${String(pid)}, ${String(loadDevSettings().ciWatch.minutes)} min limit); verdict in ${devCiFile(dir, sha)} and the lanes' status, log ${log}${note === undefined ? "" : `; ${note}`}`)
    } catch (error) {
        say(`dev CI of ${sha.slice(0, 10)}: the watcher did not start (${error instanceof Error ? error.message : String(error)}); check it with gh run list --commit ${sha}`)
    }
}
