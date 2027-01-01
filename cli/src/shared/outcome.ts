import { EXIT_TIMEOUT } from "./exec.js"
import { UsageError } from "./errors.js"
import { TIMED_OUT } from "./process/index.js"
import type { Kind, RunRequest, RunResult } from "./process/index.js"
import type { VerbContext, VerbResult } from "./verb.js"

/** What `starci npm` and `starci docker` report of one command. */
export interface CommandOutcome {
    readonly command: string
    readonly kind: Kind
    /** The id of its run; null when nothing ran. */
    readonly run: string | null
    readonly state: RunResult["state"]
    readonly exitCode: number | null
    readonly reason: string | null
    /** When its child started, its wait for a turn not counted, and when it ended; null when nothing ran. */
    readonly startedAt: string | null
    readonly endedAt: string | null
    /** The workers a test run was given. */
    readonly workers: number | null
    readonly stdout: string
    readonly stderr: string
}

/** How a command ended, with the id of its run; null, as its times are, when nothing ran. */
export type Outcome = Omit<RunResult, "id" | "queuedAt" | "endedAt"> & { readonly id: string | null; readonly endedAt: string | null }

/** The exit code the verb ends with: the child's own, for a killed child has none. */
export const exitCodeOf = (result: Pick<RunResult, "state" | "exitCode" | "reason">): number => {
    if (result.exitCode !== null && result.exitCode !== 0) return result.exitCode
    if (result.exitCode === 0) return result.state === "passed" ? 0 : 1
    return result.reason === TIMED_OUT ? EXIT_TIMEOUT : 1
}

/** `--timeout <seconds>` in milliseconds, counted from the start of the command and never from its wait for a turn. */
export const timeoutMsOf = (flag: string | undefined): number | undefined => {
    if (flag === undefined) return undefined
    const seconds = Number(flag)
    if (!Number.isSafeInteger(seconds) || seconds < 1) throw new UsageError(`--timeout takes whole seconds, not "${flag}"`)
    return seconds * 1000
}

/** What a command hands on to its child from whoever called it. */
export type HandedOn = Pick<RunRequest, "env" | "baseEnv" | "timeoutMs" | "maxOutputBytes" | "onOutput">

/**
 * The facts an orchestrator gave this step (`context.step`), under the command's own --timeout, and the child's output as it arrives, on the same stream; none of
 * it is shown under --json, whose stdout holds the one envelope.
 */
export const handedOn = ({ json, step }: Pick<VerbContext, "json" | "step">, timeout: string | undefined): HandedOn => {
    const { env, baseEnv, maxOutputBytes, timeoutMs }: HandedOn = step ?? {}
    return { env, baseEnv, maxOutputBytes, timeoutMs: timeoutMsOf(timeout) ?? timeoutMs, ...(json ? {} : { onOutput: (chunk, stream) => { process[stream].write(chunk) } }) }
}

/** The verb's answer for a finished command. Its summary goes to stderr, so stdout is the child's alone; the envelope carries it all under --json. */
export const outcomeOf = (context: Pick<VerbContext, "json">, command: string, kind: Kind, result: Outcome): VerbResult<CommandOutcome> => {
    const { id, state, exitCode, reason, startedAt, endedAt, workers, stdout, stderr } = result
    const exit = exitCodeOf(result)
    if (!context.json) {
        const facts = [`${command} ${state}`, ...(exitCode === null ? [] : [`exit ${String(exitCode)}`])].join(", ")
        const why = reason === undefined ? "" : ` (${reason})`
        process.stderr.write(`starci: ${facts}${why}\n`)
    }
    return { data: { command, kind, run: id, state, exitCode, reason: reason ?? null, startedAt, endedAt, workers: workers ?? null, stdout, stderr }, message: "", exitCode: exit, run: { id, state, reason } }
}
