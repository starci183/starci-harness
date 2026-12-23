import { basename } from "node:path"
import { Refusal } from "../errors.js"
import { ToolIncomplete, captureCommand } from "../exec.js"
import type { RunOptions } from "../exec.js"
import { HEAVY_PARENTS_ENV, programOf, testWorkerArgs, withHeavySlot, withOomNote } from "../../core/resources/heavy.js"
import type { Held } from "../../core/resources/heavy.js"
import { TIMED_OUT } from "./types.js"
import type { RunRequest, RunResult } from "./types.js"

export { RUN_KINDS, SMOKE_KINDS, TIMED_OUT } from "./types.js"
export type { EndState, Figure, FigureSource, Kind, Ledger, RunEnd, RunLog, RunProcess, RunRequest, RunResult, RunStart, State } from "./types.js"

/** The environment variable naming the run a process runs under: the default `parentId` of the runs it starts. */
export const RUN_ID_ENV = "STARCI_RUN_ID"

/** The argv of a test run with the workers it was sized to, as `workerFlags` says they reach the runner. */
const sized = (request: RunRequest, held: Held): readonly string[] => {
    const { argv, workerFlags = "argv" } = request
    if (request.kind !== "test" || workerFlags === "none" || held.test === undefined || argv.includes("--runInBand") || argv.includes("-i")) return argv
    const named = testWorkerArgs(argv, held)
    const script = argv.findIndex((part, at) => /^npm(?:\.cmd)?$/u.test(basename(part)) && argv[at + 1] === "run")
    if (named !== argv || workerFlags !== "script" || script < 0) return named
    const sets = (flag: string): boolean => argv.slice(script).some((part) => part.startsWith(flag))
    const flags = [...(sets("--maxWorkers") ? [] : [`--maxWorkers=${String(held.test.workers)}`]), ...(sets("--workerIdleMemoryLimit") ? [] : [`--workerIdleMemoryLimit=${String(held.test.workerMb)}MB`])]
    return flags.length === 0 ? argv : [...argv, ...(argv.slice(script).includes("--") ? [] : ["--"]), ...flags]
}

/**
 * The one door for heavy work: every compiler, linter, test run, build, install and container of the CLI goes through this function and no other. First cut, on
 * the governor of core/resources/heavy.ts: it queues, runs and measures; the ledger, the log and the smoke join behind this same signature.
 */
export const run = async (request: RunRequest): Promise<RunResult> => {
    if (request.smokeOnly === true) throw new Refusal("RUN_SMOKE_UNAVAILABLE", "this build cannot measure a command without running it for real yet")
    const { kind, label, cwd, argv, timeoutMs, env, baseEnv, input, maxOutputBytes, workers, workloadDir, cacheMode, server, onSpawn, onOutput } = request
    const queuedAt = new Date().toISOString()
    let startedAt: string | null = null
    let peakMb: number | undefined
    let given: number | undefined
    let id = ""
    const asked = { timeoutMs, env, baseEnv, input, captureBytes: maxOutputBytes, workers, workloadDir, cacheMode, server, onSpawn, onData: onOutput }
    const options: RunOptions = Object.fromEntries(Object.entries(asked).filter(([, value]) => value !== undefined))
    const result = (end: Pick<RunResult, "state" | "exitCode" | "stdout" | "stderr" | "reason">): RunResult => ({ id, peakMb: peakMb ?? null, queuedAt, startedAt, endedAt: new Date().toISOString(), workers: given, ...end })
    try {
        const ran = await withHeavySlot(kind, label, cwd, { ...options, program: programOf(argv), onPeakMb: (mb) => { peakMb = mb } }, async (held) => {
            id = (held.options.env?.[HEAVY_PARENTS_ENV] ?? "").split(",").at(-1) ?? ""
            given = held.test?.workers
            startedAt = new Date().toISOString()
            request.onStart?.({ startedAt, reservedMb: held.test?.holdMb ?? held.heapMb ?? 0, workers: given })
            const child = { ...held.options, env: { ...held.options.env, [RUN_ID_ENV]: id } }
            const output = withOomNote(await captureCommand(sized(request, held), cwd, child), held)
            return request.containerPeakMb === undefined ? output : { ...output, containerPeakMb: await request.containerPeakMb() }
        })
        const { stdout, stderr, exitCode } = ran
        if (ran.timedOut) return result({ state: "stopped", exitCode: null, stdout, stderr, reason: TIMED_OUT })
        return result(exitCode === 0 ? { state: "passed", exitCode, stdout, stderr } : { state: "failed", exitCode, stdout, stderr, reason: `exit ${String(exitCode)}` })
    } catch (error: unknown) {
        // The capture was not whole (past maxOutputBytes, a signal, a pipe left open): the run failed. What was read goes back with the reason: a heap abort
        // names itself there, and the caller may split its work for it.
        if (!(error instanceof ToolIncomplete)) throw error
        const { stdout, stderr } = error.partial
        return result({ state: "failed", exitCode: null, stdout, stderr, reason: error.why === "overflow" ? `output over ${String(maxOutputBytes)} bytes` : error.why })
    }
}
