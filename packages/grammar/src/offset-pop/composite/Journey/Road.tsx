"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { type StepperStep, type StepperStepState } from "../../../core/composite/Stepper/index.js"
import { stepStateFor } from "../../../core/composite/Stepper/stepState.js"
import { Skeleton } from "../../../core/leaf/Skeleton/index.js"
import { VisuallyHidden } from "../../../core/leaf/VisuallyHidden/index.js"
import { moveFocusBetweenPeers } from "../../../core/navigationKeys.js"
import { BarrierArt, FlagArt, Pawn, pawnPoseOf, StopArt, type StopShape } from "./art.js"
import { StateWords } from "./StateWords.js"
import { JOURNEY_LABELS, type JourneyProps } from "./types.js"

/** A road with more stops than this scrolls in its own box to the current one (a learning path). */
const ROAD_FITS = 7

/** The server has no layout to measure: the effects of a road run in the browser alone. */
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

const shapeOf = (step: StepperStep, state: StepperStepState, isHere: boolean, isPlain: boolean): StopShape => {
    if (isHere) return state === "error" && !isPlain ? "hole" : "stone"
    if (state === "complete") return "stamp"
    if (state === "error") return "burst"
    if (state === "paused") return "waiting"
    if (state === "running") return "busy"
    return step.isDisabled === true ? "locked" : "ahead"
}

/** The S of road from one stop's centre to the next, stretched to whatever height the row between them has. */
const Way = ({ isFar, isWalked }: { readonly isFar: boolean; readonly isWalked: boolean }) => {
    const from = isFar ? 52 : 28
    const to = isFar ? 28 : 52
    const line = `M${from} 0C${from} 50 ${to} 50 ${to} 100`
    return (
        <svg aria-hidden="true" focusable="false" viewBox="0 0 80 100" preserveAspectRatio="none" className="starci-op-journey-way" data-grammar-journey-walked={isWalked ? "true" : "false"}>
            <path className="starci-op-journey-way-edge" d={line} vectorEffect="non-scaling-stroke" />
            <path className="starci-op-journey-way-core" d={line} vectorEffect="non-scaling-stroke" />
        </svg>
    )
}

