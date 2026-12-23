"use client"

import { cn, skeletonVariants } from "@heroui/react"
import { useContext, type ReactNode } from "react"
import { Icon, type IconSource } from "../Icon/index.js"
import { HeroCheck, HeroXMark } from "../Icon/heroicons.js"
import { TablerExclamationMark } from "../Icon/tabler.js"
import type { NoChildren } from "../../tier.js"
import type { CustomTone } from "../../../common/tones.js"
import { useCustomTone } from "../../useCustomTone.js"
import { MARK_STATE_TONE, StatusGlyph, StatusTile, type MarkState } from "../../statusMark.js"
import { useMarkerHost } from "../../markerContext.js"
import { useInDiagramChip } from "../../diagramChipContext.js"
import { isToneSlot, toneSlotStyle, type ToneSlot } from "../../toneSlot.js"
import { StepHostContext } from "../../stepHostContext.js"

export type IconTileBuiltInTone = "neutral" | "accent" | "info" | "success" | "warning" | "danger"
/** HeroUI's palette tones, and any tone the app declared in `GrammarToneRegistry`. */
export type IconTileTone = IconTileBuiltInTone | CustomTone
const BUILT_IN_TONES: readonly string[] = ["neutral", "accent", "info", "success", "warning", "danger"]
/** `slot` is the attribute of a `ToneSlot`: never an app-declared tone name. */
const SLOT_AND_BUILT_IN_TONES: readonly string[] = [...BUILT_IN_TONES, "slot", "pink"]

type IconTileShared = NoChildren & {
    /** Optional app-owned artwork replaces the fallback glyph without changing plate geometry. */
    readonly artwork?: ReactNode
    readonly ariaLabel?: string
    /** A named tone, or a `ToneSlot` (`{ soft, ink }`, 0.55.1): the glyph on the app's own soft pair (`data-tone="slot"`); its contrast is the app's. */
    readonly tone?: IconTileTone | ToneSlot
    readonly isLoading?: boolean
    /**
     * The tile by the place it leads (the icon table, ramps.css): `row` (default) the 40 round tile, with a 20 glyph, leading a list row (a run,
     * a document); `head` the 48 round tile, with a 24 glyph, leading a page head or an empty state. A status mark is the round 40, or the
     * round 20 of `item`.
     * `item` (owner 2026-11-28: "icon tile 24", then "size = 20"): the round 20 tile that leads ONE LINE of a checklist (what a case must hold, what a lesson teaches),
     * with a 12 glyph or the item's number, and the 20 subject tile (`activity`) of a workflow named inside a line of text (0.64.17); never a list
     * row's or a page's tile. A status mark at this size that has not run (`notRun`, `skipped`)
     * is the empty circle alone, no glyph inside it (owner: "chưa chạy là hình tròn thôi").
     */
    readonly size?: IconTileSize
}

/**
 * The tiles of the icon table, picked by one question (owner 2026-11-28, chốt; contexts/ui/components/identity-mark.md "IconTile sizes"): can the
 * reader press what it leads? `head` 48: the identity beside a page title or in an empty state. `row` 40: a row pressed or selected in a list
 * (an accordion section's head, a navigation row). `item` 20: a mark riding one line of content the reader only reads (a procedure's steps, a
 * run's stages, conditions, what a lesson teaches, the parts of an open row). Pressable 40, read only 20, page head 48.
 */
export type IconTileSize = "row" | "head" | "item"

/** An identity tile: the app's glyph on the tone's soft plate (an agent, a feature, a graph node's kind). */
type IconTileIdentity = IconTileShared & {
    /** Fallback glyph selected by the app's semantic icon map. */
    readonly source: IconSource
    readonly image?: never
    readonly progress?: never
    readonly state?: never
    readonly activity?: never
    readonly step?: never
}

