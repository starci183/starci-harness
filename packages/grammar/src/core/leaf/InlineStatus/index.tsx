"use client"

import type { ReactNode } from "react"
import type { MarkState } from "../../statusMark.js"
import { Skeleton } from "../Skeleton/index.js"
import { useIsLoading } from "../../regionScope.js"
import { useChipHost } from "../../hostContexts.js"
import { useOnEdge } from "../../edgeSlotContext.js"
import type { NoChildren } from "../../tier.js"
import { MARK_STATE_ACTIVITY, TILE_ACTIVITY_LOOK, type TileActivity, type TileActivityTone } from "../IconTile/index.js"
import {
    HeroArrowPath,
    HeroCheckCircle,
    HeroClock,
    HeroEllipsisHorizontalCircle,
    HeroMinusCircle,
    HeroNoSymbol,
    HeroPauseCircle,
    HeroQuestionMarkCircle,
    HeroStopCircle,
    HeroXCircle,
    type HeroGlyph,
} from "../Icon/heroicons.js"

/**
 * What an inline status may say: a step-mark state (`done`, `running`, `waiting`, `error`, `skipped`, `notRun`, kept for every caller written
 * before 0.64.19) or a run state of the subject tile (`TileActivity`: `inProgress`, `needsYou`, `ask`, `pending`, `expired`, `stopped`, `idle` and the shared three).
 */
export type InlineStatusState = MarkState | TileActivity

/** The run state an inline status draws: a step-mark state maps through `MARK_STATE_ACTIVITY`, so a tile, its chip and its mark always agree. */
export const inlineActivityOf = (state: InlineStatusState): TileActivity => (state in MARK_STATE_ACTIVITY ? MARK_STATE_ACTIVITY[state as MarkState] : (state as TileActivity))

/**
 * The glyph of each run state (owner 2026-11-30, Heroicons outline): the same states as the subject tile, so tile, chip and mark agree. Running
 * is the arrow-path, turning (still under reduced motion); every other glyph stands still.
 */
export const RUN_STATE_GLYPH: Readonly<Record<TileActivity, HeroGlyph>> = {
    error: HeroXCircle,
    done: HeroCheckCircle,
    running: HeroArrowPath,
    inProgress: HeroEllipsisHorizontalCircle,
    needsYou: HeroClock,
    pending: HeroPauseCircle,
    expired: HeroNoSymbol,
    stopped: HeroStopCircle,
    ask: HeroQuestionMarkCircle,
    idle: HeroMinusCircle,
}

export type InlineStatusProps = NoChildren & {
    readonly state: InlineStatusState
    /** The state in words, in the app's language ("Đã xong", "Đang chạy"). Required: a status is never a bare glyph. */
    readonly label: string
    /** What trails the words: a time or a short fact ("2 phút trước"). */
    readonly meta?: ReactNode
    /** Unresolved status (knowledge STATE-8): the glyph and the words as one short skeleton line. */
    readonly isLoading?: boolean
}

/**
 * LEAF - `InlineStatus`: (A) of the status-mark rule. A Heroicons outline glyph (0.64.19, owner 2026-11-30: the 1em circles read far too small):
 * 16px beside its words, 20px inside a list row; never a hand-drawn dot. Glyph and words are the run state's 800 ink (`TILE_ACTIVITY_LOOK`
 * tone, the soft foreground) on NO plate: x-circle error, check-circle done, arrow-path turning while running, ellipsis-circle for a person under way, clock needs you, pause-circle
 * pending, no-symbol expired, stop-circle stopped, question-mark-circle ask, minus-circle at rest (neutral grey). For a status word in a row or a
 * cell, a legend, a graph edge label, and the status that trails a (B) or (C) tile in a row: glyph, then words, then time.
 * Contract: TRUTH-1 (the words state the fact), A11Y-2 (the glyph is decorative).
 */
export const InlineStatus = ({ state, label, meta, isLoading: ownLoading }: InlineStatusProps) => {
    const isLoading = useIsLoading(ownLoading)
    const chipHost = useChipHost()
    const onEdge = useOnEdge()
    if (isLoading) {
        return <span className="starci-core-inline-status" data-component="InlineStatus" data-tier="leaf" data-loading="true" data-grammar-in-chip={chipHost?.host} data-grammar-chip-tone={chipHost?.tone} aria-hidden="true"><Skeleton shape="text" /></span>
    }
    const activity = inlineActivityOf(state)
    const tone: TileActivityTone = TILE_ACTIVITY_LOOK[activity].tone
    const Glyph = RUN_STATE_GLYPH[activity]
    return (
        <span className="starci-core-inline-status" data-component="InlineStatus" data-tier="leaf" data-tone={tone} data-grammar-mark-state={state} data-grammar-activity={activity} data-grammar-in-chip={chipHost?.host} data-grammar-chip-tone={chipHost?.tone} data-grammar-on-edge={onEdge ? "true" : undefined} data-contract="TRUTH-1 A11Y-2">
            <Glyph aria-hidden="true" className={activity === "running" ? "starci-core-inline-status-glyph starci-core-status-spin" : "starci-core-inline-status-glyph"} data-grammar-status-glyph={activity} />
            <span className="starci-core-inline-status-label">{label}</span>
            {meta === undefined ? null : <span className="starci-core-inline-status-meta">{meta}</span>}
        </span>
    )
}
