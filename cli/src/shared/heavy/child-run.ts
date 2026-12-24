import { parentKey } from "../allocation.js"
import { ToolIncomplete } from "../exec.js"
import type { RunOptions, ToolRun } from "../exec.js"
import { INTERRUPTED, wasInterrupted } from "../interrupt.js"
import type { peakProbe } from "../peak-rss.js"
import { oomNote, sizedArgv, testRunEnv, withHeap } from "./child.js"
import type { ChildLimits } from "./child.js"
import { idleNote, watchWork } from "./deadline.js"
import type { WorkWatch } from "./deadline.js"
import { messageOf } from "./door.js"
import type { DoorHost } from "./door.js"
import { asksDaemon } from "./figure.js"
import type { Demand } from "./figure.js"
import { HEAVY_PRIORITY, kindTimeoutMs } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { stopTree, watchFloor, watchSmoke } from "./smoke.js"
import type { SmokeStop, SmokeWatch } from "./smoke.js"
import { SMOKE_LIMIT, TIMED_OUT } from "./types.js"
import type { Figure, RunEnd, RunLog, RunRequest } from "./types.js"

/** One child of the door (index.ts), from its spawn to its end: its limits, its memory, its output and why it stopped. */

/** What is known of a request before it queues. */
export interface Prepared {
    readonly request: RunRequest
    readonly rules: HeavyRules
    readonly program: string | undefined
    readonly demand: Demand | undefined
    readonly limits: ChildLimits
    readonly figure: Figure
    readonly capMb: number
}

/** What one child came to. */
export interface Ended {
    readonly output: Pick<ToolRun, "stdout" | "stderr">
    readonly end: RunEnd
    readonly smoke?: SmokeStop | undefined
    readonly failedToStart?: Error | undefined
}

/** One child, from its spawn to its end: its limits, its peak, its log and, as a smoke, its watch. */
export interface ChildRun {
    readonly host: DoorHost
    readonly prepared: Prepared
    readonly parents: readonly string[]
    readonly smoking: boolean
    readonly freeMb: number
    readonly log?: RunLog | undefined
    readonly spawned?: ((pid: number) => void) | undefined
    /** Whether its row was taken from under it (`starci lane kill`). */
    readonly killed?: (() => boolean) | undefined
    /** Says what a first run measured whole met: the free commit under the floor, and over it again. Absent for any other run. */
    readonly whole?: ((line: string) => void) | undefined
    /** What its process tree takes, every `TAKEN_MS`. */
    readonly takes?: ((mb: number) => void) | undefined
}

/** What a child took while it lived. */
export interface Measured {
    readonly peakMb: number | null
    readonly treeMb: number | null
    readonly samples: number
    readonly processes: number
}

/** How often a run says what it takes: each time is a commit of the host store, and those who wait for it to end judge by minutes. */
const TAKEN_MS = 15_000

type PeakProbe = ReturnType<typeof peakProbe>

/** What looks after one child; each starts with its process. */
interface Watches {
    smoke?: SmokeWatch
    idle?: WorkWatch
    unwatch?: () => void
}

const optionsOf = (given: ChildRun, probe: PeakProbe, watches: Watches, budgetMs: number | undefined): RunOptions => {
    const { host, prepared, parents, smoking, log } = given
    const { request, rules, limits } = prepared
    const inherited = request.env?.NODE_OPTIONS ?? process.env.NODE_OPTIONS ?? ""
    const heaps = limits.test === undefined ? { NODE_OPTIONS: withHeap(inherited, limits.heapMb) } : testRunEnv(limits.test, inherited)
    return {
        env: { ...request.env, ...heaps, [parentKey]: parents.join(",") },
        priority: HEAVY_PRIORITY,
        ...(request.baseEnv === undefined ? {} : { baseEnv: request.baseEnv }),
        ...(request.input === undefined ? {} : { input: request.input }),
        ...(request.maxOutputBytes === undefined ? {} : { captureBytes: request.maxOutputBytes }),
        group: smoking || budgetMs !== undefined,
        onSpawn: (pid) => {
            probe.start(pid)
            if (budgetMs !== undefined) watches.idle = watchWork(budgetMs, rules.sampleSeconds * 1000, probe, () => { stopTree(pid) })
            if (smoking) watches.smoke = watchSmoke(pid, rules, host.machine.watchCommitMb)
            if (given.whole !== undefined) watches.unwatch = watchFloor(rules, host.machine.watchCommitMb, given.whole)
            given.spawned?.(pid)
            request.onSpawn?.(pid)
        },
        onData: (chunk, stream) => {
            watches.idle?.output()
            if (request.privateOutput !== true) log?.output(chunk, stream)
            request.onOutput?.(chunk, stream)
        },
    }
}