/**
 * (D) A step tile (owner 2026-11-27 "icon tile cũng hỗ trợ số trong mình chứ? để làm step by step"): the step's NUMBER on the same plate and tone
 * as an identity tile, for a step-by-step list or `StepSequence`. Defaults to the round 20 `item` tile for inline checklists; callers or a parent
 * host (`StepHostContext`, e.g. `StepSequence`) may place it on the existing place ramp (`item` 20, `row` 40, `head` 48). The numeral is the
 * Grammar's own font in tabular figures. Read as `ariaLabel`, default `Step N`. The intended look: focal or current step `tone="accent"`, ordinary
 * step `tone="neutral"` (the default), and a finished step switches to the status mark (`state: "done"`, the check).
 */
type IconTileStep = IconTileShared & {
    /** The step's number, a whole number from 1 to 99 (a value outside is clamped, a fraction dropped). */
    readonly step: number
    /**
     * Where the reader stands on this step (owner 2026-12-02), for a procedure, a Stepper or a checklist: `current` the number on the info soft plate (the step
     * in progress), `done` the bare check on the success soft plate, `todo` a step not reached yet: the outline circle alone with the number inside it (no
     * plate, no ring inside). Left out, the number on the plate of `tone` (a numbered list that is no progress: the lessons of a course).
     */
    readonly progress?: StepProgress
    readonly image?: never
    readonly source?: never
    readonly state?: never
    readonly activity?: never
}

/**
 * What a SUBJECT tile is doing (0.64.17): the eight states of a workflow run, plus the subject at rest, after the owner's run-state table of
 * 2026-11-30 (owner: "ok sửa"; it replaces the three looks of 0.64.1, rest, running and error). One look for a workflow (or a run of it, or any
 * subject the app runs) wherever it stands, a page head, a run head, a list row, a chip inside a sentence, always on the ROUND plate (owner
 * 2026-11-27 "tất cả ô logo đều tròn") and always a SOFT pair (the soft tone rule: solid hue-50 ground, hue-800 glyph):
 * - `running` (Đang chạy) info, blue, still (the status beside it turns);
 * - `inProgress` (Đang làm: a person is on it, over hours or days) info, blue, still;
 * - `needsYou` (Chờ bạn: approve, choose or fill in) warning, amber, pulsing gently;
 * - `ask` (Hỏi bạn: the agent asks back in the chat) pink, Grammar's own pink pair; the app's glyph may be its own mark (a star);
 * - `pending` (Đang đợi: a customer, a time, a payment) neutral, still;
 * - `done` (Xong) success, green, still;
 * - `error` (Lỗi) danger, the danger red and never the brand's accent, still;
 * - `expired` (Hết hạn) neutral, dimmed;
 * - `stopped` (Đã dừng) neutral, still;
 * - `idle` (at rest, not run yet) neutral, still.
 * Motion is for `needsYou` alone (a running tile is still: its status beside it turns), and it stands still under reduced motion. Never the brand's accent, never
 * a solid plate. The neutral states look alike on purpose: the status words beside the tile tell them apart.
 */
export const TILE_ACTIVITIES = ["idle", "running", "inProgress", "needsYou", "ask", "pending", "done", "error", "expired", "stopped"] as const
export type TileActivity = (typeof TILE_ACTIVITIES)[number]

/** The plate tone of a subject tile: a built-in tone's soft pair, or `pink`, Grammar's own pair for a question (common/tones-soft.css). */
export type TileActivityTone = "neutral" | "info" | "warning" | "pink" | "success" | "danger"
/**
 * The one motion a subject tile may carry: the pulse of `needsYou`, else none. A running tile stands still: its status beside it (an inline status, a
 * node's chip) is the one glyph that turns (identity-mark "One motion per running thing").
 */
export type TileActivityMotion = "pulse" | "none"

/** The look of each activity: its soft pair, its motion and whether the plate is dimmed (`expired`). */
export const TILE_ACTIVITY_LOOK: Readonly<Record<TileActivity, { readonly tone: TileActivityTone; readonly emphasis: "soft"; readonly motion: TileActivityMotion; readonly isDimmed: boolean }>> = {
    idle: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
    running: { tone: "info", emphasis: "soft", motion: "none", isDimmed: false },
    inProgress: { tone: "info", emphasis: "soft", motion: "none", isDimmed: false },
    needsYou: { tone: "warning", emphasis: "soft", motion: "pulse", isDimmed: false },
    ask: { tone: "pink", emphasis: "soft", motion: "none", isDimmed: false },
    pending: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
    done: { tone: "success", emphasis: "soft", motion: "none", isDimmed: false },
    error: { tone: "danger", emphasis: "soft", motion: "none", isDimmed: false },
    expired: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: true },
    stopped: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
}

