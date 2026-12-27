import type { StepsTexts } from "./messages.ts"
import type { AnyRunPlan, CutRule, RetryLadder } from "./steps.ts"

const STEP_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/u

/** The parts of a step that a list of steps is judged by. */
interface PlannedStep {
    readonly id: string
    readonly onCut: CutRule
    readonly ladder: RetryLadder
}

/** Every step a plan can take: its own first, then those of its ways back. */
export const stepsOf = (plan: AnyRunPlan): readonly PlannedStep[] => [
    ...plan.steps,
    ...(plan.waysBack ?? []).flatMap((way) => way.steps),
]

/** What is wrong with the shape of a plan, one line for each fault; empty for a plan that can run. */
export const planFaults = (plan: AnyRunPlan): readonly string[] => {
    const faults: string[] = []
    if (plan.steps.length === 0) faults.push(`${plan.verb}: has no step`)
    const seen = new Set<string>()
    for (const step of stepsOf(plan)) {
        if (!STEP_ID.test(step.id)) faults.push(`${plan.verb}: the id ${step.id} is not lower-case words with dashes`)
        if (seen.has(step.id)) faults.push(`${plan.verb}: the id ${step.id} stands twice`)
        seen.add(step.id)
        // a second try by itself is a step run again without a person, which is what `person` forbids
        if (step.onCut === "person" && step.ladder.waitsMs.length > 0) faults.push(`${plan.verb}: ${step.id} waits for a person and must have one try`)
    }
    const forward = new Set(plan.steps.map((step) => step.id))
    for (const way of plan.waysBack ?? []) {
        if (!forward.has(way.after)) faults.push(`${plan.verb}: a way back starts after ${way.after}, which is no step of the plan`)
        if (way.steps.length === 0) faults.push(`${plan.verb}: the way back after ${way.after} has no step`)
        if (way.leavableUntil === undefined) continue
        if (!way.steps.some(({ id }) => id === way.leavableUntil)) faults.push(`${plan.verb}: the way back after ${way.after} can be left until ${way.leavableUntil}, which is no step of it`)
        if (way.applies === undefined) faults.push(`${plan.verb}: the way back after ${way.after} can be left but never says that it does not apply`)
    }
    return faults
}

/** The words a plan needs and the bundles do not hold, as `<locale>:<key>`: a spec of the app keeps this empty. */
export const missingPlanWords = (plan: AnyRunPlan, bundles: readonly StepsTexts[]): readonly string[] => {
    const keys = [`verb.${plan.verb}.title`, ...stepsOf(plan).flatMap((step) => [`step.${step.id}.title`, `step.${step.id}.about`])]
    const missing = (locale: "vi" | "en"): string[] =>
        keys.filter((key) => !bundles.some((bundle) => key in bundle[locale])).map((key) => `${locale}:${key}`)
    return [...missing("vi"), ...missing("en")]
}
