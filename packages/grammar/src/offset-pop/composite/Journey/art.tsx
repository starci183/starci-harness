import type { ReactNode } from "react"
import type { StepperStepState } from "../../../core/composite/Stepper/index.js"

/*
 * The drawings of Journey: the family's one character, the pawn (contexts/grammar/offset-pop/why/character), and the stops of the road. Every shape takes its paint from a
 * class of toon-journey.css, never from an attribute, so dark and forced colours repaint all of it. All of it is aria-hidden: the words
 * beside a drawing say the same fact.
 */

/** How the pawn holds itself. A plain Journey only ever stands. */
export type PawnPose = "stand" | "run" | "fall" | "sleep" | "cheer"

export const pawnPoseOf = (state: StepperStepState, isPlain: boolean): PawnPose => {
    if (isPlain) return "stand"
    if (state === "running") return "run"
    if (state === "error") return "fall"
    if (state === "paused") return "sleep"
    return state === "complete" ? "cheer" : "stand"
}

const EYES: Readonly<Record<PawnPose, ReactNode>> = {
    stand: <><circle className="starci-op-art-dot" cx="15" cy="17" r="2.2" /><circle className="starci-op-art-dot" cx="25" cy="17" r="2.2" /></>,
    run: <><path className="starci-op-art-line" d="M12 15.5l6 1.5M28 15.5l-6 1.5" /><circle className="starci-op-art-dot" cx="15.5" cy="19.5" r="2" /><circle className="starci-op-art-dot" cx="24.5" cy="19.5" r="2" /></>,
    fall: <path className="starci-op-art-line" d="M12.5 14.5l5 5m0-5l-5 5M22.5 14.5l5 5m0-5l-5 5" />,
    sleep: <path className="starci-op-art-line" d="M12 17q3 3 6 0M22 17q3 3 6 0" />,
    cheer: <path className="starci-op-art-line" d="M12 18q3-4 6 0M22 18q3-4 6 0" />,
}

/** The game piece. `belly` is the stop's number; without it the belly carries no plate. */
export const Pawn = ({ pose, belly }: { readonly pose: PawnPose; readonly belly?: string | undefined }) => (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 40 48" className="starci-op-art" data-grammar-pawn-pose={pose}>
        {pose === "run" ? <path className="starci-op-art-line" d="M-9 20h9M-12 29h10M-7 38h7" /> : null}
        {pose === "cheer" ? <path className="starci-op-art-arm" d="M9 27L1 18M31 27l8-9" /> : null}
        <g className="starci-op-art-piece">
            <path className="starci-op-art-body" d="M5 40C5 36 8 35 9 33C7 27 6 22 6 17C6 8 12 3 20 3s14 5 14 14c0 5-1 10-3 16 1 2 4 3 4 7q0 5-5 5H10q-5 0-5-5z" />
            <path className="starci-op-art-line" d="M7 39h26" />
            <ellipse className="starci-op-art-face" cx="20" cy="17.5" rx="11.5" ry="8.5" />
            {EYES[pose]}
            {belly === undefined ? null : <><circle className="starci-op-art-face" cx="20" cy="31" r="7.5" /><text className="starci-op-art-text" x="20" y="35.2">{belly}</text></>}
        </g>
        {pose === "sleep" ? <path className="starci-op-art-line" d="M31 4h7l-7 7h7" /> : null}
    </svg>
)

/** The mark of a stop, by what the reader needs to tell apart without colour: a stamp, a raised stone, a dashed ring, a burst, a sign. */
export type StopShape = "stamp" | "stone" | "ahead" | "locked" | "hole" | "burst" | "waiting" | "busy"

export const StopArt = ({ shape, numeral }: { readonly shape: StopShape; readonly numeral?: string | undefined }) => (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 40 40" className="starci-op-art" data-grammar-stop-shape={shape}>
        {shape === "stamp" ? (
            <>
                <circle className="starci-op-art-mint" cx="20" cy="20" r="17" />
                <circle className="starci-op-art-ring" cx="20" cy="20" r="12.5" />
                <path className="starci-op-art-check" d="M13 20.5l5 5 9-10" />
            </>
        ) : shape === "stone" ? (
            <>
                <ellipse className="starci-op-art-ink" cx="20" cy="26" rx="19" ry="11" />
                <ellipse className="starci-op-art-stone" cx="20" cy="22" rx="19" ry="11" />
            </>
        ) : shape === "hole" ? (
            <>
                <path className="starci-op-art-ink" d="M2 24l7-4-2-7 9 2 4-7 5 7 9-3-2 8 8 4-7 4 3 7-10-1-5 6-5-6-10 2 3-7z" />
                <path className="starci-op-art-line" d="M7 33l-6 5M34 33l5 6M31 12l6-6" />
            </>
        ) : shape === "burst" ? (
            <>
                <path className="starci-op-art-danger" d="M20 2l4 7 9-4-1 10 7 5-7 5 1 10-9-4-4 7-4-7-9 4 1-10-7-5 7-5-1-10 9 4z" />
                <path className="starci-op-art-cross" d="M15 15l10 10M25 15L15 25" />
            </>
        ) : shape === "waiting" ? (
            <>
                <rect className="starci-op-art-stone" x="5" y="5" width="30" height="30" rx="9" />
                <path className="starci-op-art-cross" d="M16 14v12M24 14v12" />
            </>
        ) : shape === "busy" ? (
            <>
                <circle className="starci-op-art-face" cx="20" cy="20" r="16" />
                <path className="starci-op-art-cross" d="M20 9a11 11 0 1 1-11 11" />
            </>
        ) : (
            <>
                <ellipse className="starci-op-art-ahead" cx="20" cy="20" rx="16" ry="15" />
                {shape === "locked" ? <path className="starci-op-art-line" d="M13 19h14v10H13zM16 19v-3a4 4 0 0 1 8 0v3" /> : numeral === undefined ? null : <text className="starci-op-art-text" x="20" y="25.5">{numeral}</text>}
            </>
        )}
    </svg>
)

/** The chequered flag beside the last stop. */
export const FlagArt = () => (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 22 30" className="starci-op-art">
        <path className="starci-op-art-line" d="M3 29V2" />
        <path className="starci-op-art-face" d="M3 3h16l-4 5 4 6H3z" />
        <path className="starci-op-art-dot" d="M4 4h5v5H4zM9 9h5v4H9z" />
    </svg>
)

/** The barrier across the road while a flow is paused. */
export const BarrierArt = () => (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 34 26" className="starci-op-art">
        <path className="starci-op-art-line" d="M6 16l-3 9M28 16l3 9" />
        <rect className="starci-op-art-face" x="1.5" y="4" width="31" height="13" rx="3" />
        <path className="starci-op-art-dot" d="M5 5h6L7 16H3zM17 5h6l-5 11h-6zM29 5h3v4l-3 7h-5z" />
    </svg>
)
