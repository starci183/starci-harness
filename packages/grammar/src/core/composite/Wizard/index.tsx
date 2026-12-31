"use client"

import { useState, type ReactNode } from "react"
import { Button } from "../../leaf/Button/index.js"
import { Heading } from "../../leaf/Heading/index.js"
import { Text } from "../../leaf/Text/index.js"
import { Stepper, type StepperStepState } from "../Stepper/index.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One step of a multi-step `Wizard` flow. */
export type WizardStep = {
    readonly id: string
    /** Short step name shown in the progress indicator. */
    readonly label: string
    /** Heading shown above the step content; defaults to `label` when omitted. */
    readonly title?: string
    /** Supporting guidance shown beneath the step heading. */
    readonly description?: string
    /** The step's fields, choices, or review summary. */
    readonly content: ReactNode
    /** Disables advancing past this step when required input is incomplete or invalid. */
    readonly isNextDisabled?: boolean
    /** Explains why advancing is disabled (forwarded to the Next/Finish `Button`). */
    readonly nextDisabledReason?: string
    /** Optional explicit state override for the step in the `Stepper` (for example `"error"` or `"paused"`). */
    readonly state?: StepperStepState
    /** Disables selecting this step directly when `allowStepSelect` is enabled. */
    readonly isDisabled?: boolean
}

/** App-owned localized copy for the `Wizard` chrome and controls. */
export type WizardLabels = {
    /** Accessible name of the `Stepper` progress landmark. */
    readonly progress: string
    /** Label of the Back button on steps after the first. */
    readonly back: string
    /** Label of the primary button on non-final steps. */
    readonly next: string
    /** Label of the primary button on the final step. */
    readonly finish: string
    /** Label of the restart button shown beneath `result` when `onRestart` is provided. */
    readonly restart?: string
    /** Optional step counter template using `{current}` and `{total}` placeholders. */
    readonly stepOf?: string
}

export type WizardProps = NoChildren & {
    /** Accessible name of the wizard region (`role="region"` and `aria-label`). */
    readonly label: string
    /** Ordered steps of the flow (one or more). */
    readonly steps: ReadonlyArray<WizardStep>
    /** Localized labels for progress and navigation controls. */
    readonly labels: WizardLabels
    /** Controlled active step id; omit for uncontrolled local step state starting at `steps[0]`. */
    readonly activeStepId?: string
    /** Called whenever the active step changes via Back, Next, or direct step selection. */
    readonly onStepChange?: (stepId: string) => void
    /** Called when the user commits the final step. */
    readonly onComplete?: () => void
    /** Controlled completion flag; when `true` and `result` is provided, renders the result panel. */
    readonly isComplete?: boolean
    /** Outcome panel rendered when the flow is complete. */
    readonly result?: ReactNode
    /** Optional handler to return to the first step from the result panel. */
    readonly onRestart?: () => void
    /** Whether the user may jump directly between steps in the progress indicator (defaults to sequential bar). */
    readonly allowStepSelect?: boolean
    /** True while the final submission is in flight (marks Finish pending and disables Back). */
    readonly isSubmitting?: boolean
    /** True while the wizard data is loading. */
    readonly isLoading?: boolean
}

const formatStepOf = (template: string, current: number, total: number): string =>
    template.replace("{current}", String(current)).replace("{total}", String(total))

/**
 * COMPOSITE - `Wizard`: owns a multi-step flow's progress indicator, active step panel, Back/Next/Finish navigation,
 * validation gate, and optional completed result panel. Composes `Stepper`, `Heading`, `Text` and `Button` with no
 * look props: sequential flows draw a segmented bar, while flows with `allowStepSelect` draw selectable step markers.
 */
