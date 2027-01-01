import { availableParallelism } from "node:os"
import { EXIT_TIMEOUT } from "../exec.js"
import type { ToolRun } from "../exec.js"
import { INTERRUPTED, assertNotInterrupted, interruptible, wasInterrupted } from "../interrupt.js"
import { runChild } from "./child.js"
import type { Ended } from "./child.js"
import { closeRun, hasStore, liveDoor, messageOf, parentsOf, withoutStore } from "./door.js"
import type { DoorHost } from "./door.js"
import { runPorts, thisProcess } from "./host.js"
import { workersOf } from "./limits.js"
import { TIMED_OUT } from "./types.js"
import type { RunRequest, RunResult } from "./types.js"

export { coordinate, recordPlan } from "./coordinate.js"
export type { Coordination } from "./coordinate.js"
export type { DoorHost } from "./door.js"
export { RUN_KINDS, TIMED_OUT } from "./types.js"
export type { CoordinatorKind, EndState, Kind, PlannedStep, RunRequest, RunResult, State } from "./types.js"

/**
 * The one door for the processes that do work: every compiler, linter, test run, build, install and container of the CLI goes through `run` and no other (the
 * spawn-sites check holds it). A run is a row of the ledger before it is anything else, then waits for a turn (turns.ts), then is one child, then one end. A verb
 * that only calls other runs is a `coordinate`d one: it has a row, so what it starts has a parent, and it takes no turn.
 */

/** One request on its way through the door. */
const perform = async (host: DoorHost, request: RunRequest, parents: readonly string[]): Promise<RunResult> => {
    const { ledger } = host
    const queuedAt = new Date().toISOString()
    const id = ledger.open(request)
    const log = host.log(id, request.kind)
    const row = { id, label: request.label }
    const workers = workersOf(request, availableParallelism())
    const giveBack = await host.takeTurn()
    const startedAt = new Date().toISOString()
    let ended: Ended
    try {
        assertNotInterrupted()
        request.onStart?.()
        log.event("info", `${request.label}: started`)
        const spawned = (pid: number): void => { ledger.start(id, { ...thisProcess(), pid, startedAt: new Date().toISOString() }) }
        ended = await runChild({ host, request, workers, parents: [...parents, id], log, spawned, killed: () => ledger.ended(id) })
    } catch (error: unknown) {
        closeRun(ledger, log, row, wasInterrupted() ? { state: "stopped", exitCode: null, reason: INTERRUPTED } : { state: "failed", exitCode: null, reason: messageOf(error) })
        throw error
    } finally {
        giveBack()
    }
    const { output, end, failedToStart } = ended
    closeRun(ledger, log, row, end)
    const why = end.reason === undefined ? "" : ` (${end.reason})`
    log.event(end.state === "passed" ? "info" : "error", `${request.label}: ${end.state}${why}`, { seconds: Math.round((Date.now() - Date.parse(startedAt)) / 1000) })
    if (failedToStart !== undefined) throw failedToStart
    return { id, ...output, ...end, queuedAt, startedAt, endedAt: new Date().toISOString(), workers }
}

/** `run` on the given seams. */
export const runOn = (host: DoorHost, given: RunRequest, stored: () => boolean = hasStore): Promise<RunResult> =>
    interruptible(async () => {
        runPorts().guard(given.kind, given.cwd)
        const parents = parentsOf()
        const request: RunRequest = { ...given, parentId: given.parentId ?? parents.at(-1) }
        const at = stored() ? host : withoutStore(host)
        const [result] = await Promise.all([perform(at, request, parents), at.tidy().catch(() => undefined)])
        return result
    })

/** Runs one command: writes its row, waits its turn, runs it to its end and records what it came to. */
export const run = (request: RunRequest): Promise<RunResult> => runOn(liveDoor(), request)

/** The exit code a caller reads: 0 for a run that passed and for no other. */
const exitCodeOf = (ran: RunResult, timedOut: boolean): number => {
    if (ran.state === "passed") return 0
    if (timedOut) return EXIT_TIMEOUT
    return (ran.exitCode ?? 0) === 0 ? 1 : (ran.exitCode ?? 1)
}

/** A run as the callers that read a spawned tool take it: only a run that passed has exit 0, and one that did not exit by itself says why in its stderr. */
export const asToolRun = (ran: RunResult): ToolRun => {
    const timedOut = ran.reason === TIMED_OUT
    const why = ran.exitCode === null && !timedOut ? [`starci: ${ran.state} (${ran.reason ?? "no exit code"})`] : []
    return { exitCode: exitCodeOf(ran, timedOut), stdout: ran.stdout, stderr: [...(ran.stderr === "" ? [] : [ran.stderr]), ...why].join("\n"), timedOut }
}
