import type { CoordinatorKind, EndState, RunRequest } from "../heavy/index.js"

/** What an orchestrator (index.ts) names, and what it gets back. */

/** When a step may start, and its rank. */
interface StepOrder {
    /** Unique among the steps given together. */
    readonly id: string
    /** Starts once these steps ended, whatever they came to: a red lint does not hide what the build finds. */
    readonly after?: readonly string[] | undefined
    /** Starts once these steps passed; when one of them ended in any other state, this step is `skipped`. */
    readonly needs?: readonly string[] | undefined
    /** Its rank among the waiting runs of the same root run, higher first. The steps a judge asks for take the judge's own unless they name one. */
    readonly priority?: number | undefined
}

/** The facts of a heavy command its command line does not say and an orchestrator knows; each means what it means to `run` (`RunRequest`). */
export const STEP_FACTS = ["kind", "label", "env", "baseEnv", "timeoutMs", "maxOutputBytes", "restartable", "priority", "cacheMode", "workers", "workloadDir"] as const satisfies readonly (keyof RunRequest)[]

/** What the called command reads as `context.step`: only the facts the step names, so spreading it over a request of the command's own replaces no other field. */
export type StepFacts = Partial<Pick<RunRequest, (typeof STEP_FACTS)[number]>>

/** A step that is one CLI command, with its arguments as a person would type them. */
export interface CommandStep extends StepOrder, StepFacts {
    /** The words of the command alone: `npm exec`. */
    readonly command: string
    readonly args: readonly string[]
    /** The folder it runs in; default: the orchestrator's. */
    readonly cwd?: string | undefined
    readonly judge?: undefined
}

/** Runs more steps for a judge, and gives their results in the order they were named. */
export type More = (steps: readonly Step[]) => Promise<readonly StepResult[]>

/**
 * A step that decides from what earlier steps came to. It reads and decides, starts no process and writes no source; what must run it hands to `more`, as often as
 * it needs. Its answer is the step's `output`; one that says `ok: false` or names an `exitCode` other than 0 fails the step, as a throw does. So does a failed step it
 * asked for and says nothing of (`StepResult.state`).
 */
export interface JudgeStep extends StepOrder {
    readonly judge: (more: More) => Promise<unknown>
    readonly command?: undefined
}

export type Step = CommandStep | JudgeStep

/** What a step came to. Only `passed` is green. */
export interface StepResult {
    readonly id: string
    /**
     * A judge is never better than the worst of what it asked for. A step of its own that `failed` fails it, unless it answers `ok: true` itself: that is how it says
     * it ran the work another way. One that was only `measured`, `stopped` or `lost` makes it that, whatever it answers.
     */
    readonly state: EndState | "skipped"
    /** The row in `runs` of the command, when it has one; the row holds its wait in the queue. */
    readonly runId?: string | undefined
    /** What the command answered (the `data` of its --json envelope), or the judge. */
    readonly output: unknown
    /** When the step was called, its wait in the queue included; null for one that was skipped. */
    readonly startedAt: string | null
    readonly endedAt: string | null
    /** Why it did not pass, in one clause. */
    readonly reason?: string | undefined
}

/** What a command came to, as the caller of the registry reads it. */
export type Called = Pick<StepResult, "runId" | "output" | "reason"> & { readonly state: EndState }

/**
 * Calls a CLI command through the registry, in this process. It reads the whole command line at once and refuses one that names no command or a wrong argument;
 * what it returns runs it. So a plan with a wrong step is refused before any of its steps starts.
 */
export type CallCommand = (step: CommandStep) => () => Promise<Called>

/** What an orchestrator says of itself. */
export interface Orchestration {
    /** `context.call` of the verb. */
    readonly call: CallCommand
    /** The words that name it to a person: its command. */
    readonly label: string
    readonly cwd: string
    /** What its row in `runs` is called; default `task`. */
    readonly kind?: CoordinatorKind | undefined
    readonly lane?: string | undefined
}
