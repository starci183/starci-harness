"use client"

import type { ReactNode } from "react"
import { assertPresentationState, type PresentationState } from "../../../common/state.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"
import { StatusTile, type MarkState } from "../../statusMark.js"
import { MarkerContext } from "../../markerContext.js"
import { HeroCheck, HeroXMark } from "../../leaf/Icon/heroicons.js"

export type TimelineItem = {
    readonly id: string
    readonly title: ReactNode
    /** A machine-readable instant for `<time dateTime>`; `timeLabel` is what the reader sees. */
    readonly dateTime?: string
    readonly timeLabel?: ReactNode
    readonly description?: ReactNode
    /**
     * The entry's outcome as a presentation state. Without `status` it gives the mark (`timelineMarkState`): affirmative done, negative error,
     * cautionary waiting, pending running, unavailable skipped, neutral and informative done (running when `isCurrent`).
     */
    readonly state?: PresentationState
    /**
     * The step's status (0.64.64, owner 2026-12-10, the step-progress design): ONE round 20 tile per step, never a ring inside a tile. `done` the
     * success soft plate with a small check; `running` a small warning (amber) dot with a thin warning arc turning round it (still under reduced
     * motion); `waiting`, `skipped` and `notRun` a small grey dot only, no plate and no ring, the title muted; `error` the danger soft plate with a
     * small x. The `title` names the step; the meta line under it (time, duration or detail) never repeats the status in words.
     */
    readonly status?: MarkState
    /** The entry the reader is at now (`aria-current="step"`). */
    readonly isCurrent?: boolean
    /**
     * The entry needs the reader (a failed step, a pending approval): the whole row takes a tone background, not just
     * the marker. The tone follows `state` (negative danger, affirmative success, informative accent, otherwise warning).
     */
    readonly isAttention?: boolean
}

export type TimelineProps = NoChildren & {
    /** Names the list, e.g. "Order history". */
    readonly label: string
    readonly items: ReadonlyArray<TimelineItem>
    /**
     * The first read has no data yet (knowledge STATE-8). The list draws one skeleton entry per item it was given (a static marker,
     * a title line, and a time and a description line where that item has them), or a default few when it has none, in the same
     * named list, which is `aria-busy`. A refresh that has data is not loading. Loading comes first, then `error`.
     */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the entries. */
    readonly error?: ErrorData
}

/** The mark state of an entry: its `status`, else what its presentation state says (`isCurrent` makes a neutral or informative entry running). */
export const timelineMarkState = (item: Pick<TimelineItem, "state" | "status" | "isCurrent">): MarkState => {
    if (item.status !== undefined) return item.status
    switch (item.state ?? "neutral") {
        case "affirmative": return "done"
        case "negative": return "error"
        case "cautionary": return "waiting"
        case "pending": return "running"
        case "unavailable": return "skipped"
        default: return item.isCurrent === true ? "running" : "done"
    }
}

/** The tone of a step's plate: success done, warning running (owner 2026-12-10: "khi đang cài màu vàng là được"), danger error; the rest is a grey dot. */
const TIMELINE_TONE: Readonly<Record<MarkState, "success" | "warning" | "danger" | "neutral">> = {
    done: "success", running: "warning", error: "danger", waiting: "neutral", skipped: "neutral", notRun: "neutral",
}

/** One step's mark: the round 20 tile, a check or an x on a soft plate, the turning amber dot, or a grey dot alone. Decorative: the words say the state. */
const TimelineMark = ({ mark }: { readonly mark: MarkState }) => (
    <StatusTile tone={TIMELINE_TONE[mark]} state={mark} size="item">
        {mark === "done" ? <HeroCheck aria-hidden="true" className="starci-core-status-glyph" data-grammar-status-glyph="done" />
            : mark === "error" ? <HeroXMark aria-hidden="true" className="starci-core-status-glyph" data-grammar-status-glyph="error" />
            : <span aria-hidden="true" className="starci-core-icon-tile-dot" data-grammar-status-glyph={mark} />}
    </StatusTile>
)

