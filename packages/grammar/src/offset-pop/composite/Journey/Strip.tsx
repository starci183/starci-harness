"use client"

import { useEffect, useRef, useState } from "react"
import { type StepperStepState } from "../../../core/composite/Stepper/index.js"
import { stepStateFor } from "../../../core/composite/Stepper/stepState.js"
import { Icon } from "../../../core/leaf/Icon/index.js"
import { HeroCheck, HeroPause, HeroXMark } from "../../../core/leaf/Icon/heroicons.js"
import { Skeleton } from "../../../core/leaf/Skeleton/index.js"
import { VisuallyHidden } from "../../../core/leaf/VisuallyHidden/index.js"
import { moveFocusBetweenPeers } from "../../../core/navigationKeys.js"
import { Pawn, pawnPoseOf } from "./art.js"
import { StateWords } from "./StateWords.js"
import { JOURNEY_LABELS, positionOf, type JourneyProps } from "./types.js"

/** The narrowest tile a reader can tell apart, and the narrowest one a finger can press (both in CSS pixels). */
const READ_WIDTH = 28
const PRESS_WIDTH = 44

const TILE_GLYPH: Readonly<Partial<Record<StepperStepState, typeof HeroCheck>>> = { complete: HeroCheck, error: HeroXMark, paused: HeroPause }

export const Strip = ({ label, steps, currentStepId, tone, onStepSelect, labels, isLoading = false }: JourneyProps) => {
    const words = { ...JOURNEY_LABELS, ...labels }
    const isPlain = tone === "plain"
    const total = steps.length
    const currentIndex = steps.findIndex((step) => step.id === currentStepId)
    const current = steps[currentIndex]
    const root = useRef<HTMLElement>(null)
    const select = isLoading ? undefined : onStepSelect
    const stopWidth = select === undefined ? READ_WIDTH : PRESS_WIDTH
    /* Before a measurement (the server, the first paint) a flow of up to seven stops is drawn as tiles. */
    const [isNarrow, setNarrow] = useState(total > 7)

    useEffect(() => {
        const box = root.current
        if (box === null || typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(([entry]) => {
            if (entry !== undefined && entry.contentRect.width > 0) setNarrow(entry.contentRect.width < total * stopWidth)
        })
        observer.observe(box)
        return () => observer.disconnect()
    }, [total, stopWidth])

    const state = current === undefined || isLoading ? "upcoming" : stepStateFor(steps, currentStepId, currentIndex)
    const position = positionOf(words.position, currentIndex + 1, total)
    const pawn = current === undefined || isLoading ? null : (
        <span aria-hidden="true" className="starci-op-journey-pawn" data-grammar-pawn-pose={pawnPoseOf(state, isPlain)}>
            <Pawn pose={pawnPoseOf(state, isPlain)} />
        </span>
    )

    return (
        <nav
            ref={root}
            aria-label={label}
            {...(isLoading ? { "aria-busy": true, "data-loading": "true" } : {})}
            className="starci-op-journey"
            data-component="Journey"
            data-tier="composite"
            data-grammar-journey-kind="strip"
            data-grammar-journey-tone={tone ?? "play"}
            data-grammar-journey-narrow={isNarrow ? "true" : "false"}
        >
            <ol
                className="starci-op-journey-tiles"
                {...(select === undefined ? {} : { onKeyDown: (event) => { moveFocusBetweenPeers(event, "[data-grammar-step-control]", "horizontal") } })}
            >
                {steps.map((step, index) => {
                    const stepState = isLoading ? "upcoming" : stepStateFor(steps, currentStepId, index)
                    const isHere = !isLoading && index === currentIndex
                    const glyph = TILE_GLYPH[stepState]
                    const canOpen = select !== undefined && !isNarrow && !isHere && stepState === "complete" && step.isDisabled !== true
                    const tile = (
                        <span aria-hidden="true" className="starci-op-journey-tile">{glyph === undefined ? null : <Icon source={glyph} usage="text" />}</span>
                    )
                    const name = isLoading ? null : <VisuallyHidden>{`${step.label}, ${words[stepState]}`}</VisuallyHidden>
                    return (
                        <li
                            key={step.id}
                            {...(isHere ? { "aria-current": "step" as const } : {})}
                            className="starci-op-journey-segment"
                            data-grammar-step-state={stepState}
                            data-grammar-current={isHere ? "true" : "false"}
                        >
                            {isHere ? pawn : null}
                            {canOpen ? (
                                <button type="button" className="starci-op-journey-press" data-grammar-step-control="true" onClick={() => select(step.id)}>{tile}{name}</button>
                            ) : (
                                <span className="starci-op-journey-press">{tile}{name}</span>
                            )}
                        </li>
                    )
                })}
            </ol>
            <div className="starci-op-journey-caption">
                {isLoading ? (
                    <span aria-hidden="true" className="starci-op-journey-name"><Skeleton shape="text" /></span>
                ) : current === undefined ? null : (
                    <>
                        {isNarrow ? pawn : null}
                        <div className="starci-op-journey-copy">
                            <span className="starci-op-journey-name">{current.label}</span>
                            <span className="starci-op-journey-meta">{position}</span>
                            <StateWords state={state} words={words[state]} />
                            {current.description === undefined ? null : <div className="starci-op-journey-description">{current.description}</div>}
                        </div>
                    </>
                )}
            </div>
        </nav>
    )
}