/** What the spawn alone says of the end. */
interface Caught {
    readonly output: Ended["output"]
    readonly end: Omit<RunEnd, "peakMb">
    readonly failedToStart?: Error | undefined
}

const caughtOf = async (given: ChildRun, options: RunOptions): Promise<Caught> => {
    const { request, limits } = given.prepared
    try {
        const ran = await given.host.capture(sizedArgv(request, limits.test), request.cwd, options)
        const output = { stdout: ran.stdout, stderr: ran.stderr }
        return { output, end: ran.exitCode === 0 ? { state: "passed", exitCode: 0 } : { state: "failed", exitCode: ran.exitCode, reason: `exit ${String(ran.exitCode)}` } }
    } catch (error: unknown) {
        if (error instanceof ToolIncomplete) {
            // The capture was not whole. What was read goes back with the reason: a heap abort names itself there, and the caller may split its work for it.
            const reason = error.why === "overflow" ? `output over ${String(request.maxOutputBytes)} bytes` : error.why
            return { output: error.partial, end: { state: "failed", exitCode: null, reason } }
        }
        return { output: { stdout: "", stderr: "" }, end: { state: "failed", exitCode: null, reason: messageOf(error) }, failedToStart: error instanceof Error ? error : new Error(messageOf(error)) }
    }
}

/** The end as what looked after the child tells it: a signal, a smoke's limit, a budget or a kill is told apart from a failure of its own. */
const settle = (given: ChildRun, caught: Caught, smoke: SmokeStop | undefined, idleMs: number | undefined): Caught => {
    const { output, end, failedToStart } = caught
    const failed = end.state === "failed"
    const stopped = (reason: string): Caught => ({ ...caught, end: { state: "stopped", exitCode: null, reason } })
    if (failed && wasInterrupted()) return stopped(INTERRUPTED)
    if (smoke === "time") return { ...caught, end: { state: "measured", exitCode: null, reason: SMOKE_LIMIT } }
    if (smoke !== undefined) return stopped("the free commit fell under commitFloorMb")
    if (!failed) return caught
    if (idleMs !== undefined) {
        const gap = output.stderr === "" ? "" : "\n"
        return { ...stopped(TIMED_OUT), output: { stdout: output.stdout, stderr: `${output.stderr}${gap}${idleNote(idleMs)}` } }
    }
    if (failedToStart === undefined && given.killed?.() === true) return stopped("killed")
    return { ...caught, output: { stdout: output.stdout, stderr: `${output.stderr}${oomNote(output.stdout + output.stderr, given.prepared.limits, given.freeMb)}` } }
}

/** The peak that counts: read from outside its client, or not at all, since what a client that only asks a daemon takes says nothing of the work. */
const peakOf = async ({ request, program }: Prepared, started: boolean, treeMb: number | null): Promise<number | null> => {
    if (request.containerPeakMb !== undefined) return started ? await request.containerPeakMb().catch(() => null) : null
    return asksDaemon(program) ? null : treeMb
}

/** Runs one child to its end. */
export const runChild = async (given: ChildRun): Promise<{ readonly ended: Ended; readonly measured: Measured; readonly elapsedMs: number }> => {
    const { host, prepared } = given
    const { request, rules } = prepared
    const probe = host.probe(rules.sampleSeconds * 1000)
    const watches: Watches = {}
    const budgetMs = request.timeoutMs ?? kindTimeoutMs(rules, request.kind)
    const options = optionsOf(given, probe, watches, budgetMs)
    const telling = given.takes === undefined ? undefined : setInterval(() => {
        const mb = probe.now()
        if (mb !== undefined) given.takes?.(mb)
    }, TAKEN_MS)
    const before = Date.now()
    const caught = await caughtOf(given, options)
    const smoke = watches.smoke?.stopped()
    watches.smoke?.end()
    watches.idle?.end()
    watches.unwatch?.()
    clearInterval(telling)
    const elapsedMs = Date.now() - before
    const tree = probe.finish()
    const { output, end, failedToStart } = settle(given, caught, smoke, watches.idle?.stopped() === true ? budgetMs : undefined)
    const treeMb = tree.peak ?? null
    const peakMb = await peakOf(prepared, failedToStart === undefined, treeMb)
    return { ended: { output, end: { ...end, peakMb }, smoke, failedToStart }, measured: { peakMb, treeMb, samples: tree.samples, processes: tree.processes }, elapsedMs }
}
