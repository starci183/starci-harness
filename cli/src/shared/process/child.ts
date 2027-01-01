import { constants } from "node:os"
import { parentKey } from "../allocation.js"
import { ToolIncomplete, killPidTree } from "../exec.js"
import type { RunOptions, ToolRun } from "../exec.js"
import { INTERRUPTED, wasInterrupted } from "../interrupt.js"
import { idleNote, watchWork } from "./deadline.js"
import type { WorkWatch } from "./deadline.js"
import { messageOf } from "./door.js"
import type { DoorHost } from "./door.js"
import { TEST_WORKERS_ENV, argvOf, budgetMsOf, heapNote, nodeOptions } from "./limits.js"
import { KILLED, TIMED_OUT } from "./types.js"
import type { RunEnd, RunLog, RunRequest } from "./types.js"

/** One child of the door (index.ts), from its spawn to its end: its limits, its output and why it stopped. */

/** What one child came to. */
export interface Ended {
    readonly output: Pick<ToolRun, "stdout" | "stderr">
    readonly end: RunEnd
    readonly failedToStart?: Error | undefined
}

/** One child to run. */
export interface ChildRun {
    readonly host: Pick<DoorHost, "capture" | "meter">
    readonly request: RunRequest
    readonly workers: number | undefined
    /** The runs it runs under, its own last. */
    readonly parents: readonly string[]
    readonly log?: RunLog | undefined
    readonly spawned?: ((pid: number) => void) | undefined
    /** Whether its row was ended from outside (`starci lane kill`). */
    readonly killed?: (() => boolean) | undefined
}

/** Kills the process tree of `pid` this process started; where no group leads it, the process itself. */
export const stopTree = (pid: number): void => {
    if (killPidTree(pid)) return
    try {
        process.kill(pid, "SIGKILL")
    } catch {
        // It ended on its own between the check and the kill.
    }
}

/** What the spawn alone says of the end. */
const caughtOf = async ({ host, request, workers }: ChildRun, options: RunOptions): Promise<Ended> => {
    try {
        const ran = await host.capture(argvOf(request, workers), request.cwd, options)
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

/** Runs one child to its end. An interruption, its budget or a kill is told apart from a failure of its own. */
export const runChild = async (given: ChildRun): Promise<Ended> => {
    const { host, request, workers, parents, log } = given
    const budgetMs = budgetMsOf(request)
    const heap = nodeOptions(request.env?.NODE_OPTIONS ?? (request.baseEnv ?? process.env).NODE_OPTIONS ?? "")
    let watch: WorkWatch | undefined
    const caught = await caughtOf(given, {
        env: { ...request.env, NODE_OPTIONS: heap, ...(workers === undefined ? {} : { [TEST_WORKERS_ENV]: String(workers) }), [parentKey]: parents.join(",") },
        // What a person does on the same computer goes first.
        priority: constants.priority.PRIORITY_BELOW_NORMAL,
        ...(request.baseEnv === undefined ? {} : { baseEnv: request.baseEnv }),
        ...(request.input === undefined ? {} : { input: request.input }),
        ...(request.maxOutputBytes === undefined ? {} : { captureBytes: request.maxOutputBytes }),
        // It leads its group, so that its budget and `starci lane kill` end all it started.
        group: true,
        onSpawn: (pid) => {
            if (budgetMs !== undefined) watch = watchWork(budgetMs, host.meter(pid), () => { stopTree(pid) })
            given.spawned?.(pid)
            request.onSpawn?.(pid)
        },
        onData: (chunk, stream) => {
            watch?.output()
            if (request.privateOutput !== true) log?.output(chunk, stream)
            request.onOutput?.(chunk, stream)
        },
    })
    watch?.end()
    const { output, end, failedToStart } = caught
    if (end.state !== "failed") return caught
    const stopped = (reason: string, note = ""): Ended => ({ output: { stdout: output.stdout, stderr: `${output.stderr}${note === "" || output.stderr === "" ? "" : "\n"}${note}` }, end: { state: "stopped", exitCode: null, reason } })
    if (wasInterrupted()) return stopped(INTERRUPTED)
    if (watch?.stopped() === true && budgetMs !== undefined) return stopped(TIMED_OUT, idleNote(budgetMs))
    if (failedToStart === undefined && given.killed?.() === true) return stopped(KILLED)
    return { ...caught, output: { stdout: output.stdout, stderr: `${output.stderr}${heapNote(output.stdout + output.stderr, heap)}` } }
}
