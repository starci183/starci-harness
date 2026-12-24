"use client"

import { withRegionInert } from "../../regionScope.js"
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react"
import { moveFocusBetweenPeers } from "../../navigationKeys.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { type MarkState } from "../../statusMark.js"
import { StepperBar } from "./StepperBar.js"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroPause } from "../../leaf/Icon/heroicons.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { MarkerContext } from "../../markerContext.js"
import type { NoChildren } from "../../tier.js"
import { Stand } from "../../standingContext.js"

/** `current` is the reader's own step. `running` is the current step while the system works on it: its ring turns. `paused` is a step that stopped for a reason outside the flow (out of credit, waiting on the owner) and resumes by itself. */
export type StepperStepState = "complete" | "current" | "running" | "upcoming" | "error" | "paused"
/** What a step not finished yet wears in its circle: its `number`, or a `symbol` (the pause mark on the reader's own step, the turning ring while it runs, an empty ring ahead). */
export type StepperMark = "number" | "symbol"
/** `dense` is the compact step for a list row: a 20px marker and 12px type. */
export type StepperSize = "md" | "dense"

export type StepperStep = {
    readonly id: string
    readonly label: string
    readonly description?: ReactNode
    /** Overrides the position-derived state, e.g. `error` for a step that failed validation. */
    readonly state?: StepperStepState
    readonly isDisabled?: boolean
    /** This step's own mark, over the Stepper's `marks`: a numbered flow may show the pause mark on the one step that waits for the reader. */
    readonly mark?: StepperMark
    /** When it happened or how long it took ("09:05"), muted at the end of the line. Drawn by a vertical stepper. */
    readonly meta?: string
    /** What the reader does at this step (a button, a short group of them), under its words. Drawn by a vertical stepper, for the step that waits or failed. */
    readonly action?: ReactNode
}

type StepperBaseProps = NoChildren & {
    /** Names the progress landmark, e.g. "Checkout progress". */
    readonly label: string
    readonly steps: ReadonlyArray<StepperStep>
    readonly currentStepId: string
    /** Present only when the reader may jump between steps; each step then becomes a button. */
    readonly onStepSelect?: (id: string) => void
    /** App-owned assistive text per state, e.g. "completed". Omitted states are announced by position only. */
    readonly stateLabel?: (state: StepperStepState) => string | undefined
    /**
     * The flow is loading (knowledge STATE-8): step labels stay real text when given (an empty label draws a Skeleton text line), each
     * marker becomes a static Skeleton circle, descriptions are not drawn, no step is current or a button, and the landmark is `aria-busy`.
     * The horizontal connector lines keep the border colour, since no step is complete.
     */
    readonly isLoading?: boolean
}

/** The numbered form: a marker per step with its label, horizontal or vertical. */
type MarkerStepperProps = StepperBaseProps & {
    readonly kind?: "markers"
    readonly orientation?: "horizontal" | "vertical"
    /** The mark of every step not finished yet: its number (default) or a symbol; a step's own `mark` wins. A finished step is always the check, a failed one the x. */
    readonly marks?: StepperMark
    /** `dense` fits the stepper inside a list row. Defaults to `md`. */
    readonly size?: StepperSize
    /** App-owned content of the CURRENT step's tile (the reader's own step); defaults to its 1-based number. The other steps carry their status glyph. */
    readonly renderMarker?: (step: StepperStep, index: number, state: StepperStepState) => ReactNode
}

/**
 * The segmented bar: one equal segment per step (filled up to and including the current step), the current step's label and
 * description under it. For a short flow whose whole story is "how far along": a drawer's form, a phone. Horizontal only; the other
 * steps' labels stay in the accessibility tree.
 */
type BarStepperProps = StepperBaseProps & {
    readonly kind: "bar"
    readonly orientation?: "horizontal"
    readonly size?: never
    readonly marks?: never
    readonly renderMarker?: never
}

export type StepperProps = MarkerStepperProps | BarStepperProps

/** Position-derived state: before the current step is complete, after it is upcoming. */
export const stepStateFor = (steps: ReadonlyArray<StepperStep>, currentStepId: string, index: number): StepperStepState => {
    const step = steps[index]
    if (step?.state !== undefined) return step.state
    const currentIndex = steps.findIndex((candidate) => candidate.id === currentStepId)
    if (index === currentIndex) return "current"
    return currentIndex >= 0 && index < currentIndex ? "complete" : "upcoming"
}

