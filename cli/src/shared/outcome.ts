import { EXIT_TIMEOUT } from "./exec.js"
import { UsageError } from "./errors.js"
import { TIMED_OUT } from "./heavy/index.js"
import type { Kind, RunRequest, RunResult } from "./heavy/index.js"
import type { VerbContext, VerbResult } from "./verb.js"

/** The exit code of a `--smoke`: it measured the command and judged nothing, so no caller may read it as a pass. */
export const EXIT_MEASURED = 4

/** What `starci npm` and `starci docker` report of one command. */
export interface CommandOutcome {
    readonly command: string
    readonly kind: Kind
    /** The id of its run; null for a command that took no place in the queue. */
    readonly run: string | null
    readonly state: RunResult["state"]
    readonly exitCode: number | null
    readonly peakMb: number | null
    readonly reason: string | null
    /** When its child started, its wait in the queue not counted, and when it ended; null when nothing ran. */
    readonly startedAt: string | null
    readonly endedAt: string | null
    /** The workers a test run was given. */
    readonly workers: number | null
    readonly stdout: string
    readonly stderr: string
}

/** How a command ended, with the id of its run, or null for one that ran outside the pool; its times are null when nothing ran. */
export type Outcome = Omit<RunResult, "id" | "queuedAt" | "endedAt"> & { readonly id: string | null; readonly endedAt: string | null }

/** The exit code the verb ends with: the child's own; a killed child has none, and a smoke that ended without a failure is EXIT_MEASURED. */
export const exitCodeOf = (result: Pick<RunResult, "state" | "exitCode" | "reason">, smoke = false): number => {
    if (result.exitCode !== null && result.exitCode !== 0) return result.exitCode
    if (smoke) return EXIT_MEASURED
    if (result.exitCode === 0) return result.state === "passed" ? 0 : 1
    return result.reason === TIMED_OUT ? EXIT_TIMEOUT : 1
}

/** `--timeout <seconds>` in milliseconds, counted from the start of the command and never from the queue. */
export const timeoutMsOf = (flag: string | undefined): number | undefined => {
    if (flag === undefined) return undefined
    const seconds = Number(flag)
    if (!Number.isSafeInteger(seconds) || seconds < 1) throw new UsageError(`--timeout takes whole seconds, not "${flag}"`)
    return seconds * 1000
}

/** What a command hands on to its child from whoever called it. */
export type HandedOn = Pick<RunRequest, "env" | "baseEnv" | "timeoutMs" | "maxOutputBytes" | "priority" | "onOutput">

/**
 * The facts an orchestrator gave this step (`context.step`), under the command's own --timeout, and the child's output as it arrives, on the same stream; none of
 * it is shown under --json, whose stdout holds the one envelope.
 */
export const handedOn = ({ json, step }: Pick<VerbContext, "json" | "step">, timeout: string | undefined): HandedOn => {
    const { env, baseEnv, maxOutputBytes, priority, timeoutMs }: HandedOn = step ?? {}
    return { env, baseEnv, maxOutputBytes, priority, timeoutMs: timeoutMsOf(timeout) ?? timeoutMs, ...(json ? {} : { onOutput: (chunk, stream) => { process[stream].write(chunk) } }) }
}

/** The verb's answer for a finished command. Its summary goes to stderr, so stdout is the child's alone; the envelope carries it all under --json. */
export const outcomeOf = (context: Pick<VerbContext, "json">, command: string, kind: Kind, result: Outcome, smoke = false): VerbResult<CommandOutcome> => {
    const { id, state, exitCode, peakMb, reason, startedAt, endedAt, workers, stdout, stderr } = result
    const exit = exitCodeOf(result, smoke)
    if (!context.json) {
        const facts = [`${command} ${state}`, ...(exitCode === null ? [] : [`exit ${String(exitCode)}`]), ...(peakMb === null ? [] : [`peak ${String(peakMb)} MiB`])].join(", ")
        const why = reason === undefined ? "" : ` (${reason})`
        process.stderr.write(`starci: ${facts}${why}\n`)
    }
    return { data: { command, kind, run: id, state, exitCode, peakMb, reason: reason ?? null, startedAt, endedAt, workers: workers ?? null, stdout, stderr }, message: "", exitCode: exit, run: { id, state, reason } }
}
