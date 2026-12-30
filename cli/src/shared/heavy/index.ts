import { randomBytes } from "node:crypto"
import { basename } from "node:path"
import { Refusal } from "../errors.js"
import { EXIT_TIMEOUT } from "../exec.js"
import type { ToolRun } from "../exec.js"
import { ranOutOfHeap } from "./child.js"
import { runChild } from "./child-run.js"
import type { ChildRun, Ended, Prepared } from "./child-run.js"
import { closeRun, hasStore, liveDoor, messageOf, missOf, parentsOf } from "./door.js"
import type { DoorHost } from "./door.js"
import { asksDaemon, demandFor, programOf, recordSample } from "./figure.js"
import type { MemorySample } from "./figure.js"
import { heavyPorts, liveMachine, thisProcess } from "./host.js"
import type { Machine } from "./host.js"
import { acquire, bookedOf, holds, poolCapOf, rebook, recordChild, recordTaken, release } from "./pool.js"
import type { Admitted, Booking } from "./pool.js"
import { heapFor, machineWorkers, plannedMb, smokeFreeMb, testRunSizing } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { followServer, serverBooking } from "./server.js"
import { firstRun, smokeBar, smokeBookingMb } from "./smoke.js"
import type { FirstRun } from "./smoke.js"
import { TIMED_OUT } from "./types.js"
import type { Figure, RunEnd, RunLog, RunRequest, RunResult } from "./types.js"
import { estimateMb, inputsOf } from "./workload.js"

export { coordinate, coordinateOn, recordPlan } from "./coordinate.js"
export type { Coordination } from "./coordinate.js"
export type { DoorHost } from "./door.js"
export { COORDINATOR_KINDS, RUN_KINDS, SMOKE_KINDS, SMOKE_LIMIT, TIMED_OUT } from "./types.js"
export type { CoordinatorKind, EndState, Figure, FigureSource, Kind, Ledger, PlannedStep, RunEnd, RunLog, RunProcess, RunRequest, RunResult, RunStart, State } from "./types.js"

/**
 * The one door for heavy work: every compiler, linter, test run, build, install and container of the CLI goes through `run` and no other (the heavy-sites check
 * holds it). A run is a row of the ledger before it is anything else, then waits its turn in the pool, then is one child, then one end. A verb that only calls
 * other runs is a `coordinate`d one: it has a row, so what it starts has a parent, and it takes nothing from the pool.
 */

/** The name of a program no node heap describes, weighed by `tools`. */
const toolMb = (rules: HeavyRules, program: string | undefined): number | undefined => (program === undefined ? undefined : rules.tools[program])

/** Whether a command's program has a weight of its own in `tools`: heavy work whatever kind it is run as. */
export const weighed = (argv: readonly string[]): boolean => toolMb(liveMachine().rules(), programOf(argv)) !== undefined

const prepare = (machine: Machine, request: RunRequest, stored: boolean): Prepared => {
    const rules = machine.rules()
    const { kind, label, cwd, workloadDir, cacheMode } = request
    const capMb = poolCapOf(rules, machine)
    const program = programOf(request.argv)
    const { cores } = machine
    const workers = kind === "test" ? machineWorkers(rules, capMb, request.workers) : undefined
    const sizing = kind === "test" ? testRunSizing(rules, cores, workers) : undefined
    const own = toolMb(rules, program)
    const fallback = own ?? plannedMb(rules, kind, cores, workers)
    const demand = stored ? demandFor({ cwd: workloadDir ?? cwd, kind, label, fallback, workers: sizing?.workers, mode: cacheMode, program, own: own !== undefined, measuredOutside: request.containerPeakMb !== undefined }, rules.cold) : undefined
    const parentMb = Math.max(sizing?.parentMb ?? 0, demand?.heapMb ?? 0, request.compilesFirst === true ? heapFor(rules, "tsc") : 0)
    const test = sizing === undefined ? undefined : { ...sizing, parentMb, holdMb: parentMb + sizing.workerMb * sizing.workers }
    const heapMb = kind === "test" ? parentMb : Math.max(heapFor(rules, kind), demand?.heapMb ?? 0)
    return { request, rules, program, demand, limits: { heapMb, test }, figure: { mb: demand?.estimateMb ?? fallback, source: demand?.source ?? "cap" }, capMb }
}

/** One request on its way through the door. */
interface Asked {
    readonly host: DoorHost
    readonly prepared: Prepared
    readonly parents: readonly string[]
    readonly queuedAt: string
}

const answerOf = ({ prepared, queuedAt }: Asked, id: string, startedAt: string | null, { output, end }: Pick<Ended, "output" | "end">): RunResult => ({
    id, ...output, state: end.state, exitCode: end.exitCode, peakMb: end.peakMb, reason: end.reason, queuedAt, startedAt, endedAt: new Date().toISOString(), workers: prepared.limits.test?.workers,
})

