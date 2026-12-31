"use client"

import { Player, type PlayerRef } from "@remotion/player"
import { useEffect, useState, type ComponentType, type CSSProperties, type Ref } from "react"
import type { NoChildren } from "../../tier.js"

/** The handle of a `CompositionPlayer` (`ref`): Remotion's own player methods and events (`play`, `pause`, `toggle`, `seekTo`, `getCurrentFrame`, `isPlaying`, `addEventListener`). */
export type CompositionPlayerRef = PlayerRef

export type CompositionPlayerProps<Props extends Record<string, unknown>> = NoChildren & {
    /** Names the moving picture for assistive technology ("How a request travels"); the player is a labelled region. */
    readonly label: string
    /** The Remotion composition: a React component drawn frame by frame from `useCurrentFrame()`. */
    readonly component: ComponentType<Props>
    /** The composition's own data, handed to `component` as its props. */
    readonly inputProps: Props
    /** How long the composition runs, in frames. */
    readonly durationInFrames: number
    /** Frames per second of the composition. */
    readonly fps: number
    /** The composition's design width in px: with `compositionHeight` it fixes the player's aspect ratio. The player fills its container's width. */
    readonly compositionWidth: number
    /** The composition's design height in px. */
    readonly compositionHeight: number
    /** Speed of playback (1 is real time; a reader's chosen speed). Default 1. */
    readonly playbackRate?: number
    /** The frame shown first (a still frame for a reader who asked for less motion, a chapter's start). Default 0. */
    readonly initialFrame?: number
    /** Whether the composition starts again at its end. Default false. */
    readonly loop?: boolean
    /** Whether it starts playing when it mounts; never under `prefers-reduced-motion: reduce`. Default false. */
    readonly autoPlay?: boolean
    /** The app states it holds a Remotion licence (Remotion's own flag): silences the player's licence notice. */
    readonly acknowledgeRemotionLicense?: boolean
    /** The player's handle: the app's own controls (play, chapters, speed) drive it and read its frame. */
    readonly ref?: Ref<CompositionPlayerRef>
}

type RatioVars = CSSProperties & { readonly "--_composition-ratio": string }

/** The player fills the frame's width; Remotion then sets its height from the composition's aspect ratio. */
const CANVAS_STYLE: CSSProperties = { width: "100%" }

const positive = (value: number, fallback: number): number => (Number.isFinite(value) && value > 0 ? value : fallback)

const prefersReduced = (): boolean => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Use when a Remotion composition plays in a page; not for a video file: `Video`.
 *
 * `CompositionPlayer` (A21): a Remotion composition played in the page, the moving picture of a reel drawn by code rather than read from a file (a file
 * is `Video`'s). It fills its container's width at the composition's aspect ratio (`compositionWidth` by `compositionHeight`), draws no controls of its own
 * (no click to play, no double click to full screen, no space key: the app's controls drive it through `ref`), and never starts by itself for a reader who
 * asked for less motion (`autoPlay` is dropped under `prefers-reduced-motion: reduce`; `initialFrame` is then the picture they see).
 * Import `@starci/grammar/core/ext/remotion.css` after the Grammar's styles; `@remotion/player` and `remotion` are optional peers.
 */
export const CompositionPlayer = <Props extends Record<string, unknown>>({
    label,
    component,
    inputProps,
    durationInFrames,
    fps,
    compositionWidth,
    compositionHeight,
    playbackRate = 1,
    initialFrame = 0,
    loop = false,
    autoPlay = false,
    acknowledgeRemotionLicense = false,
    ref,
}: CompositionPlayerProps<Props>) => {
    const [reduced, setReduced] = useState(false)
    useEffect(() => {
        if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined
        const query = window.matchMedia("(prefers-reduced-motion: reduce)")
        setReduced(query.matches)
        const change = (): void => setReduced(query.matches)
        query.addEventListener("change", change)
        return () => query.removeEventListener("change", change)
    }, [])
    const width = Math.round(positive(compositionWidth, 1280))
    const height = Math.round(positive(compositionHeight, 720))
    const ratio: RatioVars = { "--_composition-ratio": `${String(width)} / ${String(height)}` }
    const playsByItself = autoPlay && !reduced && !prefersReduced()
    return (
        <div
            className="starci-composition-player"
            data-component="CompositionPlayer"
            data-tier="branch"
            data-grammar-reduced-motion={reduced ? "true" : undefined}
            role="region"
            aria-label={label}
        >
            <div className="starci-composition-player-frame" style={ratio}>
                <Player
                    ref={ref}
                    className="starci-composition-player-canvas"
                    style={CANVAS_STYLE}
                    component={component as ComponentType<Record<string, unknown>>}
                    inputProps={inputProps}
                    durationInFrames={Math.max(1, Math.round(durationInFrames))}
                    fps={positive(fps, 30)}
                    compositionWidth={width}
                    compositionHeight={height}
                    playbackRate={positive(playbackRate, 1)}
                    initialFrame={Math.max(0, Math.round(initialFrame))}
                    loop={loop}
                    autoPlay={playsByItself}
                    controls={false}
                    clickToPlay={false}
                    doubleClickToFullscreen={false}
                    spaceKeyToPlayOrPause={false}
                    acknowledgeRemotionLicense={acknowledgeRemotionLicense}
                />
            </div>
        </div>
    )
}
