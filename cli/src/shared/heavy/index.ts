import { randomBytes } from "node:crypto"
import { basename } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { allocation, parentKey } from "../allocation.js"
import { Refusal } from "../errors.js"
import { EXIT_TIMEOUT, ToolIncomplete, captureCommand } from "../exec.js"
import type { RunOptions, ToolRun } from "../exec.js"
import { INTERRUPTED, wasInterrupted } from "../interrupt.js"
import { peakProbe } from "../peak-rss.js"
import { listProcesses } from "../process-table.js"
import { withCore } from "../state/store.js"
import { oomNote, ranOutOfHeap, sizedArgv, testRunEnv, withHeap } from "./child.js"
import type { ChildLimits } from "./child.js"
import { asksDaemon, demandFor, programOf, recordSample } from "./figure.js"
import type { Demand, MemorySample } from "./figure.js"
import { heavyPorts, ledgerHost, liveMachine, thisProcess } from "./host.js"
import type { Machine } from "./host.js"
import { ledgerOn } from "./ledger.js"
import { pruneRunLogs, runLogOn } from "./log.js"
import { acquire, bookedOf, holds, poolCapOf, rebook, recordChild, recordTaken, release } from "./pool.js"
import type { Admitted, Booking } from "./pool.js"
import { HEAVY_PRIORITY, heapFor, kindTimeoutMs, machineWorkers, plannedMb, smokeFreeMb, testRunSizing } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { followServer, serverBooking } from "./server.js"
import { firstRun, smokeBar, smokeBookingMb, watchFloor, watchSmoke } from "./smoke.js"
import type { FirstRun, SmokeStop, SmokeWatch } from "./smoke.js"
import { SMOKE_LIMIT, TIMED_OUT } from "./types.js"
import type { CoordinatorKind, Figure, Kind, Ledger, RunEnd, RunLog, RunRequest, RunResult } from "./types.js"
import { estimateMb, inputsOf } from "./workload.js"

export { COORDINATOR_KINDS, RUN_KINDS, SMOKE_KINDS, SMOKE_LIMIT, TIMED_OUT } from "./types.js"
export type { CoordinatorKind, EndState, Figure, FigureSource, Kind, Ledger, RunEnd, RunLog, RunProcess, RunRequest, RunResult, RunStart, State } from "./types.js"

/**
 * The one door for heavy work: every compiler, linter, test run, build, install and container of the CLI goes through `run` and no other (the heavy-sites check
 * holds it). A run is a row of the ledger before it is anything else, then waits its turn in the pool, then is one child, then one end. A verb that only calls
 * other runs is a `coordinate`d one: it has a row, so what it starts has a parent, and it takes nothing from the pool.
 */

/** The seams of the door: the host, its store, and the spawn. The live ones, or a spec's. */
export interface DoorHost {
    readonly machine: Machine
    readonly ledger: Ledger
    readonly log: (id: string, kind: Kind | CoordinatorKind) => RunLog
    readonly capture: typeof captureCommand
    /** Follows the memory of a child's tree from its spawn. */
    readonly probe: typeof peakProbe
    /** Marks the lost rows and deletes the logs whose row is gone; done beside a run, never before it. */
    readonly tidy: () => Promise<void>
}

/** Rows are swept against one listing of the processes, taken without blocking: asking the OS about them one by one costs a process each. */
const tidyStore = async (): Promise<void> => {
    const host = ledgerHost()
    const rows = await listProcesses()
    if (typeof rows === "string") return
    const starts = new Map(rows.flatMap((row) => (row.startedMs === null ? [] : [[row.pid, row.startedMs] as const])))
    // Its own ledger: this one answers from the listing just taken.
    ledgerOn({ ...host, startsOf: () => starts }).sweep()
    pruneRunLogs(host.transact, host.runtimeDir)
}