/** No store to share a pool through, so nobody to share it with either: it runs as it is. */
const runAlone = async (asked: Asked): Promise<RunResult> => {
    const { host, prepared, parents } = asked
    const id = randomBytes(8).toString("hex")
    const startedAt = new Date().toISOString()
    prepared.request.onStart?.({ startedAt, reservedMb: prepared.figure.mb, workers: prepared.limits.test?.workers })
    const { ended } = await runChild({ host, prepared, parents: [...parents, id], smoking: false, freeMb: host.machine.freeMb() })
    if (ended.failedToStart !== undefined) throw ended.failedToStart
    return answerOf(asked, id, startedAt, ended)
}

/** One pass through the queue: a row, what it is booked at, and how it was admitted. */
interface Pass {
    readonly id: string
    readonly log: RunLog
    readonly figure: Figure
    readonly admitted: Admitted
    readonly smoking: boolean
    /** A first run the pool had room for as a whole, ahead of the queue. */
    readonly whole: boolean
}

const stoppedBy = (error: unknown, state: "stopped" | "failed"): RunEnd => ({ state, exitCode: null, peakMb: null, reason: messageOf(error) })

/** Opens the row of a pass and waits its turn. */
const admit = async ({ host, prepared, parents }: Asked, figure: Figure, first: FirstRun | undefined, retryOf: string | undefined): Promise<Pass> => {
    const { machine, ledger } = host
    const { request, rules, demand } = prepared
    const id = ledger.open({ ...request, retryOf }, figure, "real")
    const log = host.log(id, request.kind)
    const booking: Booking = { id, projectId: demand?.project ?? null, kind: request.kind, label: request.label, cwd: request.cwd, mb: figure.mb, parents, priority: request.priority }
    try {
        const admitted = await acquire(machine, booking, thisProcess(), { ...(first === undefined ? {} : { smokeAtMb: smokeFreeMb(rules, machine.totalMb) }), say: (line) => { log.event("info", line) } })
        // What was asked to measure only stops at the limit however it was admitted; else a command the pool had room for as a whole runs to its end.
        return { id, log, figure, admitted, smoking: (admitted.smoke && first === "smoke") || request.smokeOnly === true, whole: admitted.smoke && first === "whole" }
    } catch (error: unknown) {
        closeRun(ledger, log, { id, label: request.label }, stoppedBy(error, "stopped"))
        throw error
    }
}

const startedLine = ({ label }: RunRequest, rules: HeavyRules, { smoking, whole }: Pass): string => {
    if (smoking) return `${label}: smoke, at most ${String(rules.smoke.maxSeconds)} s`
    return `${label}: ${whole ? "first run, started ahead of the queue and measured to its end" : "started"}`
}

type ChildEnd = Awaited<ReturnType<typeof runChild>>

/** The child of a pass, from its start to its end; its booking goes with it. */
const childOf = async ({ host, prepared, parents }: Asked, pass: Pass, startedAt: string): Promise<ChildEnd> => {
    const { request, rules, limits } = prepared
    const { id, log, smoking, whole, admitted } = pass
    let unfollow = (): void => undefined
    const spawned = (pid: number): void => {
        recordChild(id, pid)
        host.ledger.start(id, { ...thisProcess(), pid, startedAt: new Date().toISOString() }, smoking ? "smoke" : undefined)
        if (request.server !== true) return
        const taken = bookedOf(id)
        unfollow = followServer(pid, rules.server, ({ treeMb, worked }) => { rebook(id, serverBooking(taken, treeMb, rules.server.margin), worked) })
    }
    const child: ChildRun = {
        host, prepared, parents: [...parents, id], smoking, freeMb: admitted.freeMb, log, spawned,
        killed: () => !holds(id),
        whole: whole ? (line) => { log.event("info", `${request.label}: ${line}`) } : undefined,
        // A server's booking follows what it takes already, and a container's memory is not its client's.
        takes: request.server === true || request.containerPeakMb !== undefined || asksDaemon(prepared.program) ? undefined : (mb) => { recordTaken(id, mb) },
    }
    try {
        request.onStart?.({ startedAt, reservedMb: admitted.reservedMb, workers: limits.test?.workers })
        return await runChild(child)
    } catch (error: unknown) {
        closeRun(host.ledger, log, { id, label: request.label }, stoppedBy(error, "failed"))
        throw error
    } finally {
        unfollow()
        release(id)
    }
}

