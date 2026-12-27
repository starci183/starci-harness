/**
 * What a cut in the middle of a step means for the run that goes on after it (a kill, a reboot, a lost session): the same three words as `@starci/jobs`.
 * `repeatable`: run it again, twice does no harm. `confirm`: ask the machine first, and run it again only when the machine says it is not done.
 * `person`: nobody can tell from here, so the run waits until a person has looked at the machine and says so.
 */
export type CutRule = "repeatable" | "confirm" | "person"

/** How often a step is tried again by itself: one wait before each further try, so three waits are four tries at most. */
export interface RetryLadder {
    /** The waits in milliseconds, in order; empty for a step that is tried once. */
    readonly waitsMs: readonly number[]
}

/** Values that fill the `{{name}}` places of a line of the log. */
export type LineParams = Readonly<Record<string, string | number>>;

/** What a step gets each time it is asked, run or checked. Its calls may be taken out of it one by one. */
export interface StepContext<Input extends object, Values extends object> {
    /** What the person asked for: the flags of the verb, read back from the journal when the run goes on. It holds no secret; a secret is asked again. */
    readonly input: Readonly<Input>
    /** What the steps before this one kept, read back from the journal when the run goes on. */
    readonly values: Readonly<Partial<Values>>
    /** Fires when the run is stopped (Ctrl+C, SIGTERM). Hand it to every program and every wait of the step. */
    readonly signal: AbortSignal
    /** A folder only root opens, of this run alone. It is emptied at every end and before a run goes on, so what lies in it never counts as done. */
    readonly folder: string
    /**
     * The id of this run, as `resume --run` takes it: for a mark on the machine that must say later which run it belongs to. The newest run of the journal is not
     * always this one. Empty while a plan is only shown, for there is no run then.
     */
    readonly run: string
    /** Which try this is, from 1. */
    readonly attempt: number
    /** A kept value that this step cannot do without; refuses with `STEPS_VALUE_MISSING` when no step has. */
    readonly need: <Key extends keyof Values>(key: Key) => Values[Key]
    /** Writes values into the journal before it answers, so a cut right after it finds them. Only what JSON holds; a value that holds a known secret is refused. */
    readonly keep: (values: Partial<Values>) => Promise<void>
    /** Writes one line for the person, by its key in the texts. */
    readonly say: (key: string, params?: LineParams) => void
    /** The same for something the person must look at that does not end the run. */
    readonly warn: (key: string, params?: LineParams) => void
    /** Writes one line that a program printed; known secrets in it are masked. */
    readonly output: (line: string) => void
    /** Shows a value that is seen once and written down nowhere, such as a first password. The plan's `revealed` reads it from the machine. */
    readonly reveal: (key: string) => Promise<void>
}

/** What every step has, whatever proves it done. */
interface StepBody<Input extends object, Values extends object> {
    /**
     * Lower-case words with dashes, unique in its plan, and never another meaning later: the journal, a reader of the events and `resume --from` name the step by it.
     * Its words stand in the texts of the app: `step.<id>.title` and `step.<id>.about` (one sentence on what it changes).
     */
    readonly id: string
    /** When the step is tried again by itself. Only a failure marked with `asTransient` is; every other one ends the run at this step. */
    readonly ladder: RetryLadder
    /** Leaves the step out of this run when it answers false. Decided from the input and the kept values alone; the machine is not asked here. */
    applies?(input: Readonly<Input>, values: Readonly<Partial<Values>>): boolean
    /** Does the work. A failure is thrown as a coded error: `errors.<CODE>` says what is wrong, `todo.<CODE>` what to do, `command.<CODE>` the exact command. */
    run(context: StepContext<Input, Values>): Promise<void>
    /** Looks whether the work took, and throws when it did not. Without it, a step the machine proves is asked `isDone` again. */
    verify?(context: StepContext<Input, Values>): Promise<void>
}