/**
 * The activity of a subject from the state of its run's step marks (the status-mark states): running is running, waiting (on a person's approval)
 * is `needsYou`, done is done, error is error, and skipped or not run is the subject at rest. A run state the step marks lack (`ask`, `pending`,
 * `expired`, `stopped`) is passed as the activity itself. An app with a run's state passes it through this, never its own map.
 */
export const MARK_STATE_ACTIVITY: Readonly<Record<MarkState, TileActivity>> = {
    done: "done", running: "running", waiting: "needsYou", error: "error", skipped: "idle", notRun: "idle",
}

/**
 * (C) A subject tile (0.64.1; eight run states 0.64.17): the app's glyph of a subject (a workflow's own icon) on the round plate of what it is doing
 * (`TILE_ACTIVITY_LOOK`), the one tile of that subject everywhere: `size="head"` (48) beside a page title, `row` (40, default) leading a list row,
 * `item` (20) riding a line of text (a workflow named inside a sentence, a chip). `tone` is the activity's, never the app's.
 */
/**
 * The subject's own picture on its tile (owner 2026-12-02, a workflow's uploaded image): the image, round and covering, inside the tile, with the state's soft
 * plate showing round it as its ring, so a row with a picture keeps the colour of what it is doing. Still, like every subject tile (one motion per running
 * thing). `alt` is the app's words; "" for a picture the row's title already names.
 */
export type TileImage = {
    readonly src: string
    readonly alt: string
}

/** The subject is drawn by its glyph (`source`) or by its own picture (`image`), never both. */
type SubjectFace = { readonly source: IconSource; readonly image?: never } | { readonly image: TileImage; readonly source?: never }

type IconTileActivity = IconTileShared & SubjectFace & {
    readonly activity: TileActivity
    readonly progress?: never
    readonly state?: never
    readonly tone?: never
    readonly step?: never
}

/**
 * (B) A status mark (0.55.0): the round 40px tile whose PLATE TONE is the state (`MARK_STATE_TONE`: done success, running info, waiting warning,
 * error danger, skipped and notRun neutral); `tone` is ignored. With a `source` it stands still while running (the inline status beside it turns).
 * - With `source` (case 2, "which thing is which?"): the glyph is the SUBJECT the app passes in (the workflow, step or channel icon); the status
 *   trails beside it as an inline status (`InlineStatus`), a small glyph plus a word.
 * - Without `source` (case 1, "how far along is it?", or a mark with no subject of its own): the tile carries the STATUS glyph (the bare three: check,
 *   x, a small ring for waiting, skipped or not run; the ring spins while running); the step's name carries the subject and time or meta trails, never a status word.
 */
type IconTileStatus = IconTileShared & {
    readonly state: MarkState
    readonly source?: IconSource
    /** The subject's own picture in place of its glyph (`TileImage`): the state's plate rings it; the status trails beside it as (A). */
    readonly image?: TileImage
    readonly progress?: never
    readonly activity?: never
    readonly step?: never
}

/** An identity tile carrying custom artwork (for example a brand logo in a diagram) with no fallback icon source. */
type IconTileArtwork = IconTileShared & {
    readonly artwork: ReactNode
    readonly source?: never
    readonly image?: never
    readonly progress?: never
    readonly state?: never
    readonly activity?: never
    readonly step?: never
}

export type IconTileProps = IconTileIdentity | IconTileArtwork | IconTileStatus | IconTileActivity | IconTileStep

/** The progress of a numbered step tile: the reader's current step, a done one, or one not reached yet. */
export type StepProgress = "current" | "done" | "todo"

/** The number a step tile draws: a whole number from 1 to 99. */
const stepNumber = (step: number): number => (Number.isFinite(step) ? Math.min(99, Math.max(1, Math.trunc(step))) : 1)