const WizardInner = ({
    label,
    steps,
    labels,
    activeStepId,
    onStepChange,
    onComplete,
    isComplete,
    result,
    onRestart,
    allowStepSelect = false,
    isSubmitting = false,
    isLoading = false,
}: WizardProps) => {
    const [uncontrolledId, setUncontrolledId] = useState<string>(() => steps[0]?.id ?? "")
    const [uncontrolledComplete, setUncontrolledComplete] = useState<boolean>(false)

    const resolvedId = activeStepId ?? uncontrolledId
    const foundIndex = steps.findIndex((step) => step.id === resolvedId)
    const activeIndex = foundIndex >= 0 ? foundIndex : 0
    const activeStep = steps[activeIndex]
    const total = steps.length
    const completed = isComplete ?? uncontrolledComplete
    const showingResult = completed && result !== undefined

    const moveTo = (nextId: string): void => {
        if (activeStepId === undefined) setUncontrolledId(nextId)
        onStepChange?.(nextId)
    }

    const handleBack = (): void => {
        const previous = steps[activeIndex - 1]
        if (previous === undefined) return
        moveTo(previous.id)
    }

    const handleNext = (): void => {
        const next = steps[activeIndex + 1]
        if (next !== undefined) {
            moveTo(next.id)
            return
        }
        if (isComplete === undefined && result !== undefined) setUncontrolledComplete(true)
        onComplete?.()
    }

    const handleRestart = (): void => {
        const first = steps[0]
        if (isComplete === undefined) setUncontrolledComplete(false)
        if (first !== undefined && activeStepId === undefined) setUncontrolledId(first.id)
        onRestart?.()
    }

    const stepperSteps = steps.map((step) => ({
        id: step.id,
        label: step.label,
        ...(step.state === undefined ? {} : { state: step.state }),
        ...(step.isDisabled === undefined ? {} : { isDisabled: step.isDisabled }),
    }))

    const isFirst = activeIndex <= 0
    const isLast = activeIndex >= total - 1
    const stepCounter = labels.stepOf === undefined || total === 0 ? undefined : formatStepOf(labels.stepOf, activeIndex + 1, total)

    return (
        <section
            role="region"
            aria-label={label}
            aria-busy={isLoading ? true : undefined}
            className="starci-core-wizard"
            data-tier="composite"
            data-component="Wizard"
            data-grammar-wizard-state={showingResult ? "result" : "active"}
            data-grammar-wizard-step={activeStep?.id ?? ""}
            data-grammar-wizard-step-index={String(activeIndex)}
            data-grammar-wizard-step-count={String(total)}
        >
            {showingResult ? (
                <div className="starci-core-wizard-result" data-grammar-wizard-result="true" aria-live="polite">
                    {result}
                    {labels.restart === undefined || (onRestart === undefined && isComplete !== undefined) ? null : (
                        <div className="starci-core-wizard-actions" data-grammar-wizard-actions="true">
                            <Button variant="border" size="md" onPress={handleRestart}>
                                {labels.restart}
                            </Button>
                        </div>
                    )}
                </div>
            ) : activeStep === undefined ? null : (
                <>
                    <div className="starci-core-wizard-progress" data-grammar-wizard-progress="true" {...(!allowStepSelect && (activeStep.title ?? activeStep.label) === activeStep.label ? { "data-grammar-wizard-name": "heading" } : {})}>
                        {stepCounter === undefined ? null : (
                            <Text role="caption" tone="muted">{stepCounter}</Text>
                        )}
                        {allowStepSelect ? (
                            <Stepper
                                label={labels.progress}
                                steps={stepperSteps}
                                currentStepId={activeStep.id}
                                onStepSelect={moveTo}
                                isLoading={isLoading}
                            />
                        ) : (
                            <Stepper
                                kind="bar"
                                label={labels.progress}
                                steps={stepperSteps}
                                currentStepId={activeStep.id}
                                isLoading={isLoading}
                            />
                        )}
                    </div>
                    <div className="starci-core-wizard-body" data-grammar-wizard-body="true">
                        <div className="starci-core-wizard-head">
                            <Heading level={3}>{activeStep.title ?? activeStep.label}</Heading>
                            {activeStep.description === undefined ? null : (
                                <Text tone="muted">{activeStep.description}</Text>
                            )}
                        </div>
                        {activeStep.content}
                    </div>
                    <div className="starci-core-wizard-actions" data-grammar-wizard-actions="true">
                        {isFirst ? null : (
                            <Button
                                variant="border"
                                size="md"
                                isDisabled={isSubmitting || isLoading}
                                onPress={handleBack}
                            >
                                {labels.back}
                            </Button>
                        )}
                        <div className="starci-core-wizard-actions-end">
                            <Button
                                variant="primary"
                                size="md"
                                isDisabled={isLoading || activeStep.isNextDisabled === true}
                                {...(activeStep.nextDisabledReason === undefined ? {} : { disabledReason: activeStep.nextDisabledReason })}
                                isPending={isLast && isSubmitting}
                                onPress={handleNext}
                            >
                                {isLast ? labels.finish : labels.next}
                            </Button>
                        </div>
                    </div>
                </>
            )}
        </section>
    )
}

/**
 * Use when the reader answers one part at a time because a later one depends on it; not when one page holds every field: `Form`, or nothing is answered: `Stepper`.
 *
 * Multi-step flow with progress tracking, per-step validation gating, Back/Next/Finish navigation, and an optional
 * completed result panel.
 */
export const Wizard = withRegionInert(WizardInner)