let tidied = false
// One ledger per process: it remembers which processes it proved to be the same, and proving starts a process of its own.
let ledger: Ledger | undefined
const liveDoor = (): DoorHost => {
    const host = ledgerHost()
    ledger ??= ledgerOn(host)
    return {
        machine: liveMachine(),
        ledger,
        log: (id, kind) => runLogOn({ runtimeDir: host.runtimeDir, silent: heavyPorts().silent() }, id, kind),
        capture: captureCommand,
        probe: peakProbe,
        tidy: async () => {
            if (tidied) return
            tidied = true
            await tidyStore()
        },
    }
}

/** The rows this process runs under, outermost first: runs, and the pool rows of older CLI copies. */
const parentsOf = (): string[] => (allocation.getStore() ?? process.env[parentKey] ?? "").split(",").filter((id) => id !== "")

/** The run among them that is the direct parent; an older copy's id is no row of `runs`. */
const parentRun = (parents: readonly string[]): string | undefined => parents.filter((id) => /^[0-9a-f]{16}$/u.test(id)).at(-1)

/** SQLite's codes for a store that cannot be written or opened, and the file system's for its folder. */
const UNWRITABLE_SQLITE: ReadonlySet<unknown> = new Set([8, 14])
const UNWRITABLE_FOLDER: ReadonlySet<unknown> = new Set(["EACCES", "EPERM", "EROFS", "ENOENT", "ENOTDIR"])

/**
 * Whether this host has a store to share a pool through. A job container with a read-only file system has none, and nothing to share either. A busy or damaged
 * store is no such case: it refuses the run, as every other use of it does.
 */
const hasStore = (): boolean => {
    try {
        withCore(() => undefined)
        return true
    } catch (error: unknown) {
        if (error instanceof Error && (("errcode" in error && UNWRITABLE_SQLITE.has(error.errcode)) || ("code" in error && UNWRITABLE_FOLDER.has(error.code)))) return false
        throw error
    }
}

/** What is known of a request before it queues. */
interface Prepared {
    readonly request: RunRequest
    readonly rules: HeavyRules
    readonly program: string | undefined
    readonly demand: Demand | undefined
    readonly limits: ChildLimits
    readonly figure: Figure
    readonly capMb: number
}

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
    const parentMb = Math.max(sizing?.parentMb ?? 0, demand?.heapMb ?? 0)
    const test = sizing === undefined ? undefined : { ...sizing, parentMb, holdMb: parentMb + sizing.workerMb * sizing.workers }
    const heapMb = kind === "test" ? parentMb : Math.max(heapFor(rules, kind), demand?.heapMb ?? 0)
    return { request, rules, program, demand, limits: { heapMb, test }, figure: { mb: demand?.estimateMb ?? fallback, source: demand?.source ?? "cap" }, capMb }
}

/** The same run with the workers it was given in place of those it was planned with, and the figure it teaches: that of a run of that many. */
const withWorkers = (prepared: Prepared, workers: number): Prepared => {
    const { request, rules, demand, limits } = prepared
    if (limits.test === undefined || limits.test.workers === workers) return prepared
    const { parentMb, workerMb } = limits.test
    const { kind, label, cwd, workloadDir, cacheMode } = request
    return {
        ...prepared,
        limits: { ...limits, test: { parentMb, workerMb, workers, holdMb: parentMb + workerMb * workers } },
        demand: demand === undefined ? undefined : demandFor({ cwd: workloadDir ?? cwd, kind, label, fallback: parentMb + workerMb * workers, workers, mode: cacheMode }, rules.cold),
    }
}

/** What one child came to. */
interface Ended {
    readonly output: Pick<ToolRun, "stdout" | "stderr">
    readonly end: RunEnd
    readonly smoke?: SmokeStop | undefined
    readonly failedToStart?: Error | undefined
}

/** One child, from its spawn to its end: its limits, its peak, its log and, as a smoke, its watch. */
interface ChildRun {
    readonly host: DoorHost
    readonly prepared: Prepared
    readonly parents: readonly string[]
    readonly smoking: boolean
    readonly freeMb: number
    readonly log?: RunLog | undefined
    readonly spawned?: ((pid: number) => void) | undefined
    /** Whether its row was taken from under it (`starci slot kill`). */
    readonly killed?: (() => boolean) | undefined
    /** Says what a first run measured whole met: the free commit under the floor, and over it again. Absent for any other run. */
    readonly whole?: ((line: string) => void) | undefined
    /** What its process tree takes, every `TAKEN_MS`. */
    readonly takes?: ((mb: number) => void) | undefined
}