/**
 * A multi-step flow's progress. The current step carries `aria-current="step"`; each step exposes
 * `data-grammar-step-state`. With `onStepSelect` the steps are buttons and the arrow keys move
 * between them. A horizontal stepper centres each marker over its label and joins the markers with a connector line
 * (darker grey after a completed step); when they do not all fit whole it names only the current step.
 * Contract: list HIERARCHY-3 (+FOCUS-2 when interactive), step STATE-1, marker A11Y-2, control FOCUS-1.
 */
const StepperInner = (props: StepperProps) => {
    if (props.kind === "bar") return <StepperBar {...props} states={props.steps.map((_, index) => stepStateFor(props.steps, props.currentStepId, index))} />
    return <StepperMarkers {...props} />
}

/** The mark state of a step (0.55.0, the status-mark rule, case 1): complete done, error error, paused waiting, upcoming not run. The current step is the reader's own. */
export const stepperMarkState = (state: StepperStepState): MarkState | "current" => state === "running" ? "running" : state === "complete" ? "done" : state === "error" ? "error" : state === "paused" ? "waiting" : state === "upcoming" ? "notRun" : "current"

/**
 * The marker of one step: the round 20 item tile (owner 2026-12-02, a number is always 20): the current step, the reader's own, is its number (or
 * `renderMarker`) on the filled ink circle, the one strong mark of the bar; a complete step the check on a grey plate (owner 2026-12-22); an error the bare x on the danger soft plate;
 * a paused step the empty outline circle; a step not reached yet its number in the outline circle, no plate, no ring inside. A dense stepper (a list row) wears the same marks (owner 2026-12-23), only its names are 12px.
 */
const markerOf = (
    step: StepperStep,
    index: number,
    state: StepperStepState,
    renderMarker: MarkerStepperProps["renderMarker"],
    face: StepperMark,
): ReactNode => {
    const mark = stepperMarkState(state)
    const isSymbol = face === "symbol"
    if (mark === "running") {
        return isSymbol ? <IconTile state="running" size="item" /> : <><IconTile step={index + 1} progress="current" /><span className="starci-core-step-ring" /></>
    }
    if (mark === "current" && isSymbol && renderMarker === undefined) {
        const pause = <Icon source={HeroPause} />
        return <IconTile state="running" artwork={pause} size="item" />
    }
    if (mark === "current") {
        if (renderMarker === undefined) return <IconTile step={index + 1} progress="current" />
        const content = renderMarker(step, index, state)
        return <IconTile state="running" artwork={content} size="item" />
    }
    // A step not reached yet is its number in the outline circle (owner 2026-12-02): a number is always the 20 tile, never a ring on a grey plate.
    if (mark === "notRun" && !isSymbol) return <IconTile step={index + 1} progress="todo" />
    return <IconTile state={mark} size="item" />
}

/**
 * How a horizontal stepper names its steps, decided by the room it has, never by the viewport: `all` names while every one fits whole on one line, else
 * `current`, the reader's step alone (the others stay for a screen reader), or `wrap` when no step is current. Written on the element before the first
 * paint and again when its width, its words or the font change; until then (the server's page) a phone shows the current name alone.
 */
