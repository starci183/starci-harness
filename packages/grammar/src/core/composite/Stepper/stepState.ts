import type { StepperStep, StepperStepState } from "./index.js"

// The state a step has by its place: plain values, which a server component can read too.

/** Position-derived state: before the current step is complete, after it is upcoming. */
export const stepStateFor = (steps: ReadonlyArray<StepperStep>, currentStepId: string, index: number): StepperStepState => {
    const step = steps[index]
    if (step?.state !== undefined) return step.state
    const currentIndex = steps.findIndex((candidate) => candidate.id === currentStepId)
    if (index === currentIndex) return "current"
    return currentIndex >= 0 && index < currentIndex ? "complete" : "upcoming"
}