/** How often a run says what it takes: each time is a commit of the host store, and those who wait for it to end judge by minutes. */
const TAKEN_MS = 15_000

/** How far past a smoke's limit the deadline of its child lies: the watch stops it, the deadline only makes the child lead its process group (POSIX). */
const SMOKE_SLACK_MS = 60_000

const runChild = async (given: ChildRun): Promise<{ readonly ended: Ended; readonly measured: { readonly peakMb: number | null; readonly treeMb: number | null; readonly samples: number; readonly processes: number }; readonly elapsedMs: number }> => {
    const { host, prepared, parents, smoking, log } = given
    const { request, rules, limits, program } = prepared
    const inherited = request.env?.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? ""
    const heaps = limits.test === undefined ? { NODE_OPTIONS: withHeap(inherited, limits.heapMb) } : testRunEnv(limits.test, inherited)
    const probe = host.probe(rules.sampleIntervalMs)
    let watch: SmokeWatch | undefined
    let unwatch: (() => void) | undefined
    const timeoutMs = request.timeoutMs ?? kindTimeoutMs(rules, request.kind) ?? (smoking ? rules.smoke.maxSeconds * 1000 + SMOKE_SLACK_MS : undefined)
    const options: RunOptions = {
        env: { ...request.env, ...heaps, [parentKey]: parents.join(",") },
        priority: HEAVY_PRIORITY,
        ...(request.baseEnv === undefined ? {} : { baseEnv: request.baseEnv }),
        ...(request.input === undefined ? {} : { input: request.input }),
        ...(request.maxOutputBytes === undefined ? {} : { captureBytes: request.maxOutputBytes }),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        onSpawn: (pid) => {
            probe.start(pid)
            if (smoking) watch = watchSmoke(pid, rules, host.machine.watchCommitMb)
            if (given.whole !== undefined) unwatch = watchFloor(rules, host.machine.watchCommitMb, given.whole)
            given.spawned?.(pid)
            request.onSpawn?.(pid)
        },
        onData: (chunk, stream) => {
            if (request.privateOutput !== true) log?.output(chunk, stream)
            request.onOutput?.(chunk, stream)
        },
    }
    const telling = given.takes === undefined ? undefined : setInterval(() => {
        const mb = probe.now()
        if (mb !== undefined) given.takes?.(mb)
    }, TAKEN_MS)
    const before = Date.now()
    let output: Ended["output"] = { stdout: "", stderr: "" }
    let end: Omit<RunEnd, "peakMb">
    let failedToStart: Error | undefined
    try {
        const ran = await host.capture(sizedArgv(request, limits.test), request.cwd, options)
        output = { stdout: ran.stdout, stderr: ran.stderr }
        if (ran.timedOut) end = { state: "stopped", exitCode: null, reason: TIMED_OUT }
        else end = ran.exitCode === 0 ? { state: "passed", exitCode: 0 } : { state: "failed", exitCode: ran.exitCode, reason: `exit ${String(ran.exitCode)}` }
    } catch (error: unknown) {
        if (error instanceof ToolIncomplete) {
            // The capture was not whole. What was read goes back with the reason: a heap abort names itself there, and the caller may split its work for it.
            output = error.partial
            const reason = error.why === "overflow" ? `output over ${String(request.maxOutputBytes)} bytes` : error.why
            end = { state: "failed", exitCode: null, reason }
        } else {
            failedToStart = error instanceof Error ? error : new Error(String(error))
            end = { state: "failed", exitCode: null, reason: error instanceof Error ? error.message : String(error) }
        }
    }
    const smoke = watch?.stopped()
    watch?.end()
    unwatch?.()
    clearInterval(telling)
    const elapsedMs = Date.now() - before
    const tree = probe.finish()
    if (end.state === "failed" && wasInterrupted()) end = { state: "stopped", exitCode: null, reason: INTERRUPTED }
    else if (smoke !== undefined) end = smoke === "time" ? { state: "measured", exitCode: null, reason: SMOKE_LIMIT } : { state: "stopped", exitCode: null, reason: "the free commit fell under commitFloorMb" }
    else if (end.state === "failed" && failedToStart === undefined && given.killed?.() === true) end = { state: "stopped", exitCode: null, reason: "killed" }
    // Read from outside its client, or not at all: what a client that only asks a daemon takes says nothing of the work.
    const outside = request.containerPeakMb !== undefined && failedToStart === undefined ? await request.containerPeakMb().catch(() => null) : null
    const peakMb = request.containerPeakMb !== undefined ? outside : asksDaemon(program) ? null : (tree.peak ?? null)
    if (end.state === "failed") output = { stdout: output.stdout, stderr: `${output.stderr}${oomNote(output.stdout + output.stderr, limits, given.freeMb)}` }
    return { ended: { output, end: { ...end, peakMb }, smoke, failedToStart }, measured: { peakMb, treeMb: tree.peak ?? null, samples: tree.samples, processes: tree.processes }, elapsedMs }
}