const DEFAULT_ENTRIES: ReadonlyArray<TimelineItem> = Array.from({ length: LOADING_ROWS }, (_, index) => ({ id: String(index), title: " ", timeLabel: " ", description: " " }))

/**
 * An ordered history of events. Each entry exposes `data-grammar-timeline-state` from the Common
 * presentation states and `data-grammar-current`; the connector line is drawn by the stylesheet.
 * Each marker is one round 20 tile (0.64.64, the step-progress design): a check, an x, the turning amber dot or a grey dot; the 2px connector
 * under a done step is the success tone, under any other the separator. The title names the step; one muted meta line follows it.
 * Contract: list HIERARCHY-3, entry STATE-1 TRUTH-1 (closed presentation states, neutral default), marker A11Y-2.
 */
export const Timeline = ({ label, items, isLoading: ownLoading, error }: TimelineProps) => {
    const isLoading = useIsLoading(ownLoading)
    if (!isLoading && error !== undefined) {
        return <div aria-label={label} role="group" className="starci-core-timeline" data-component="Timeline" data-contract="HIERARCHY-3" data-tier="composite" data-grammar-timeline-error="true"><ErrorView error={error} /></div>
    }
    return (
    <ol
        aria-label={label}
        data-loading={String(isLoading)}
        {...(isLoading ? { "aria-busy": true } : {})}
        className="starci-core-timeline"
        data-component="Timeline"
        data-contract="HIERARCHY-3"
        data-tier="composite"
    >
        {isLoading ? (items.length > 0 ? items : DEFAULT_ENTRIES).map((entry) => (
            <li key={entry.id} aria-hidden="true" className="starci-core-timeline-item" data-contract="STATE-1 STATE-8" data-grammar-timeline-state="neutral" data-grammar-current="false" data-grammar-skeleton="true">
                <span aria-hidden="true" className="starci-core-timeline-marker starci-core-timeline-skeleton-marker" data-grammar-timeline-marker="true"><Skeleton shape="circle" size="sm" /></span>
                <div className="starci-core-timeline-copy">
                    <div className="starci-core-timeline-title"><Skeleton shape="text" /></div>
                    {entry.timeLabel === undefined ? null : <span className="starci-core-timeline-time"><Skeleton shape="text" /></span>}
                    {entry.description === undefined ? null : <div className="starci-core-timeline-description"><Skeleton shape="text" /></div>}
                </div>
            </li>
        )) : items.map((item) => {
            const state = item.state ?? "neutral"
            assertPresentationState(state)
            const mark = timelineMarkState(item)
            return (
                <li
                    key={item.id}
                    aria-current={item.isCurrent ? "step" : undefined}
                    className="starci-core-timeline-item"
                    data-contract="STATE-1 TRUTH-1"
                    data-grammar-timeline-state={state}
                    data-grammar-current={item.isCurrent ? "true" : "false"}
                    data-grammar-attention={item.isAttention ? "true" : undefined}
                    data-grammar-mark-state={mark}
                >
                    <span aria-hidden="true" className="starci-core-timeline-marker" data-contract="A11Y-2" data-grammar-timeline-marker="true">
                        <MarkerContext.Provider value="timeline">
                            <TimelineMark mark={mark} />
                        </MarkerContext.Provider>
                    </span>
                    <div className="starci-core-timeline-copy">
                        <p className="starci-core-timeline-title">{item.title}</p>
                        {item.timeLabel === undefined && item.description === undefined ? null : (
                            <div className="starci-core-timeline-meta" data-grammar-timeline-meta="true">
                                {item.timeLabel === undefined ? null : (
                                    <time className="starci-core-timeline-time" {...(item.dateTime === undefined ? {} : { dateTime: item.dateTime })}>{item.timeLabel}</time>
                                )}
                                {item.description === undefined ? null : <span className="starci-core-timeline-description">{item.description}</span>}
                            </div>
                        )}
                    </div>
                </li>
            )
        })}
    </ol>
    )
}
