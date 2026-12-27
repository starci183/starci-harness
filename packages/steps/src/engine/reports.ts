import { isDomainError } from "@starci/common"
import { STEPS_ERROR_CODES, StepsError } from "../errors.ts"
import type { EarlierRunEvent, PlannedEventStep, RunEvent } from "../events.ts"
import type { RunRecord } from "../journal.ts"
import { REFUSED_EXIT } from "../record.ts"
import type { AnyRunPlan, RunPlan, Step, StepContext } from "../steps.ts"
import type { RunParts } from "./runs.ts"
import { refusalOf } from "./runs.ts"
import { newestRun } from "./hold.ts"
import type { RunView, ShowEvent } from "./voice.ts"
import { dated, showerOf } from "./voice.ts"
import { waited } from "./wait.ts"

/** What can be asked of runs without running anything. None of it takes the machine. Each answers the exit code of the program. */
export interface RunReports {
    /** Prints the steps of a plan, whether each is done already and what a cut in it means. */
    plan<Input extends object, Values extends object>(plan: RunPlan<Input, Values>, input: Input, view: RunView): Promise<number>
    /** Prints the earlier runs, the newest first, and how each step ended. */
    list(view: RunView): Promise<number>
    /**
     * Prints the log of a run (null for the last one). With `follow` it goes on until that run ends and answers its exit code, and a value shown once is read from
     * the machine: the log never holds it.
     */
    logs(plans: readonly AnyRunPlan[], run: string | null, follow: boolean, view: RunView): Promise<number>
    /**
     * Does the work of one command around a run: reads its flags, asks its question, starts its plan. A coded error that comes out of it is told in words like any
     * refusal and answers 5; any other error is a fault of the program and travels on.
     */
    command(view: RunView, work: () => Promise<number>): Promise<number>
}

const FOLLOW_LOOK_MS = 500
/** A run that goes on by itself needs a moment to take the machine; after this many looks without a holder it was cut. */
const LOOKS_BEFORE_CUT = 20

const never = new AbortController().signal

/** A question of `plan`: nothing has run, so a step that needs a kept value cannot answer yet. */
const askingContext = (input: object): StepContext<object, object> => {
    const refuse = (): never => {
        throw new StepsError({ code: STEPS_ERROR_CODES.ValueMissing })
    }
    return {
        input,
        values: {},
        signal: never,
        folder: "",
        run: "",
        attempt: 1,
        need: refuse,
        keep: () => Promise.reject(new StepsError({ code: STEPS_ERROR_CODES.ValueMissing })),
        say: () => undefined,
        warn: () => undefined,
        output: () => undefined,
        reveal: () => Promise.resolve(),
    }
}

const stateOf = async (step: Step<object, object>, input: object): Promise<PlannedEventStep["state"]> => {
    try {
        if (step.applies?.(input, {}) === false) return "skipped"
        if (step.proof !== "machine") return "todo"
        return (await step.isDone(askingContext(input))) ? "done" : "todo"
    } catch {
        // the word for it is `unknown`: a plan tells what it can and changes nothing
        return "unknown"
    }
}

const earlier = (record: RunRecord, running: boolean): EarlierRunEvent => ({
    type: "earlier",
    verb: record.verb,
    startedAt: record.startedAt,
    outcome: running ? null : (record.outcome ?? "stopped"),
    over: record.over,
    steps: record.steps.map(({ id, state, tries }) => ({ id, state: state === "running" && !running ? "cut" : state, tries })),
})

/** The reports over the parts of the engine. */
export const runReports = (parts: RunParts): RunReports => {
    const { journal, lock, processes, clock, timer, wording } = parts

    const isRunning = (id: string): boolean => {
        const holder = lock.holder()
        return holder !== null && holder.run === id && processes.alive(holder.self)
    }

    const refusing = async (view: RunView, work: () => Promise<number>): Promise<number> => {
        try {
            return await work()
        } catch (error) {
            const fault = refusalOf(wording, error) ?? (isDomainError(error) ? wording.fault(error, null) : null)
            if (fault === null) throw error
            showerOf(parts, view)(dated(clock, null, { type: "refused", fault }))
            return REFUSED_EXIT
        }
    }

    /** Shows the events; the values shown once are read again from the machine for a reader that follows. */
    const showAll = async (events: readonly RunEvent[], plan: AnyRunPlan | undefined, show: ShowEvent): Promise<void> => {
        for (const event of events) {
            const value = event.type === "reveal" && plan?.revealed !== undefined ? await plan.revealed(event.key) : null
            show(event.type === "reveal" ? { ...event, value } : event)
        }
    }

    const followed = async (id: string, plan: AnyRunPlan | undefined, show: ShowEvent): Promise<number> => {
        let seen = 0
        let quiet = 0
        let exit: number | null = null
        for (;;) {
            // asked before the log is read, so a run that ends in between is read to its last line
            const running = isRunning(id)
            const events = await journal.events(id, seen)
            seen += events.length
            await showAll(events, plan, show)
            for (const event of events) if (event.type === "run") exit = event.state === "ended" ? event.exit : null
            if (running) quiet = 0
            else if (exit !== null) return exit
            else quiet += 1
            if (quiet > LOOKS_BEFORE_CUT) {
                show(dated(clock, id, { type: "line", level: "warn", text: wording.of("steps.cutRun") }))
                return REFUSED_EXIT
            }
            await waited(timer, FOLLOW_LOOK_MS)
        }
    }

    return {
        command: refusing,
        plan: async (plan, input, view) => {
            const steps = await Promise.all(
                [...plan.steps, ...(plan.waysBack ?? []).flatMap((way) => way.steps)].map(async (step, place): Promise<PlannedEventStep> => {
                    const back = place >= plan.steps.length
                    const about = wording.of(`step.${step.id}.about`)
                    // whether the machine is put back is not known before something failed
                    const state = back ? "unknown" : await stateOf(step, input)
                    return { id: step.id, title: wording.of(`step.${step.id}.title`), about, cut: step.onCut, way: back ? "back" : "forward", state }
                }),
            )
            showerOf(parts, view)(dated(clock, null, { type: "plan", verb: plan.verb, steps }))
            return 0
        },
        list: (view) =>
            refusing(view, async () => {
                const show = showerOf(parts, view)
                const records = await Promise.all((await journal.ids()).map((id) => journal.read(id)))
                const known = records.filter((record) => record !== null)
                if (known.length === 0) show(dated(clock, null, { type: "line", level: "say", text: wording.of("steps.noRuns") }))
                for (const record of known) show(dated(clock, record.id, earlier(record, isRunning(record.id))))
                return 0
            }),
        logs: (plans, run, follow, view) =>
            refusing(view, async () => {
                const record = run === null ? await newestRun(journal) : await journal.read(run)
                if (record === null) throw new StepsError(run === null ? { code: STEPS_ERROR_CODES.RunNone } : { code: STEPS_ERROR_CODES.RunUnknown, params: { run } })
                const show = showerOf(parts, view)
                if (follow)
                    return followed(
                        record.id,
                        plans.find((plan) => plan.verb === record.verb),
                        show,
                    )
                await showAll(await journal.events(record.id, 0), undefined, show)
                return 0
            }),
    }
}