/** `run` on the given seams. */
export const runOn = async (host: DoorHost, asked: RunRequest, stored: () => boolean = hasStore): Promise<RunResult> => {
    heavyPorts().guard(asked.kind, asked.cwd)
    const { machine, ledger } = host
    const parents = parentsOf()
    const request: RunRequest = { ...asked, parentId: asked.parentId ?? parentRun(parents) }
    const shared = stored()
    const prepared = prepare(machine, request, shared)
    const { rules, demand, limits, capMb } = prepared
    const queuedAt = new Date().toISOString()
    const answer = (id: string, startedAt: string | null, { output, end }: Pick<Ended, "output" | "end">, workers = limits.test?.workers): RunResult => ({
        id, ...output, state: end.state, exitCode: end.exitCode, peakMb: end.peakMb, reason: end.reason, queuedAt, startedAt, endedAt: new Date().toISOString(), workers,
    })
    const bar = request.smokeOnly === true ? (machine.ci ? "a CI job has nothing to measure for" : smokeBar(request, rules)) : undefined
    if (bar !== undefined) throw new Refusal("RUN_SMOKE_REFUSED", `${request.label} cannot be smoked: ${bar}`)

    if (!shared) {
        // No store to share a pool through, so nobody to share it with either: it runs as it is.
        const id = randomBytes(8).toString("hex")
        const startedAt = new Date().toISOString()
        request.onStart?.({ startedAt, reservedMb: prepared.figure.mb, workers: limits.test?.workers })
        const { ended } = await runChild({ host, prepared, parents: [...parents, id], smoking: false, freeMb: machine.freeMb() })
        if (ended.failedToStart !== undefined) throw ended.failedToStart
        return answer(id, startedAt, ended)
    }

    /** One row, one pass through the queue, one child. */
    const pass = async (figure: Figure, first: FirstRun | undefined, retryOf: string | undefined): Promise<RunResult> => {
        const id = ledger.open({ ...request, retryOf }, figure, "real")
        const log = host.log(id, request.kind)
        const finish = (ended: Pick<Ended, "end">, record?: (db: DatabaseSync) => void): void => {
            log.close()
            try {
                ledger.finish(id, ended.end, record)
            } catch (error: unknown) {
                // What the command came to stands, whatever its record did.
                log.event("error", `${request.label}: its end was not recorded: ${error instanceof Error ? error.message : String(error)}`)
            }
        }
        const booking: Booking = { id, projectId: demand?.project ?? null, kind: request.kind, label: request.label, cwd: request.cwd, mb: figure.mb, cores: limits.test?.workers ?? 1, parents, priority: request.priority }
        let admitted: Admitted
        try {
            admitted = await acquire(machine, booking, thisProcess(), { ...(first === undefined ? {} : { smokeAtMb: smokeFreeMb(rules, machine.totalMb) }), say: (line) => { log.event("info", line) } })
        } catch (error: unknown) {
            finish({ end: { state: "stopped", exitCode: null, peakMb: null, reason: error instanceof Error ? error.message : String(error) } })
            throw error
        }
        // What was asked to measure only stops at the limit however it was admitted; else a command the pool had room for as a whole runs to its end.
        const smoking = (admitted.smoke && first === "smoke") || request.smokeOnly === true
        const whole = admitted.smoke && first === "whole"
        const startedAt = new Date().toISOString()
        const { reservedMb, freeMb } = admitted
        // A test run is given the cores that were free: fewer workers than it was planned with, and its peak is then that of the smaller run.
        const workers = limits.test === undefined ? undefined : admitted.cores
        const given = limits.test === undefined || workers === undefined ? prepared : withWorkers(prepared, workers)
        log.event("info", smoking ? `${request.label}: smoke, at most ${String(rules.smoke.maxSeconds)} s` : `${request.label}: ${whole ? "first run, started ahead of the queue and measured to its end" : "started"}`, { reservedMb, figure: figure.source })
        let unfollow = (): void => undefined
        let ran: Awaited<ReturnType<typeof runChild>>
        try {
            request.onStart?.({ startedAt, reservedMb, workers })
            ran = await runChild({
                host, prepared: given, parents: [...parents, id], smoking, freeMb, log,
                killed: () => !holds(id),
                whole: whole ? (line) => { log.event("info", `${request.label}: ${line}`) } : undefined,
                // A server's booking follows what it takes already, and a container's memory is not its client's.
                takes: request.server === true || request.containerPeakMb !== undefined || asksDaemon(prepared.program) ? undefined : (mb) => { recordTaken(id, mb) },
                spawned: (pid) => {
                    recordChild(id, pid)
                    ledger.start(id, { ...thisProcess(), pid, startedAt: new Date().toISOString() }, smoking ? "smoke" : undefined)
                    if (request.server === true) {
                        const taken = bookedOf(id)
                        unfollow = followServer(pid, rules.server, ({ treeMb, worked }) => { rebook(id, serverBooking(taken, treeMb, rules.server.margin), worked) })
                    }
                },
            })
        } catch (error: unknown) {
            finish({ end: { state: "failed", exitCode: null, peakMb: null, reason: error instanceof Error ? error.message : String(error) } })
            throw error
        } finally {
            unfollow()
            release(id)
        }
        const { ended, measured, elapsedMs } = ran
        const { smoke: stop, output } = ended
        const end: RunEnd = request.smokeOnly === true && ended.end.state === "passed" ? { ...ended.end, state: "measured" } : ended.end
        const failed = end.state === "failed" || end.state === "stopped"
        const oom = end.state === "failed" && ranOutOfHeap(output.stdout + output.stderr)
        const outside = request.containerPeakMb !== undefined
        const partialMb = stop === undefined ? undefined : smokeBookingMb(rules, measured.peakMb, capMb)
        const inputs = inputsOf(rules, request.kind, request.workloadDir ?? request.cwd)
        const delta = measured.peakMb === null ? null : measured.peakMb - figure.mb
        const sample: MemorySample = {
            runId: id, ...(request.parentId === undefined ? {} : { parentRunId: request.parentId }), ...(given.demand === undefined ? {} : { projectId: given.demand.project, job: given.demand.key }),
            kind: request.kind, folder: basename(request.workloadDir ?? request.cwd), cacheMode: request.cacheMode ?? "no-cache", inputs, workers: workers ?? null,
            source: figure.source, ...(request.kind === "test" ? {} : { sourceEstimateMb: estimateMb(rules, request.kind, inputs) }), estimateMb: figure.mb, reservedMb,
            peakMb: measured.peakMb, deltaMb: delta, deltaPercent: delta === null ? null : Math.round((1000 * delta) / figure.mb) / 10,
            elapsedMs, exitCode: end.exitCode, failed, oom, samples: measured.samples, processesAtPeak: measured.processes, hostTreeMb: measured.treeMb, scope: "command",
            measurement: measured.peakMb === null ? "unmeasured" : outside ? "cgroup-peak" : "tree-rss", ...(smoking ? { smoke: stop ?? "finished" } : {}),
        }
        const measurable = outside ? measured.peakMb !== null : !asksDaemon(prepared.program)
        finish({ end }, ended.failedToStart === undefined ? (db) => { recordSample(db, rules, given.demand, sample, { success: end.exitCode === 0, heapMb: limits.heapMb, partialMb, measurable, outside }) } : undefined)
        const said = `${request.label}: ${end.state}${end.reason === undefined ? "" : ` (${end.reason})`}`
        log.event(end.state === "passed" || end.state === "measured" ? "info" : "error", said, { peakMb: end.peakMb, seconds: Math.round(elapsedMs / 1000) })
        if (ended.failedToStart !== undefined) throw ended.failedToStart
        if (stop === undefined || request.smokeOnly === true) return answer(id, startedAt, { output, end }, workers)
        // Stopped part way: it goes back to the queue and runs for real, booked at its peak so far with the margin.
        return pass(partialMb === undefined ? figure : { mb: partialMb, source: "partial" }, undefined, id)
    }

    const [result] = await Promise.all([pass(prepared.figure, request.smokeOnly === true ? "smoke" : machine.ci ? undefined : firstRun(request, rules, demand), request.retryOf), host.tidy().catch(() => undefined)])
    return result
}

