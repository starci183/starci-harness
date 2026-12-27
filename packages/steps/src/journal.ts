import type { RunOutcome } from "./events.ts"
import type { CutRule } from "./steps.ts"

/** What the journal knows of one step of a run. */
export interface StepRecord {
    /** The id of the step. */
    readonly id: string
    /** What a cut in it means, kept for a later version of the program that no longer has the step. */
    readonly onCut: CutRule
    /** `running` without an end is a cut: the program was gone before it could write another word. */
    readonly state: "running" | "done" | "failed" | "skipped"
    /** True once its work was begun in this run; a step whose question alone failed has changed nothing. */
    readonly begun: boolean
    /** How many tries it took so far. */
    readonly tries: number
    /** When its last try began (ISO). */
    readonly startedAt: string
    /** When it ended (ISO); null while it runs, and for good when it was cut. */
    readonly endedAt: string | null
    /** The code of its last failure; null when it did not fail. */
    readonly fault: string | null
}

/** Which way back a run has taken. */
export interface WayTaken {
    /** The step the way back starts after. */
    readonly after: string
    /** The step whose failure started it. */
    readonly failed: string
}

/** One run as it stands on disk. The package keeps the secrets it was told of out of it; what else the input, a kept value or the text of an error says stands here as it is. */
export interface RunRecord {
    /** The version of this form. */
    readonly v: 1
    /** The id: the time it began and a few letters, never below the id of a run before it, so a list of names is a list by age even after the clock was set back. */
    readonly id: string
    /** The verb. */
    readonly verb: string
    /** The version of the program that last went on with it: its steps are the ones written here. */
    readonly version: string
    /** The flags of the verb. */
    readonly input: object
    /** What the steps kept. */
    readonly values: object
    /** When it began (ISO). */
    readonly startedAt: string
    /** When it last ended (ISO); null while it runs, and when it was cut. */
    readonly endedAt: string | null
    /** How it last ended; null while it runs, and when it was cut. */
    readonly outcome: RunOutcome | null
    /** True when nothing can go on with it: it ended well, it went back whole, or a newer run took its place. */
    readonly over: boolean
    /** True while no other verb may take the machine: the run can still go back, a person must look first, or its plan says so. */
    readonly held: boolean
    /** The run that left the machine half changed before this one began, and whose change stands as long as this run has not brought its own to its end; null when there is none. */
    readonly behind: string | null
    /** True from the moment this run has itself made a change its plan holds the machine for. */
    readonly covered: boolean
    /** The way back it is on; null while it goes forward. */
    readonly way: WayTaken | null
    /** Its steps, in the order they were first taken. */
    readonly steps: readonly StepRecord[]
}

/** Who holds the machine. */
export interface LockHolder {
    /** The program itself. */
    readonly self: MachineProcess
    /** The run it is at; null before it has one. */
    readonly run: string | null
    /** The programs it has started and that have not ended. */
    readonly children: readonly MachineProcess[]
}

/** One program as the machine names it: a process id alone can belong to another program later. */
export interface MachineProcess {
    /** Its process id. */
    readonly pid: number
    /** What tells it from a later program with the same pid; null where the system does not say. */
    readonly mark: string | null
}