/*
 * Plate size, corner and tone pair are SHIPPED by `.starci-core-icon-tile` in
 * `src/common/styles.css`, selected by the `data-size`, `data-tone`, `data-artwork` and
 * `data-loading` attributes this element already emits. The corner is the round role (`--grammar-radius-round`, DNA-COMMON-ICON-TILE-ROUND):
 * every tile is a circle, whatever its size, never a corner of the theme radius ramp.
 */

const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base()

/**
 * surface.md Catalog / tone.md Scale: only these tone classes have a published rule for their exact
 * pairing. `bg-default` (neutral) and the warning/danger soft pairs are not catalogued, so they are
 * left unclaimed.
 */
const TONE_CONTRACT: Partial<Record<IconTileBuiltInTone, string>> = {
    neutral: "TONE-2",
    accent: "SURFACE-4",
    success: "SURFACE-5",
}

/**
 * Soft-tone icon tile: an outline icon on a round `row` (40) or `head` (48) plate (the icon table, owner 2026-11-23; round since 2026-11-29), with its tone pair and loading geometry.
 * With `state` it is the status mark (B) of the status-mark rule, contexts/ui/components/identity-mark.md; with `activity` the subject tile (C);
 * with `step` the step tile (D), its number on the identity plate.
 */
export const IconTile = (props: IconTileProps) => {
    const stepHostSize = useContext(StepHostContext)
    const markerHost = useMarkerHost()
    // A done step is the bare check on the success soft plate, matching the step tile's place size.
    if (props.step !== undefined && props.progress === "done" && props.isLoading !== true) {
        const resolvedStepSize: IconTileSize = props.size ?? stepHostSize ?? "item"
        return <StatusTile tone={MARK_STATE_TONE.done} state="done" label={props.ariaLabel ?? `Step ${String(stepNumber(props.step))}`} size={resolvedStepSize === "item" ? "item" : "row"}><StatusGlyph kind="done" /></StatusTile>
    }
    if (props.state !== undefined && props.isLoading !== true && props.artwork == null) {
        const { state, source, ariaLabel, image } = props
        const isItem = props.size === "item"
        // Timeline marker host (A13-02): IconTile owns the dot-and-arc / check / x presentation directly via MarkerContext.
        if (markerHost === "timeline" && isItem && source === undefined && image === undefined) {
            const timelineTone = state === "done" ? "success" : state === "running" ? MARK_STATE_TONE.running : state === "error" ? "danger" : "neutral"
            return (
                <StatusTile tone={timelineTone} state={state} label={ariaLabel} size="item">
                    {state === "done" ? <HeroCheck aria-hidden="true" className="starci-core-status-glyph" data-grammar-status-glyph="done" />
                        : state === "error" ? <HeroXMark aria-hidden="true" className="starci-core-status-glyph" data-grammar-status-glyph="error" />
                        : <span aria-hidden="true" className="starci-core-icon-tile-dot" data-grammar-status-glyph={state} />}
                </StatusTile>
            )
        }
        // At the checklist's 24 a line not run yet is the empty circle alone: its plate is the outline, no ring drawn inside it.
        // Waiting at 20 is a warning beside the check and the x (a verdict, a person's turn): the bare exclamation mark on the warning plate, never an empty circle, which
        // reads as a box nobody ticked. A `Stepper` keeps its own empty ring for a paused step.
        // Running at 20 is the circle itself turning (owner 2026-11-28: "quay xung quanh cái tròn"), drawn by its own edge, no glyph inside.
        const isWarning = isItem && state === "waiting" && markerHost === false && source === undefined && image === undefined
        const isEmpty = isItem && !isWarning && source === undefined && image === undefined && (state === "notRun" || state === "skipped" || state === "waiting" || state === "running")
        return (
            <StatusTile tone={MARK_STATE_TONE[state]} state={state} hasSubject={source !== undefined || image !== undefined} label={ariaLabel} size={props.size ?? "row"}>
                {image !== undefined ? <TileImageFace image={image} /> : isEmpty ? null : isWarning ? <TablerExclamationMark aria-hidden="true" className="starci-core-status-glyph" data-grammar-status-glyph="waiting" /> : source === undefined ? <StatusGlyph kind={state} /> : <Icon source={source} usage="row" />}
            </StatusTile>
        )
    }
    return <IdentityTile {...props} />
}

