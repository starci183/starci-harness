import type { CutRule } from "./steps.ts"

/** One sentence in both languages, its values filled in. */
export interface EventText {
    /** Vietnamese. */
    readonly vi: string
    /** English. */
    readonly en: string
}

/** One step as the first event of a run lists it. */
export interface EventStep {
    /** The id of the step. */
    readonly id: string
    /** Its title. */
    readonly title: EventText
    /** What a cut in the middle of it means. */
    readonly cut: CutRule
    /** `forward` for a step of the plan, `back` for one that puts the machine back. */
    readonly way: "forward" | "back"
}

/** Why a step failed, in words a person can act on. */
export interface EventFault {
    /** The stable code of the failure. */
    readonly code: string
    /** What is wrong. */
    readonly wrong: EventText
    /** What to do; null when nothing is known beyond trying again. */
    readonly todo: EventText | null
    /** The exact command to type next; null when there is none. */
    readonly command: string | null
}

/** A run has begun, or goes on after a cut or a stop. */
export interface RunStartedEvent {
    readonly type: "run"
    /** `resumed` when the journal of an earlier try is taken up. */
    readonly state: "started" | "resumed"
    /** The verb. */
    readonly verb: string
    /** Every step this run can take, the ways back at the end. */
    readonly steps: readonly EventStep[]
}

/** One step changed its state. */
export interface StepEvent {
    readonly type: "step"
    /** The id of the step. */
    readonly step: string
    /** `already`: the machine or the journal says it is done. `skipped`: this run does not need it. `retrying`: it failed and is tried again by itself. */
    readonly state: "running" | "retrying" | "done" | "already" | "skipped" | "failed"
    /** Which try this is, from 1. */
    readonly try: number
    /** How many tries there are at most. */
    readonly of: number
    /** What a cut in the middle of it means. */
    readonly cut: CutRule
    /** Why it failed; null unless the state is `retrying` or `failed`. */
    readonly fault: EventFault | null
    /** When the next try begins (ISO); null unless the state is `retrying`. */
    readonly nextAt: string | null
}

/** One line for the log. */
export interface LineEvent {
    readonly type: "line"
    /** `say` and `warn` are for the person, `output` is what a program printed. */
    readonly level: "say" | "warn" | "output"
    /** The line; the same text twice when a program wrote it. */
    readonly text: EventText
}

/** A value that is shown once. */
export interface RevealEvent {
    readonly type: "reveal"
    /** Which value. */
    readonly key: string
    /** The value; null in the file of the run, which never holds it. */
    readonly value: string | null
}

/** The steps that put the machine back begin. */
export interface WayBackEvent {
    readonly type: "back"
    /** The step whose failure started them. */
    readonly failed: string
}

/** How a run ended. */
export type RunOutcome =
    /** Every step is done. */
    | "ok"
    /** A step failed for good and the run stands there; `resume` goes on from it. */
    | "failed"
    /** A person or the system stopped it; `resume` goes on. */
    | "stopped"
    /** A step was cut or failed in a way only a person can judge; `resume --checked` goes on. */
    | "needs-person"
    /** A step failed and the ways back put the machine as it was. The run is over. */
    | "rolled-back"
    /** A step of the way back failed; `resume` goes on with the way back. */
    | "rollback-failed"

/** A run has ended. */
export interface RunEndedEvent {
    readonly type: "run"
    readonly state: "ended"
    /** The verb. */
    readonly verb: string
    /** How it ended. */
    readonly outcome: RunOutcome
    /** The exit code of the program. */
    readonly exit: number
    /** The step it stands at; null when it is over. */
    readonly step: string | null
    /** The values the plan's steps kept, for a reader that wants a version or the path of a dump. */
    readonly values: Readonly<Record<string, unknown>>
}

/** One step as `plan` shows it. */
export interface PlannedEventStep extends EventStep {
    /** One sentence on what it changes. */
    readonly about: EventText
    /** `unknown`: it cannot be told before the steps ahead of it have run, or the machine did not answer. */
    readonly state: "done" | "todo" | "skipped" | "unknown"
}

/** The steps of a verb, asked before anything runs. */
export interface PlanEvent {
    readonly type: "plan"
    /** The verb. */
    readonly verb: string
    /** Every step the verb can take, the ways back at the end. */
    readonly steps: readonly PlannedEventStep[]
}

/** One step of an earlier run. */
export interface EarlierStep {
    /** The id of the step. */
    readonly id: string
    /** How it ended; `cut` when the program was gone in the middle of it. */
    readonly state: "running" | "done" | "failed" | "skipped" | "cut"
    /** How many tries it took. */
    readonly tries: number
}

/** One earlier run. */
export interface EarlierRunEvent {
    readonly type: "earlier"
    /** The verb. */
    readonly verb: string
    /** When it began (ISO). */
    readonly startedAt: string
    /** How it ended; null while it runs. A run that was cut reads `stopped`. */
    readonly outcome: RunOutcome | null
    /** True when `resume` has nothing to go on with. */
    readonly over: boolean
    /** How each step ended. */
    readonly steps: readonly EarlierStep[]
}

/** The program refused before it touched a step: another run holds the machine, there is no such run. */
export interface RefusedEvent {
    readonly type: "refused"
    /** Why, and what to do. */
    readonly fault: EventFault
}

/** What can happen in a run. */
export type RunEventBody = RunStartedEvent | StepEvent | LineEvent | RevealEvent | WayBackEvent | RunEndedEvent | PlanEvent | EarlierRunEvent | RefusedEvent

/** One line of the event stream: `--events` prints one JSON object per line, and the file of the run holds the same. A reader leaves out a type it does not know. */
export type RunEvent = RunEventBody & {
    /** The version of this form. */
    readonly v: 1
    /** When it happened (ISO). */
    readonly at: string
    /** The id of the run; null for what belongs to none (`plan`, a refusal). */
    readonly run: string | null
}
