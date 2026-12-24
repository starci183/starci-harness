import { type StepRunStatus } from "./steps/state.js"
import { stepStateTone } from "./steps/stateRules.js"
import type { IconTileTone } from "../../leaf/IconTile/index.js"
import type { IconSource } from "../../index.js"
import {
    HeroArrowPath,
    HeroArrowsRightLeft,
    HeroBars3,
    HeroCheckCircle,
    HeroClock,
    HeroCodeBracket,
    HeroIdentification,
    HeroJoinPaths,
    HeroPlay,
    HeroSparkles,
} from "../../leaf/Icon/heroicons.js"
import type { StepCardFrameFacts, StepCardKind, StepCardRowTone } from "./StepCard.js"

// The kinds, tones, glyphs and lines of a step card: plain values, which a server component can read too.

/**
 * What a step of a workflow is, which picks the glyph of its tile (`STEP_CARD_KINDS`; the tile itself is neutral, one colour).
 * A trigger is NO step (final): every step is a door a run may enter with its input; the automatic triggers that point at a step are
 * its `triggers` pill, never a card or a shape of
 * their own.
 * - `action` does a step; `ai` asks a model; `wait` waits for an event or a time; `approval` waits for a person;
 *   `code` runs the workspace's own code; `end` closes a path.
 * - The control steps draw their ways out as rows (`rows`): `branch` (an if with exactly two rows, or a switch with three or more, the last one the
 *   "else"), `loop` (three rows: the body, the stop condition, the limit) and `parallel` (one row per branch that runs at the same time); `join` is the
 *   step the branches of a parallel meet at.
 */
export const STEP_CARD_KINDS = ["action", "ai", "wait", "branch", "approval", "code", "end", "loop", "parallel", "join"] as const

/**
 * What a row's way out means. Every tone draws the ONE solid line (`STEP_CARD_EDGE`, final): a road's meaning is its words, and colour
 * and dashes are left to the run's state.
 * - `main` the main road (solid); `warning` a road that needs care; `else` the road when nothing else matches, a timeout or the limit of a loop;
 * - `back` a loop's body, whose last step returns to the loop; `stop` a loop's stop condition;
 * - `branch` one branch of a parallel step.
 */
export const STEP_CARD_ROW_TONES = ["main", "warning", "else", "back", "stop", "branch"] as const

/**
 * The one line colour of a step graph's wire, the secondary text colour (`--muted`, final: "solid 2px, the secondary text colour"),
 * for a canvas that strokes its own edges. `StepWire` never sets it inline: its stylesheet draws the same colour and turns a taken wire green, so the
 * run's state always wins.
 */
export const STEP_CARD_LINE = "var(--muted)"

/**
 * The look of the edge that leaves a row's port, for a canvas that strokes its own edges: ONE solid line for every tone (final). A
 * road's meaning is its words on the line; a dash only ever says a road the run did not take (`STEP_CARD_DASH`).
 */
export const STEP_CARD_EDGE: Readonly<Record<StepCardRowTone, { readonly stroke: string; readonly dashed: boolean }>> = {
    main: { stroke: STEP_CARD_LINE, dashed: false },
    warning: { stroke: STEP_CARD_LINE, dashed: false },
    else: { stroke: STEP_CARD_LINE, dashed: false },
    back: { stroke: STEP_CARD_LINE, dashed: false },
    stop: { stroke: STEP_CARD_LINE, dashed: false },
    branch: { stroke: STEP_CARD_LINE, dashed: false },
}

/** The dashes of a road the run did not take, the one dashed line of a step graph (a `stroke-dasharray`). */
export const STEP_CARD_DASH = "6 4"

/**
 * The tile tone of each kind on a definition graph: neutral (the gray soft pair) for EVERY kind. A kind is told
 * by its glyph (`STEP_CARD_GLYPHS`) and its kind line, never by a colour; a colour on the tile only ever says where a run is (`StepCardProps.activity`).
 */
export const STEP_CARD_KIND_TONE: Readonly<Record<StepCardKind, IconTileTone>> = {
    action: "neutral",
    ai: "neutral",
    wait: "neutral",
    branch: "neutral",
    approval: "neutral",
    code: "neutral",
    end: "neutral",
    loop: "neutral",
    parallel: "neutral",
    join: "neutral",
}

/** The glyph of each kind, used when the app gives the step no icon of its own. */
export const STEP_CARD_GLYPHS: Readonly<Record<StepCardKind, IconSource>> = {
    action: HeroPlay,
    ai: HeroSparkles,
    wait: HeroClock,
    branch: HeroArrowsRightLeft,
    approval: HeroIdentification,
    code: HeroCodeBracket,
    end: HeroCheckCircle,
    loop: HeroArrowPath,
    parallel: HeroBars3,
    join: HeroJoinPaths,
}

/**
 * How long a step's flash lasts (`isFlashing`, the frame's `flash`), in ms: a jump landed on it (final, "flash its frame ~1.2s"). The app
 * sets the flag when it pans to the target and clears it after this long; the outline pulses once in the accent.
 */
export const STEP_FLASH_MS = 1200

/**
 * The frame a canvas draws round a card in a run (final): its class and the state it paints, so the card's border and its status pill
 * say one state in one colour: done a success border, error a danger border, running info, waiting warning, a step the run has not reached (`notRun`) a
 * dashed neutral border; left out (the setup view), the plain border. `flash` pulses the frame once in the accent (`STEP_FLASH_MS`): a jump landed on it.
 * Spread it on the frame element (`starci-step-frame` draws the 1px border itself).
 */
export const stepCardFrame = (
    status?: StepRunStatus,
    flash?: boolean,
    facts?: StepCardFrameFacts,
): {
    readonly className: string
    readonly "data-tone"?: string
    readonly "data-state"?: string
    readonly "data-flash"?: string
    readonly "data-selected"?: string
    readonly "data-dimmed"?: string
    readonly "data-placeholder"?: string
} => ({
    className: "starci-step-frame",
    ...(status === undefined ? {} : { "data-tone": stepStateTone(status.state), "data-state": status.state }),
    ...(flash === true ? { "data-flash": "true" } : {}),
    ...(facts?.isSelected === true ? { "data-selected": "true" } : {}),
    ...(facts?.isDimmed === true ? { "data-dimmed": "true" } : {}),
    ...(facts?.isPlaceholder === true ? { "data-placeholder": "true" } : {}),
})
