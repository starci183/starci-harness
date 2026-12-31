"use client"

import type { ReactNode } from "react"
import type { MarkState } from "../../statusMark.js"
import { Skeleton } from "../Skeleton/index.js"
import { useIsLoading } from "../../regionScope.js"
import { useChipHost } from "../../hostContexts.js"
import { useOnEdge } from "../../edgeSlotContext.js"
import type { NoChildren } from "../../tier.js"
import { type TileActivity, type TileActivityTone } from "../IconTile/index.js"
import { MARK_STATE_ACTIVITY, TILE_ACTIVITY_LOOK } from "../IconTile/activity.js"
import { RUN_STATE_GLYPH } from "./runStateGlyph.js"

/**
 * What an inline status may say: a step-mark state (`done`, `running`, `waiting`, `error`, `skipped`, `notRun`, kept for every caller written
 * before 0.64.19) or a run state of the subject tile (`TileActivity`: `inProgress`, `needsYou`, `ask`, `pending`, `expired`, `stopped`, `idle` and the shared three).
 */
export type InlineStatusState = MarkState | TileActivity

/** The run state an inline status draws: a step-mark state maps through `MARK_STATE_ACTIVITY`, so a tile, its chip and its mark always agree. */
export const inlineActivityOf = (state: InlineStatusState): TileActivity => (state in MARK_STATE_ACTIVITY ? MARK_STATE_ACTIVITY[state as MarkState] : (state as TileActivity))

export type InlineStatusProps = NoChildren & {
    /** The state the system reports: `done` only once it has confirmed success. */
    readonly state: InlineStatusState
    /** The state in words, in the app's language ("Đã xong", "Đang chạy"). Required: a status is never a bare glyph. */
    readonly label: string
    /** What trails the words: a time or a short fact ("2 phút trước"). */
    readonly meta?: ReactNode
    /** Unresolved status: the glyph and the words as one short skeleton line. */
    readonly isLoading?: boolean
}

/**
 * LEAF - `InlineStatus`: the inline status mark. A Heroicons outline glyph (0.64.19: the 1em circles read far too small):
 * 16px beside its words, 20px inside a list row; never a hand-drawn dot. Glyph and words are the run state's 800 ink (`TILE_ACTIVITY_LOOK`
 * tone, the soft foreground) on NO plate: x-circle error, check-circle done, arrow-path turning while running, ellipsis-circle for a person under way, clock needs you, pause-circle
 * pending, no-symbol expired, stop-circle stopped, question-mark-circle ask, minus-circle at rest (neutral grey). For a status word in a row or a
 * cell, a legend, a graph edge label, and the status that trails a (B) or (C) tile in a row: glyph, then words, then time.
 * A sentence breaks its words under themselves, the glyph on the first line; the time goes on after the last word, or whole to the next line when there is no room. A place that is
 * as wide as its words (a table cell, the end of a wide row, a chip) keeps it on one line.
 * Use when a state is said in words in a row, a legend or beside a tile; not as a chip: `Badge state`.
 */
export const InlineStatus = ({ state, label, meta, isLoading: ownLoading }: InlineStatusProps) => {
    const isLoading = useIsLoading(ownLoading)
    const chipHost = useChipHost()
    const onEdge = useOnEdge()
    if (isLoading) {
        return <span className="starci-core-inline-status" data-component="InlineStatus" data-tier="leaf" data-loading="true" data-grammar-in-chip={chipHost ?? undefined} aria-hidden="true"><Skeleton shape="text" /></span>
    }
    const activity = inlineActivityOf(state)
    const tone: TileActivityTone = TILE_ACTIVITY_LOOK[activity].tone
    const Glyph = RUN_STATE_GLYPH[activity]
    return (
        <span className="starci-core-inline-status" data-component="InlineStatus" data-tier="leaf" data-tone={tone} data-grammar-mark-state={state} data-grammar-activity={activity} data-grammar-in-chip={chipHost ?? undefined} data-grammar-on-edge={onEdge ? "true" : undefined}>
            <Glyph aria-hidden="true" className={activity === "running" ? "starci-core-inline-status-glyph starci-core-status-spin" : "starci-core-inline-status-glyph"} data-grammar-status-glyph={activity} />
            <span className="starci-core-inline-status-words">
                <span className="starci-core-inline-status-label">{label}</span>
                {meta === undefined ? null : <>{" "}<span className="starci-core-inline-status-meta">{meta}</span></>}
            </span>
        </span>
    )
}