/** Runs one heavy command: books its memory in the pool every command of the host shares, waits its turn, runs it, measures it and records what it came to. */
export const run = (request: RunRequest): Promise<RunResult> => runOn(liveDoor(), request)

/** A run as the callers that read a spawned tool take it: only a run that passed has exit 0, and one that did not exit by itself says why in its stderr. */
export const asToolRun = (ran: RunResult): ToolRun => {
    const timedOut = ran.reason === TIMED_OUT
    const exitCode = ran.state === "passed" ? 0 : timedOut ? EXIT_TIMEOUT : (ran.exitCode ?? 0) === 0 ? 1 : (ran.exitCode ?? 1)
    const why = ran.exitCode === null && !timedOut ? `${ran.stderr === "" ? "" : "\n"}starci: ${ran.state} (${ran.reason ?? "no exit code"})` : ""
    return { exitCode, stdout: ran.stdout, stderr: `${ran.stderr}${why}`, timedOut }
}

/** A verb that only calls other runs. */
export interface Coordination {
    readonly kind: CoordinatorKind
    readonly label: string
    readonly cwd: string
    readonly lane?: string | undefined
    /** The MiB it books for work it still does in its own process; absent for a true coordinator, which takes nothing from the pool and never waits for it. */
    readonly ownMb?: number | undefined
}