/** The subject's picture inside its tile: round, covering, inset so the plate shows round it as a ring (the stylesheet sizes it). */
const TileImageFace = ({ image }: { readonly image: TileImage }) => (
    <img className="starci-core-icon-tile-image" src={image.src} alt={image.alt} draggable={false} />
)

const IdentityTile = ({
    source,
    image,
    artwork,
    ariaLabel,
    tone: ownTone = "neutral",
    isLoading = false,
    state,
    activity,
    step,
    progress,
    size: ownSize,
}: IconTileProps) => {
    const stepHostSize = useContext(StepHostContext)
    const size: IconTileSize = ownSize ?? "row"
    const stepSize: IconTileSize = ownSize ?? stepHostSize ?? "item"
    // a loading status mark keeps the 40px plate in the state's tone; its glyph is not drawn
    const look = activity === undefined ? undefined : TILE_ACTIVITY_LOOK[activity]
    const slot = state === undefined && look === undefined && isToneSlot(ownTone) ? ownTone : undefined
    // A step's progress picks its plate: the current step is info (the running tone), a step not reached yet the neutral outline.
    const stepTone = progress === "current" ? MARK_STATE_TONE.running : progress === "todo" ? "neutral" : undefined
    const tone: string = state !== undefined ? MARK_STATE_TONE[state] : look !== undefined ? look.tone : stepTone !== undefined ? stepTone : slot !== undefined ? "slot" : (ownTone as IconTileTone)
    const showsArtwork = !isLoading && artwork != null
    const custom = useCustomTone(tone, SLOT_AND_BUILT_IN_TONES)
    const markerHost = useMarkerHost()
    const inDiagram = useInDiagramChip()
    const toneRule = isLoading || showsArtwork ? undefined : (TONE_CONTRACT as Record<string, string | undefined>)[tone]
    const number = step === undefined ? undefined : stepNumber(step)
    // A step tile is one image to a screen reader: its name, never the bare numeral (a loading tile is hidden, as every tile is).
    const named = number === undefined || isLoading ? {} : { role: "img", "aria-label": ariaLabel ?? `Step ${String(number)}` }
    return (
        <span
            ref={custom.ref}
            {...custom.attrs}
            {...(slot === undefined ? {} : { style: toneSlotStyle(slot) })}
            data-tier="leaf"
            data-component="IconTile"
            data-tone={tone}
            {...named}
            {...(number === undefined ? {} : { "data-grammar-step": String(number) })}
            {...(number === undefined || progress === undefined ? {} : { "data-grammar-step-progress": progress })}
            {...(look === undefined ? {} : { "data-grammar-activity": activity, "data-grammar-emphasis": look.emphasis, "data-grammar-motion": look.motion, "data-grammar-dimmed": look.isDimmed ? "true" : "false" })}
            data-size={number !== undefined ? stepSize : state === undefined ? size : size === "item" ? "item" : "row"}
            {...(markerHost === false ? {} : { "data-grammar-in-marker": "", "data-grammar-marker-host": markerHost })}
            {...(inDiagram ? { "data-grammar-in-diagram": "" } : {})}
            data-artwork={showsArtwork ? "true" : "false"}
            {...(image === undefined ? {} : { "data-grammar-tile-image": "true" })}
            data-loading={isLoading ? "true" : "false"}
            aria-hidden={isLoading || undefined}
            data-contract={[look === undefined ? "OVERFLOW-2" : undefined, toneRule].filter(Boolean).join(" ")}
            className={cn("starci-core-icon-tile", isLoading ? SKELETON_CLASS_NAME : undefined)}
        >
            {isLoading ? null : showsArtwork ? artwork : image !== undefined ? <TileImageFace image={image} /> : number !== undefined ? (
                <span className="starci-core-icon-tile-step" aria-hidden="true">{number}</span>
            ) : source === undefined ? null : (
                <Icon source={source} usage={size === "head" ? "head" : "row"} {...(ariaLabel === undefined ? {} : { ariaLabel })} />
            )}
        </span>
    )
}