/** A step whose result stands on the machine. It is asked before every try and on every run that goes on, whatever the journal says. */
export interface MachineStep<Input extends object, Values extends object> extends StepBody<Input, Values> {
    /** The machine is the proof. */
    readonly proof: "machine"
    /** What a cut in the middle means. */
    readonly onCut: CutRule
    /** Reads the machine and changes nothing. A question that cannot be answered throws; it never answers false for it. */
    isDone(context: StepContext<Input, Values>): Promise<boolean>
}

/** A step that leaves nothing on the machine to read, so only the journal knows it ended (a dump taken, a database put back). */
export interface JournalStep<Input extends object, Values extends object> extends StepBody<Input, Values> {
    /** The journal of this run is the proof. */
    readonly proof: "journal"
    /** What a cut in the middle means; `confirm` needs a machine that can be asked. */
    readonly onCut: "repeatable" | "person"
}

/** A step that is never done: a check, a read or a print that every run does again, one that goes on included. It changes nothing on the machine. */
export interface EveryRunStep<Input extends object, Values extends object> extends StepBody<Input, Values> {
    /** Nothing proves it; it runs each time. */
    readonly proof: "none"
    /** It changes nothing, so it can always be run again. */
    readonly onCut: "repeatable"
}

/** One step of a plan. */
export type Step<Input extends object, Values extends object> = MachineStep<Input, Values> | JournalStep<Input, Values> | EveryRunStep<Input, Values>

/**
 * The steps that put the machine back when a run cannot go on. From the moment `after` has started, a step that fails for good starts them; of several ways the
 * last one whose `after` has started is taken. A stop by a person or a cut does not start them: the run then goes on where it stood.
 */
export interface WayBack<Input extends object, Values extends object> {
    /** The step of the plan from whose start this way applies. */
    readonly after: string
    /**
     * Leaves this way out when it answers false, for a run that has nothing to go back to (a first install). A run that fails then stands where it is. Once a run is on
     * the way it stays there, whatever this answers, unless `leavableUntil` says otherwise.
     */
    applies?(input: Readonly<Input>, values: Readonly<Partial<Values>>): boolean
    /**
     * The last step of the way that may still find out that the way must not be taken: it keeps what makes `applies` answer false. Until a step after it has begun the run then
     * leaves the way, stands at the step of the plan that had failed, and frees the machine unless something else holds it. Every step up to this one promises that the machine
     * is as the plan left it once `applies` answers false: what such a step stopped it starts again before it ends, and after a cut it runs once more to do so. What the plan did
     * is not done again. Without this field a run never leaves its way.
     */
    readonly leavableUntil?: string
    /** The steps, in order. Their ids are unique in the plan as well. */
    readonly steps: readonly Step<Input, Values>[]
}

/** One verb as a list of steps. The list is the same for every input; `applies` leaves steps out. */
export interface RunPlan<Input extends object, Values extends object> {
    /** The verb as it is typed; its title stands in the texts as `verb.<verb>.title`. */
    readonly verb: string
    /** The steps, in order. */
    readonly steps: readonly Step<Input, Values>[]
    /** The ways back; absent, a step that fails ends the run there and `resume` goes on from it. */
    readonly waysBack?: readonly WayBack<Input, Values>[]
    /**
     * True while what the steps did so far leaves the machine half changed (new data in, old work not closed yet), though the run has no way back: until that is
     * brought to its end no other verb gets the machine. This verb for another input does, so its steps must do the whole work again. The hold is the machine's: a
     * second run that fails before it answers true itself, or is put back, leaves the first one's change standing. It falls when a run that has answered true
     * itself ends well, and by `runs.release`; without an earlier run behind it, also when it answers false again. A way back that applies and a step that waits for a person hold the machine without this,
     * and against every other run.
     */
    holds?(input: Readonly<Input>, values: Readonly<Partial<Values>>): boolean
    /** Called at every end of a run and first when one goes on: tool pods and the like that must not outlive it. Twice does no harm; the run's folder is not its business. */
    cleanup?(context: StepContext<Input, Values>): Promise<void>
    /** Reads a value shown by `reveal` from the machine; null when it is not there any more. */
    revealed?(key: string): Promise<string | null>
}

/** A plan whose input and values are its own business: what a list of all verbs holds. */
export type AnyRunPlan = RunPlan<object, object>