export const Road = ({ label, steps, currentStepId, tone, onStepSelect, labels, isLoading = false }: JourneyProps) => {
    const words = { ...JOURNEY_LABELS, ...labels }
    const isPlain = tone === "plain"
    const isLong = steps.length > ROAD_FITS
    const currentIndex = steps.findIndex((step) => step.id === currentStepId)
    const list = useRef<HTMLOListElement>(null)
    const previous = useRef(currentIndex)

    /* A long road shows the current stop: at once, never by a travelling scroll (opening a screen moves nothing). */
    useBrowserLayoutEffect(() => {
        const box = list.current
        if (box === null || !isLong) return undefined
        const centre = () => {
            const here = box.querySelector<HTMLElement>('[data-grammar-current="true"]')
            if (here !== null) box.scrollTop = here.offsetTop - (box.clientHeight - here.offsetHeight) / 2
        }
        centre()
        if (typeof ResizeObserver === "undefined") return undefined
        let width = box.clientWidth
        const observer = new ResizeObserver(() => {
            if (box.clientWidth === width) return
            width = box.clientWidth
            centre()
        })
        observer.observe(box)
        return () => observer.disconnect()
    }, [currentIndex, isLong, isLoading])

    /* The flow moved on: the pawn jumps from the stop it left, then that stop is stamped. Going back changes the picture at once. */
    useBrowserLayoutEffect(() => {
        const from = previous.current
        previous.current = currentIndex
        const box = list.current
        if (box === null || from < 0 || currentIndex <= from) return
        const marks = box.querySelectorAll<HTMLElement>(".starci-op-journey-mark")
        const left = marks[from]
        const arrived = marks[currentIndex]
        const pawn = arrived?.querySelector<HTMLElement>(".starci-op-journey-pawn")
        if (left === undefined || arrived === undefined || pawn == null) return
        const start = left.getBoundingClientRect()
        const end = arrived.getBoundingClientRect()
        pawn.style.setProperty("--_hop-x", `${start.left - end.left}px`)
        pawn.style.setProperty("--_hop-y", `${start.top - end.top}px`)
        pawn.setAttribute("data-grammar-journey-hop", "true")
        box.querySelectorAll("[data-grammar-journey-stamp]").forEach((mark) => mark.removeAttribute("data-grammar-journey-stamp"))
        left.setAttribute("data-grammar-journey-stamp", "true")
    }, [currentIndex])

    const select = isLoading ? undefined : onStepSelect
    return (
        <nav
            aria-label={label}
            {...(isLoading ? { "aria-busy": true, "data-loading": "true" } : {})}
            className="starci-op-journey"
            data-component="Journey"
            data-tier="composite"
            data-grammar-journey-kind="road"
            data-grammar-journey-tone={tone ?? "play"}
        >
            <ol
                ref={list}
                className="starci-op-journey-road"
                data-grammar-journey-long={isLong ? "true" : "false"}
                {...(isLong ? { tabIndex: 0 } : {})}
                {...(select === undefined ? {} : { onKeyDown: (event) => { moveFocusBetweenPeers(event, "[data-grammar-step-control]", "vertical") } })}
            >
                {steps.map((step, index) => {
                    const state = isLoading ? "upcoming" : stepStateFor(steps, currentStepId, index)
                    const isHere = !isLoading && index === currentIndex
                    /* A skeleton keeps the card where the current stop will be, so the road has its ready height. */
                    const isCard = index === currentIndex || (isLoading && currentIndex < 0 && index === 0)
                    const isFar = index % 2 === 1
                    const numeral = step.mark === "symbol" ? undefined : String(index + 1)
                    const announced = state === "upcoming" && step.isDisabled === true ? words.locked : words[state]
                    const canOpen = select !== undefined && !isHere && state === "complete" && step.isDisabled !== true
                    const name = <span className="starci-op-journey-name">{step.label}{isLoading ? null : <VisuallyHidden>{`, ${announced}`}</VisuallyHidden>}</span>
                    return (
                        <li
                            key={step.id}
                            {...(isHere ? { "aria-current": "step" as const } : {})}
                            className="starci-op-journey-stop"
                            data-grammar-step-state={state}
                            data-grammar-current={isHere ? "true" : "false"}
                            data-grammar-journey-card={isCard ? "true" : "false"}
                            data-grammar-journey-side={isFar ? "far" : "near"}
                        >
                            {index < steps.length - 1 ? <Way isFar={isFar} isWalked={state === "complete"} /> : null}
                            <span aria-hidden="true" className="starci-op-journey-mark">
                                <span className="starci-op-journey-stone"><StopArt shape={isLoading ? "ahead" : shapeOf(step, state, isHere, isPlain)} numeral={isLoading ? undefined : numeral} /></span>
                                {index === steps.length - 1 && !isHere && state !== "complete" && !isLoading ? <span className="starci-op-journey-flag"><FlagArt /></span> : null}
                                {isHere ? (
                                    <span className="starci-op-journey-pawn" data-grammar-pawn-pose={pawnPoseOf(state, isPlain)}>
                                        <Pawn pose={pawnPoseOf(state, isPlain)} belly={numeral} />
                                    </span>
                                ) : null}
                            </span>
                            {isHere && state === "paused" && index < steps.length - 1 ? <span aria-hidden="true" className="starci-op-journey-barrier"><BarrierArt /></span> : null}
                            <div className="starci-op-journey-body">
                                {isLoading ? (
                                    <>
                                        <div className="starci-op-journey-head">{step.label === "" ? <span aria-hidden="true" className="starci-op-journey-name"><Skeleton shape="text" /></span> : name}</div>
                                        {isCard && step.description !== undefined ? <div className="starci-op-journey-description"><Skeleton shape="text" /></div> : null}
                                        {isCard && step.action !== undefined ? <div className="starci-op-journey-action"><Skeleton shape="button" width="100%" /></div> : null}
                                    </>
                                ) : (
                                    <>
                                        <div className="starci-op-journey-head">
                                            {canOpen ? (
                                                <button type="button" className="starci-op-journey-open" data-grammar-step-control="true" onClick={() => select(step.id)}>{name}</button>
                                            ) : name}
                                            {step.meta === undefined ? null : <span className="starci-op-journey-meta">{step.meta}</span>}
                                        </div>
                                        {isHere ? <StateWords state={state} words={words[state]} /> : null}
                                        {step.description === undefined ? null : <div className="starci-op-journey-description">{step.description}</div>}
                                        {isHere && step.action !== undefined ? <div className="starci-op-journey-action">{step.action}</div> : null}
                                    </>
                                )}
                            </div>
                        </li>
                    )
                })}
            </ol>
        </nav>
    )
}
