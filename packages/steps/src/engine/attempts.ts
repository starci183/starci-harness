import { STEPS_ERROR_CODES, StepsError, asTransient, isTransient } from "../errors.ts"
import type { StepEvent } from "../events.ts"
import type { StepRecord } from "../journal.ts"
import { triesOf, waitAfter } from "../ladder.ts"
import type { StepClock, StepTimer } from "../ports.ts"
import { leftOpen, stepRecordOf } from "../record.ts"
import type { Step, StepContext } from "../steps.ts"
import type { OpenRun } from "./open-run.ts"
import type { RunVoice } from "./voice.ts"
import { waited } from "./wait.ts"
import type { Wording } from "./words.ts"

/** How a step ended for this run. */
export type StepEnd = "done" | "stopped" | "needs-person" | "failed"

/** How one try ended; `again` waits this long and tries once more. */
type AttemptEnd = StepEnd | { readonly again: number }

/** One step with all a try needs. */
export interface Taking {
    readonly step: Step<object, object>
    readonly run: OpenRun
    readonly voice: RunVoice
    readonly words: Wording
    readonly clock: StepClock
    readonly timer: StepTimer
}

const eventOf = (step: Step<object, object>, attempt: number, state: StepEvent["state"]): StepEvent => ({
    type: "step",
    step: step.id,
    state,
    try: attempt,
    of: triesOf(step.ladder),
    cut: step.onCut,
    fault: null,
    nextAt: null,
})

const nowOf = (clock: StepClock): string => clock.now().toISOString()

/** What the journal says of the step, or a record of one whose work was never begun. */
const soFar = ({ run, step, clock }: Taking): StepRecord =>
    stepRecordOf(run.record(), step.id) ?? { id: step.id, onCut: step.onCut, state: "running", begun: false, tries: 0, startedAt: nowOf(clock), endedAt: null, fault: null }

const verified = async (step: Step<object, object>, context: StepContext<object, object>): Promise<void> => {
    if (step.verify !== undefined) {
        await step.verify(context)
        return
    }
    if (step.proof === "machine" && !(await step.isDone(context))) throw asTransient(new StepsError({ code: STEPS_ERROR_CODES.StepNotTaken, params: { step: step.id } }))
}

const failed = async (taking: Taking, attempt: number, error: unknown): Promise<AttemptEnd> => {
    const { step, run, voice, words, clock } = taking
    const fault = words.fault(error, "resume")
    // a journal that cannot be written is no failure of the step: nothing may follow that nobody could read back
    if (fault.code === STEPS_ERROR_CODES.JournalUnwritable) throw error
    const wait = isTransient(error) ? waitAfter(step.ladder, attempt) : null
    if (wait !== null) {
        voice.tell({ ...eventOf(step, attempt, "retrying"), fault, nextAt: new Date(clock.now().getTime() + wait).toISOString() })
        return { again: wait }
    }
    if (fault.code === STEPS_ERROR_CODES.Unexpected && error instanceof Error) voice.tell({ type: "line", level: "output", text: words.raw(error.stack ?? error.message) })
    const needsPerson = fault.code === STEPS_ERROR_CODES.NeedsPerson
    // a refusal to touch the step has changed nothing, so what the journal said of it stays true
    if (!needsPerson) await run.setStep({ ...soFar(taking), state: "failed", tries: attempt, endedAt: nowOf(clock), fault: fault.code })
    voice.tell({ ...eventOf(step, attempt, "failed"), fault })
    return needsPerson ? "needs-person" : "failed"
}

const attemptOnce = async (taking: Taking, attempt: number, mayBeHalfDone: boolean): Promise<AttemptEnd> => {
    const { step, run, voice, clock } = taking
    const context = run.context(attempt)
    const finish = async (said: "done" | "already"): Promise<AttemptEnd> => {
        await run.setStep({ ...soFar(taking), state: "done", tries: attempt, endedAt: nowOf(clock), fault: null })
        voice.tell(eventOf(step, attempt, said))
        return "done"
    }
    voice.tell(eventOf(step, attempt, "running"))
    try {
        if (step.proof === "machine" && (await step.isDone(context))) return await finish(attempt === 1 ? "already" : "done")
        if (mayBeHalfDone && step.onCut === "person" && !run.takeChecked()) throw new StepsError({ code: STEPS_ERROR_CODES.NeedsPerson, params: { step: step.id } })
        run.signal.throwIfAborted()
        await run.setStep({ id: step.id, onCut: step.onCut, state: "running", begun: true, tries: attempt, startedAt: nowOf(clock), endedAt: null, fault: null })
        await step.run(context)
        await verified(step, context)
        return await finish("done")
    } catch (error) {
        // the journal keeps `running`: a stop in the middle is a cut, and the run that goes on asks what it left behind
        if (run.signal.aborted) return "stopped"
        return failed(taking, attempt, error)
    }
}

/** Takes one step to its end: asks whether it is done, runs it, checks it, and tries again as its ladder allows. The journal knows each change before the work after it. */
export const takeStep = async (taking: Taking): Promise<StepEnd> => {
    const { step, run, voice, clock, timer } = taking
    const before = stepRecordOf(run.record(), step.id)
    if (step.applies?.(run.record().input, run.record().values) === false) {
        await run.setStep({ id: step.id, onCut: step.onCut, state: "skipped", begun: false, tries: 0, startedAt: nowOf(clock), endedAt: nowOf(clock), fault: null })
        voice.tell(eventOf(step, 1, "skipped"))
        return "done"
    }
    if (step.proof === "journal" && before?.state === "done") {
        voice.tell(eventOf(step, 1, "already"))
        return "done"
    }
    for (let attempt = 1; ; attempt += 1) {
        const end = await attemptOnce(taking, attempt, attempt === 1 && leftOpen(before))
        if (typeof end === "string") return end
        if (!(await waited(timer, end.again, run.signal))) return "stopped"
    }
}