/** What a pass leaves in the history the next figure is read from. */
const sampleOf = ({ request, rules, demand, limits }: Prepared, { id, figure, admitted, smoking }: Pass, { ended, measured, elapsedMs }: ChildEnd, end: RunEnd): MemorySample => {
    const folder = request.workloadDir ?? request.cwd
    const inputs = inputsOf(rules, request.kind, folder)
    const { output, smoke } = ended
    const read = request.containerPeakMb === undefined ? "tree-rss" : "cgroup-peak"
    return {
        runId: id, ...(request.parentId === undefined ? {} : { parentRunId: request.parentId }), ...(demand === undefined ? {} : { projectId: demand.project, job: demand.key }),
        kind: request.kind, folder: basename(folder), cacheMode: request.cacheMode ?? "no-cache", inputs, workers: limits.test?.workers ?? null,
        source: figure.source, ...(request.kind === "test" ? {} : { sourceEstimateMb: estimateMb(rules, request.kind, inputs) }), estimateMb: figure.mb, reservedMb: admitted.reservedMb,
        peakMb: measured.peakMb, ...missOf(measured.peakMb, figure.mb),
        elapsedMs, exitCode: end.exitCode, failed: end.state === "failed" || end.state === "stopped", oom: end.state === "failed" && ranOutOfHeap(output.stdout + output.stderr),
        samples: measured.samples, processesAtPeak: measured.processes, hostTreeMb: measured.treeMb, scope: "command",
        measurement: measured.peakMb === null ? "unmeasured" : read, ...(smoking ? { smoke: smoke ?? "finished" } : {}),
    }
}

/** One row, one pass through the queue, one child. */
const passOf = async (asked: Asked, figure: Figure, first: FirstRun | undefined, retryOf: string | undefined): Promise<RunResult> => {
    const { host, prepared } = asked
    const { request, rules, demand, limits, capMb } = prepared
    const pass = await admit(asked, figure, first, retryOf)
    const { id, log } = pass
    const startedAt = new Date().toISOString()
    log.event("info", startedLine(request, rules, pass), { reservedMb: pass.admitted.reservedMb, figure: figure.source })
    const ran = await childOf(asked, pass, startedAt)
    const { ended, measured, elapsedMs } = ran
    const end: RunEnd = request.smokeOnly === true && ended.end.state === "passed" ? { ...ended.end, state: "measured" } : ended.end
    const outside = request.containerPeakMb !== undefined
    const partialMb = ended.smoke === undefined ? undefined : smokeBookingMb(rules, measured.peakMb, capMb)
    const measurable = outside ? measured.peakMb !== null : !asksDaemon(prepared.program)
    const sample = sampleOf(prepared, pass, ran, end)
    closeRun(host.ledger, log, { id, label: request.label }, end, ended.failedToStart === undefined ? (db) => { recordSample(db, rules, demand, sample, { success: end.exitCode === 0, heapMb: limits.heapMb, partialMb, measurable, outside }) } : undefined)
    const why = end.reason === undefined ? "" : ` (${end.reason})`
    log.event(end.state === "passed" || end.state === "measured" ? "info" : "error", `${request.label}: ${end.state}${why}`, { peakMb: end.peakMb, seconds: Math.round(elapsedMs / 1000) })
    if (ended.failedToStart !== undefined) throw ended.failedToStart
    if (ended.smoke === undefined || request.smokeOnly === true) return answerOf(asked, id, startedAt, { output: ended.output, end })
    // Stopped part way: it goes back to the queue and runs for real, booked at its peak so far with the margin.
    return passOf(asked, partialMb === undefined ? figure : { mb: partialMb, source: "partial" }, undefined, id)
}

/** Refuses a run that was asked to measure only and cannot. */
const assertSmokes = (request: RunRequest, rules: HeavyRules, ci: boolean): void => {
    if (request.smokeOnly !== true) return
    const bar = ci ? "a CI job has nothing to measure for" : smokeBar(request, rules)
    if (bar !== undefined) throw new Refusal("RUN_SMOKE_REFUSED", `${request.label} cannot be smoked: ${bar}`)
}

const firstOf = (request: RunRequest, { rules, demand }: Prepared, ci: boolean): FirstRun | undefined => {
    if (request.smokeOnly === true) return "smoke"
    return ci ? undefined : firstRun(request, rules, demand)
}

/** `run` on the given seams. */
export const runOn = async (host: DoorHost, given: RunRequest, stored: () => boolean = hasStore): Promise<RunResult> => {
    heavyPorts().guard(given.kind, given.cwd)
    const { machine } = host
    await machine.look()
    const parents = parentsOf()
    const request: RunRequest = { ...given, parentId: given.parentId ?? parents.at(-1) }
    const shared = stored()
    const prepared = prepare(machine, request, shared)
    const asked: Asked = { host, prepared, parents, queuedAt: new Date().toISOString() }
    assertSmokes(request, prepared.rules, machine.ci)
    if (!shared) return runAlone(asked)
    const [result] = await Promise.all([passOf(asked, prepared.figure, firstOf(request, prepared, machine.ci), request.retryOf), host.tidy().catch(() => undefined)])
    return result
}

/** Runs one heavy command: books its memory in the pool every command of the host shares, waits its turn, runs it, measures it and records what it came to. */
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
