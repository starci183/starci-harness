"use client"

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

export type ScrollStageProps = {
    /** Total number of discrete steps along the scroll runway (two or more). */
    readonly steps: number
    /** Accessible name for the step-progress indicator, e.g. "Step 2 of 5". */
    readonly label: string
    /**
     * Controlled active step index (0 to `steps - 1`). When omitted, `ScrollStage` tracks the
     * active step internally from scroll position across the runway.
     */
    readonly step?: number
    /** Called when scrolling crosses into a new step (0 to `steps - 1`). */
    readonly onStepChange?: (step: number) => void
    /** Called when the reader's reduced-motion preference resolves or changes. */
    readonly onReducedMotionChange?: (isReduced: boolean) => void
    /** The stage content pinned inside the viewport while the reader scrolls through the steps. */
    readonly children: ReactNode
}

type ScrollStageStyle = CSSProperties & {
    readonly "--grammar-scroll-stage-steps"?: string
}

const MIN_STEPS = 2

const clampSteps = (steps: number): number => {
    if (!Number.isFinite(steps)) return MIN_STEPS
    return Math.max(MIN_STEPS, Math.floor(steps))
}

const clampStep = (step: number, total: number): number => {
    if (!Number.isFinite(step)) return 0
    return Math.min(total - 1, Math.max(0, Math.floor(step)))
}

/**
 * Use when one full-height scene stays pinned and changes step by step on scroll; not when the words should be read at one's own pace: `StickyStory`.
 *
 * Pins a viewport-height stage under the site header across a scroll runway divided into discrete steps,
 * reporting the active step and rendering a vertical step-progress indicator while collapsing to an
 * unpinned static flow under reduced motion.
 */
export const ScrollStage = ({ steps, label, step, onStepChange, onReducedMotionChange, children }: ScrollStageProps) => {
    const safeSteps = clampSteps(steps)
    const rootRef = useRef<HTMLDivElement>(null)
    const [uncontrolledStep, setUncontrolledStep] = useState(0)
    const [isReduced, setIsReduced] = useState(false)

    const onStepChangeRef = useRef(onStepChange)
    onStepChangeRef.current = onStepChange
    const onReducedMotionChangeRef = useRef(onReducedMotionChange)
    onReducedMotionChangeRef.current = onReducedMotionChange

    const activeStep = clampStep(step ?? uncontrolledStep, safeSteps)
    const lastReportedRef = useRef(activeStep)
    lastReportedRef.current = activeStep

    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined
        const query = window.matchMedia("(prefers-reduced-motion: reduce)")
        const sync = (): void => {
            setIsReduced(query.matches)
            onReducedMotionChangeRef.current?.(query.matches)
        }
        sync()
        query.addEventListener("change", sync)
        return () => query.removeEventListener("change", sync)
    }, [])

    useEffect(() => {
        if (isReduced || typeof window === "undefined") return undefined
        const onScroll = (): void => {
            const node = rootRef.current
            if (node === null) return
            const rect = node.getBoundingClientRect()
            const span = Math.max(1, node.offsetHeight - window.innerHeight)
            const ratio = Math.min(1, Math.max(0, -rect.top / span))
            const next = clampStep(Math.floor(ratio * safeSteps), safeSteps)
            if (next !== lastReportedRef.current) {
                lastReportedRef.current = next
                setUncontrolledStep(next)
                onStepChangeRef.current?.(next)
            }
        }
        window.addEventListener("scroll", onScroll, { passive: true })
        return () => window.removeEventListener("scroll", onScroll)
    }, [safeSteps, isReduced])

    const runwayStyle: ScrollStageStyle = { "--grammar-scroll-stage-steps": String(safeSteps) }

    return (
        <div
            ref={rootRef}
            data-tier="frame"
            data-component="ScrollStage"
            className="starci-core-scroll-stage"
            data-grammar-scroll-stage-steps={String(safeSteps)}
            data-grammar-scroll-stage-step={String(activeStep)}
            data-grammar-scroll-stage-reduced={isReduced ? "true" : undefined}
            style={runwayStyle}
        >
            <div className="starci-core-scroll-stage-frame">
                {children}
                <div className="starci-core-scroll-stage-dots" role="img" aria-label={label}>
                    {Array.from({ length: safeSteps }, (_, index) => (
                        <span
                            key={`step-${String(index)}`}
                            className="starci-core-scroll-stage-dot"
                            data-active={index === activeStep ? "true" : undefined}
                        />
                    ))}
                </div>
            </div>
        </div>
    )
}
