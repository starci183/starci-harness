import type { RunOutcome } from "./events.ts"
import type { RunRecord, StepRecord } from "./journal.ts"
import type { AnyRunPlan, Step, WayBack } from "./steps.ts"

/** The record of a step, or null while the run has not come to it. */
export const stepRecordOf = (record: RunRecord, id: string): StepRecord | null => record.steps.find((step) => step.id === id) ?? null

/** The run with this record of a step in place of the one before. */
export const withStep = (record: RunRecord, step: StepRecord): RunRecord => ({
    ...record,
    steps: stepRecordOf(record, step.id) === null ? [...record.steps, step] : record.steps.map((held) => (held.id === step.id ? step : held)),
})

/** True for a step whose work was begun and did not end well: it was cut, or it failed. What the machine holds then is not known from here. */
export const leftOpen = (step: StepRecord | null): boolean => step !== null && step.begun && (step.state === "running" || step.state === "failed")

/** The way back that applies to a run as it stands: of those whose `after` this run has begun the last one, or null when it has begun none. */
export const wayBackOf = (plan: AnyRunPlan, record: RunRecord): WayBack<object, object> | null => {
    const begun = (plan.waysBack ?? []).filter((way) => stepRecordOf(record, way.after)?.begun === true && way.applies?.(record.input, record.values) !== false)
    const placeOf = (way: WayBack<object, object>): number => plan.steps.findIndex((step) => step.id === way.after)
    return begun.reduce<WayBack<object, object> | null>((last, way) => (last === null || placeOf(way) >= placeOf(last) ? way : last), null)
}

/** The way back the run is on, or null while it goes forward. */
const wayUnder = (plan: AnyRunPlan, { way }: RunRecord): WayBack<object, object> | null => (plan.waysBack ?? []).find(({ after }) => after === way?.after) ?? null

/** The steps of a way that come after the last one at which it may be left: once one of them has begun, the machine may be half put back. None for a way that is never left. */
const boundSteps = ({ steps, leavableUntil }: WayBack<object, object>): readonly Step<object, object>[] =>
    leavableUntil === undefined ? [] : steps.slice(steps.findIndex(({ id }) => id === leavableUntil) + 1)

/**
 * The run off its way back, when that way may still be left and answers that it does not apply any more; null when the run stays on it. What the way did is forgotten, so a
 * way back that starts later takes its steps from the first. A step of it that only a person may repeat, once begun, keeps the run on the way: nobody else can say what it left.
 */
export const offWay = (plan: AnyRunPlan, record: RunRecord): RunRecord | null => {
    const way = wayUnder(plan, record)
    if (way?.leavableUntil === undefined || way.applies?.(record.input, record.values) !== false) return null
    const keeping = [...boundSteps(way), ...way.steps.filter(({ onCut }) => onCut === "person")]
    if (keeping.some(({ id }) => stepRecordOf(record, id)?.begun === true)) return null
    const taken = new Set(way.steps.map((step) => step.id))
    return { ...record, way: null, steps: record.steps.filter((step) => !taken.has(step.id)) }
}

/** The steps the run is taking: those of its way back once it is on one. */
export const stepsUnderWay = (plan: AnyRunPlan, record: RunRecord): readonly Step<object, object>[] => {
    if (record.way === null) return plan.steps
    const { after } = record.way
    return (plan.waysBack ?? []).find((way) => way.after === after)?.steps ?? []
}

/** True when nothing but this run may go on: it can still go back, or a person must look first. */
export const mustEndItself = (plan: AnyRunPlan, record: RunRecord): boolean =>
    !record.over &&
    (record.way !== null || wayBackOf(plan, record) !== null || plan.steps.some((step) => step.onCut === "person" && leftOpen(stepRecordOf(record, step.id))))

const planHolds = (plan: AnyRunPlan, record: RunRecord): boolean => !record.over && plan.holds?.(record.input, record.values) === true

/**
 * True when the machine must not be given to another verb before this run has ended: it must end itself, its plan says so, or it began on a machine that was left
 * half changed and has said once that it made such a change too. Whether that one is whole or never happened is not known from here, so only a good end counts.
 */
export const holdsMachine = (plan: AnyRunPlan, record: RunRecord): boolean =>
    mustEndItself(plan, record) || planHolds(plan, record) || (!record.over && record.covered && record.behind !== null)

/** The run with what follows from its state: whether it holds the machine, and whether it has made such a change itself. */
export const settled = (plan: AnyRunPlan, record: RunRecord): RunRecord => {
    const next = { ...record, covered: record.covered || planHolds(plan, record) }
    return { ...next, held: holdsMachine(plan, next) }
}

/**
 * True when these steps can go on with a run that another version of the program may have begun. A step whose id is gone may have changed the machine: that is no
 * matter for one that may be done again, but nobody could put the machine back, or tell that a step only a person may repeat was done.
 */
export const fits = (plan: AnyRunPlan, record: RunRecord): boolean => {
    const { way, held } = record
    const ways = plan.waysBack ?? []
    if (way !== null && !ways.some(({ after }) => after === way.after)) return false
    const known = new Set([...plan.steps, ...ways.flatMap(({ steps }) => steps)].map((step) => step.id))
    if (record.steps.some((step) => step.begun && !known.has(step.id) && (held || step.onCut === "person"))) return false
    return !held || holdsMachine(plan, record)
}

/**
 * The run as if `from` and the steps after it had not ended, so they are taken again. A step only a person can judge counts as failed, not as untouched: it may
 * have done its work. So does a step that has bound the run to its way back. Null when the way the run is on has no such step.
 */
export const redoFrom = (plan: AnyRunPlan, record: RunRecord, from: string): RunRecord | null => {
    const steps = stepsUnderWay(plan, record)
    const first = steps.findIndex((step) => step.id === from)
    if (first < 0) return null
    const again = new Set(steps.slice(first).map(({ id }) => id))
    const way = wayUnder(plan, record)
    const kept = new Set([...steps.filter(({ onCut }) => onCut === "person"), ...(way === null ? [] : boundSteps(way))].map(({ id }) => id))
    return {
        ...record,
        steps: record.steps.flatMap((held): readonly StepRecord[] => {
            if (!again.has(held.id) || leftOpen(held)) return [held]
            return kept.has(held.id) ? [{ ...held, state: "failed" }] : []
        }),
    }
}

/** JSON with the keys of every object in order, so two inputs that say the same are the same text. */
export const canonicalJson = (value: unknown): string =>
    JSON.stringify(value, (_key, held: unknown) =>
        typeof held === "object" && held !== null && !Array.isArray(held) ? Object.fromEntries(Object.entries(held).sort(([left], [right]) => (left < right ? -1 : 1))) : held,
    )

/** True when nothing can go on with a run that ended like this. */
export const isOver = (outcome: RunOutcome): boolean => outcome === "ok" || outcome === "rolled-back"

const EXIT_CODES: Readonly<Record<RunOutcome, number>> = {
    ok: 0,
    failed: 1,
    "rolled-back": 2,
    "needs-person": 3,
    "rollback-failed": 4,
    // what a shell answers for a program stopped by Ctrl+C
    stopped: 130,
}

/** The exit code of a program that refused before it touched a step. */
export const REFUSED_EXIT = 5

/** The exit code of the program for a run that ended like this. */
export const exitCodeOf = (outcome: RunOutcome): number => EXIT_CODES[outcome]