/** What a verb's answer says of its end: the exit code it names, 1 when it says it is not ok, else 0. */
const exitOf = (value: unknown): number => {
    if (typeof value === "number") return value
    if (typeof value !== "object" || value === null) return 0
    if ("exitCode" in value && typeof value.exitCode === "number") return value.exitCode
    return "ok" in value && value.ok === false ? 1 : 0
}

/** `coordinate` on the given seams. */
export const coordinateOn = async <T>(host: DoorHost, { ownMb, ...asked }: Coordination, work: () => Promise<T>): Promise<T> => {
    const { machine, ledger } = host
    const parents = parentsOf()
    // The row is a record. A store that cannot take it (a read-only job container, a full disk) never fails the verb.
    const recorded = <V>(write: () => V): V | undefined => {
        try {
            return write()
        } catch {
            return undefined
        }
    }
    const opening = { ...asked, parentId: parentRun(parents) }
    const under = <V>(id: string | undefined, inside: () => Promise<V>): Promise<V> => (id === undefined ? inside() : allocation.run([...parents, id].join(","), inside))
    const judged = async (id: string | undefined, inside: () => Promise<T>, close: (end: RunEnd) => void): Promise<T> => {
        try {
            const value = await under(id, inside)
            const exitCode = exitOf(value)
            if (wasInterrupted()) close({ state: "stopped", exitCode: null, peakMb: null, reason: INTERRUPTED })
            else close(exitCode === 0 ? { state: "passed", exitCode, peakMb: null } : { state: "failed", exitCode, peakMb: null, reason: `exit ${String(exitCode)}` })
            return value
        } catch (error: unknown) {
            if (wasInterrupted()) close({ state: "stopped", exitCode: null, peakMb: null, reason: INTERRUPTED })
            else close({ state: "failed", exitCode: null, peakMb: null, reason: error instanceof Error ? error.message : String(error) })
            throw error
        }
    }
    if (ownMb === undefined || !hasStore()) {
        const id = recorded(() => ledger.open(opening, null, "coordinator"))
        if (id !== undefined) recorded(() => ledger.start(id))
        return judged(id, work, (end) => { if (id !== undefined) recorded(() => ledger.finish(id, end)) })
    }

    // It judges inside its own process: it books that like a command, and is measured by its own RSS.
    const rules = machine.rules()
    const demand = demandFor({ cwd: asked.cwd, kind: asked.kind, label: asked.label, fallback: ownMb }, rules.cold)
    const known = demand?.source === "history" || demand?.source === "declared"
    const figure: Figure = { mb: known ? demand.estimateMb : ownMb, source: known ? demand.source : "cap" }
    const id = ledger.open(opening, figure, "coordinator")
    const log = host.log(id, asked.kind)
    let admitted: Admitted
    try {
        admitted = await acquire(machine, { id, projectId: demand?.project ?? null, kind: asked.kind, label: asked.label, cwd: asked.cwd, mb: figure.mb, cores: 1, parents }, thisProcess(), { say: (line) => { log.event("info", line) } })
    } catch (error: unknown) {
        log.close()
        recorded(() => ledger.finish(id, { state: "stopped", exitCode: null, peakMb: null, reason: error instanceof Error ? error.message : String(error) }))
        throw error
    }
    recorded(() => ledger.start(id))
    const probe = host.probe(rules.sampleIntervalMs)
    // Its process is measured once: a check nested in another verb's process shares that one's RSS.
    if (parents.length === 0) probe.start(process.pid)
    const before = Date.now()
    try {
        return await judged(id, work, (end) => {
            const seen = probe.finish()
            const peakMb = seen.rootPeak ?? null
            const delta = peakMb === null ? null : peakMb - figure.mb
            const sample: MemorySample = {
                runId: id, ...(opening.parentId === undefined ? {} : { parentRunId: opening.parentId }), ...(demand === undefined ? {} : { projectId: demand.project, job: demand.key }),
                kind: asked.kind, folder: basename(asked.cwd), cacheMode: "no-cache", inputs: { files: 0, bytes: 0, lockBytes: 0 }, workers: null, source: figure.source, estimateMb: figure.mb, reservedMb: admitted.reservedMb,
                peakMb, deltaMb: delta, deltaPercent: delta === null ? null : Math.round((1000 * delta) / figure.mb) / 10, elapsedMs: Date.now() - before, exitCode: end.exitCode,
                failed: end.state !== "passed", oom: false, samples: seen.samples, processesAtPeak: seen.processes, hostTreeMb: seen.peak ?? null, scope: parents.length > 0 ? "nested" : seen.shared === true ? "shared" : "coordinator",
                measurement: peakMb === null ? "unmeasured" : "root-rss",
            }
            log.close()
            recorded(() => ledger.finish(id, { ...end, peakMb }, (db) => { recordSample(db, rules, demand, sample, { success: end.state === "passed", heapMb: ownMb, measurable: peakMb !== null, outside: false }) }))
        })
    } finally {
        release(id)
    }
}

/** Runs a verb that calls other runs under a row of its own (mode `coordinator`), so that their `parent_id` points at a real one. */
export const coordinate = <T>(asked: Coordination, work: () => Promise<T>): Promise<T> => coordinateOn(liveDoor(), asked, work)
