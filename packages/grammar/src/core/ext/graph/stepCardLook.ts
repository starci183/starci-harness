import { type StepRunStatus } from "./steps/state.js"
import { stepStateTone } from "./steps/stateRules.js"
import type { IconTileTone } from "../../leaf/IconTile/index.js"
import type { IconSource } from "../../index.js"
import { createElement as h } from "react"
import type { StepCardFrameFacts, StepCardKind, StepCardRowTone } from "./StepCard.js"

// The kinds, tones, glyphs and lines of a step card: plain values, which a server component can read too.

/**
 * What a step of a workflow is, which picks the glyph of its tile (`STEP_CARD_KINDS`; the tile itself is neutral, the owner's one colour, 2026-12-01).
 * A trigger is NO step (owner 2026-12-02, final): every step is a door a run may enter with its input; the automatic triggers that point at a step are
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
 * What a row's way out means. Every tone draws the ONE solid line (`STEP_CARD_EDGE`, owner 2026-12-02, final): a road's meaning is its words, and colour
 * and dashes are left to the run's state.
 * - `main` the main road (solid); `warning` a road that needs care; `else` the road when nothing else matches, a timeout or the limit of a loop;
 * - `back` a loop's body, whose last step returns to the loop; `stop` a loop's stop condition;
 * - `branch` one branch of a parallel step.
 */
export const STEP_CARD_ROW_TONES = ["main", "warning", "else", "back", "stop", "branch"] as const

/**
 * The one line colour of a step graph's wire, the secondary text colour (`--muted`, owner 2026-12-02, final: "solid 2px, the secondary text colour"),
 * for a canvas that strokes its own edges. `StepWire` never sets it inline: its stylesheet draws the same colour and turns a taken wire green, so the
 * run's state always wins.
 */
export const STEP_CARD_LINE = "var(--muted)"

/**
 * The look of the edge that leaves a row's port, for a canvas that strokes its own edges: ONE solid line for every tone (owner 2026-12-02, final). A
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
 * The tile tone of each kind on a definition graph: neutral (the gray soft pair) for EVERY kind (owner 2026-12-01, "chốt 1 màu thôi"). A kind is told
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

/** A Heroicons-24-outline-style glyph: one or more paths, stroke 1.5, round ends. */
const glyph =
    (...paths: readonly string[]): IconSource =>
    (props) =>
        h(
            "svg",
            { ...props, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" },
            ...paths.map((d, index) => h("path", { key: index, d })),
        )

/** The glyph of each kind, used when the app gives the step no icon of its own. */
export const STEP_CARD_GLYPHS: Readonly<Record<StepCardKind, IconSource>> = {
    action: glyph("M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z"),
    ai: glyph("M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09Z", "M18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456Z"),
    wait: glyph("M12 6v6h4.5", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"),
    branch: glyph("M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"),
    approval: glyph("M15 9h3.75M15 12h3.75M15 15h3.75M4.5 19.5h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z", "M9.75 9.75a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z", "M5.25 15.75c.4-1.3 1.6-2.25 3-2.25s2.6.95 3 2.25"),
    code: glyph("M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5"),
    end: glyph("M9 12.75 11.25 15 15 9.75", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"),
    loop: glyph("M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"),
    parallel: glyph("M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"),
    join: glyph("M3.75 6.75h4.5l4.5 5.25-4.5 5.25h-4.5", "M12.75 12h7.5m0 0-3-3m3 3-3 3"),
}

/**
 * How long a step's flash lasts (`isFlashing`, the frame's `flash`), in ms: a jump landed on it (owner 2026-12-02, final, "flash its frame ~1.2s"). The app
 * sets the flag when it pans to the target and clears it after this long; the outline pulses once in the accent.
 */
export const STEP_FLASH_MS = 1200

/**
 * The frame a canvas draws round a card in a run (owner 2026-12-02, final): its class and the state it paints, so the card's border and its status pill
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