const useStepNames = (steps: ReadonlyArray<StepperStep>, isMeasured: boolean, isLoading: boolean): RefObject<HTMLElement | null> => {
    const ref = useRef<HTMLElement>(null)
    const words = steps.map((step) => step.label).join("\n")
    useLayoutEffect(() => {
        const nav = ref.current
        if (nav === null || !isMeasured) return
        const measure = () => {
            if (nav.clientWidth === 0) return
            nav.dataset.grammarStepperNames = "all"
            const range = document.createRange()
            const fits = [...nav.querySelectorAll<HTMLElement>("[data-grammar-step-label]")].every((label) => {
                range.selectNodeContents(label)
                return range.getBoundingClientRect().width <= label.getBoundingClientRect().width + 0.5
            })
            const hasCurrent = isLoading || nav.querySelector("[data-grammar-current='true']") !== null
            if (!fits) nav.dataset.grammarStepperNames = hasCurrent ? "current" : "wrap"
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(nav)
        let isLive = true
        void document.fonts?.ready.then(() => { if (isLive) measure() })
        return () => {
            isLive = false
            observer.disconnect()
            delete nav.dataset.grammarStepperNames
        }
    }, [words, isMeasured, isLoading])
    return ref
}

const StepperMarkers = ({
    label,
    steps,
    currentStepId,
    orientation = "horizontal",
    size = "md",
    onStepSelect,
    stateLabel,
    renderMarker,
    marks = "number",
    isLoading = false,
}: MarkerStepperProps) => {
    const nav = useStepNames(steps, orientation === "horizontal", isLoading)
    return isLoading ? (
    <nav
        ref={nav}
        aria-label={label}
        aria-busy="true"
        className="starci-core-stepper"
        data-component="Stepper"
        data-tier="composite"
        data-loading="true"
        data-grammar-stepper-orientation={orientation}
        data-grammar-stepper-size={size}
        data-grammar-stepper-interactive="false"
    >
        <ol className="starci-core-stepper-list" data-contract="HIERARCHY-3 STATE-8">
            {steps.map((step) => (
                <li key={step.id} className="starci-core-step" data-contract="STATE-1" data-grammar-step-state="upcoming" data-grammar-current="false" data-grammar-skeleton="true">
                    <span className="starci-core-step-body">
                        <span aria-hidden="true" className="starci-core-step-marker starci-core-step-skeleton-marker" data-grammar-step-marker="true"><Skeleton shape="circle" size="sm" /></span>
                        <span className="starci-core-step-copy">
                            {step.label === "" ? <span aria-hidden="true" className="starci-core-step-skeleton-label"><Skeleton shape="text" /></span> : <span className="starci-core-step-label" data-grammar-step-label="true">{step.label}</span>}
                        </span>
                    </span>
                </li>
            ))}
        </ol>
    </nav>
) : (
    <nav
        ref={nav}
        aria-label={label}
        className="starci-core-stepper"
        data-component="Stepper"
        data-tier="composite"
        data-grammar-stepper-orientation={orientation}
        data-grammar-stepper-size={size}
        data-grammar-stepper-interactive={onStepSelect === undefined ? "false" : "true"}
    >
        <ol
            className="starci-core-stepper-list"
            data-contract={onStepSelect === undefined ? "HIERARCHY-3" : "HIERARCHY-3 FOCUS-2"}
            onKeyDown={onStepSelect === undefined ? undefined : (event) => { moveFocusBetweenPeers(event, "[data-grammar-step-control]", orientation === "vertical" ? "vertical" : "horizontal") }}
        >
            {steps.map((step, index) => {
                const state = stepStateFor(steps, currentStepId, index)
                const announcement = stateLabel?.(state)
                const face = step.mark ?? marks
                const isHere = step.id === currentStepId || state === "current" || state === "running"
                const isVertical = orientation === "vertical"
                const content = <>
                    <span aria-hidden="true" className="starci-core-step-marker" data-contract="A11Y-2" data-grammar-step-marker="true">
                        <MarkerContext.Provider value="stepper">
                            <Stand step={{ state, mark: face }}>{markerOf(step, index, state, renderMarker, face)}</Stand>
                        </MarkerContext.Provider>
                    </span>
                    <span className="starci-core-step-copy">
                        <span className="starci-core-step-label" data-grammar-step-label="true">{step.label}</span>
                        {announcement === undefined ? null : <span className="starci-core-nav-visually-hidden">{`, ${announcement}`}</span>}
                        {step.description === undefined ? null : <span className="starci-core-step-description" data-grammar-step-description="true">{step.description}</span>}
                    </span>
                    {step.meta === undefined || !isVertical ? null : <span className="starci-core-step-meta" data-grammar-step-meta="true">{step.meta}</span>}
                </>
                return (
                    <li
                        key={step.id}
                        aria-current={isHere ? "step" : undefined}
                        className="starci-core-step"
                        data-contract="STATE-1"
                        data-grammar-step-state={state}
                        data-grammar-current={isHere ? "true" : "false"}
                        data-grammar-step-mark={face}
                    >
                        {onStepSelect === undefined ? (
                            <span className="starci-core-step-body">{content}</span>
                        ) : (
                            <button
                                className="starci-core-step-body starci-core-step-control"
                                data-contract="FOCUS-1"
                                data-grammar-step-control="true"
                                disabled={step.isDisabled === true}
                                onClick={() => onStepSelect(step.id)}
                                type="button"
                            >
                                {content}
                            </button>
                        )}
                        {step.action === undefined || !isVertical ? null : <div className="starci-core-step-action" data-grammar-step-action="true">{step.action}</div>}
                    </li>
                )
            })}
        </ol>
    </nav>
    )
}

/**
 * A multi-step flow's progress. The current step carries `aria-current="step"`; each step exposes
 * `data-grammar-step-state`. With `onStepSelect` the steps are buttons and the arrow keys move
 * between them. A horizontal stepper centres each marker over its label and joins the markers with a connector line
 * (darker grey after a completed step); when they do not all fit whole it names only the current step.
 * Contract: list HIERARCHY-3 (+FOCUS-2 when interactive), step STATE-1, marker A11Y-2, control FOCUS-1.
 */
export const Stepper = withRegionInert(StepperInner)
