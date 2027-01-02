"use client"

import type { ReactNode } from "react"
import { assertPresentationState, type PresentationState } from "../../../common/state.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"
import type { MarkState } from "../../statusMark.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { MarkerContext } from "../../markerContext.js"
import { stepLine } from "../../stepLine.js"

export type TimelineItem = {
    readonly id: string
    readonly title: ReactNode
    /** A machine-readable instant for `<time dateTime>`; `timeLabel` is what the reader sees. */
    readonly dateTime?: string
    readonly timeLabel?: ReactNode
    readonly description?: ReactNode
    /**
     * The entry's outcome as a presentation state. Without `status` it gives the mark (`timelineMarkState`): affirmative done, negative error,
     * cautionary waiting, pending running, unavailable skipped, neutral and informative done (running when `isCurrent`). An entry that gives neither
     * claims nothing: the small grey dot and the grey line, its title in full ink (an ordinary ordered list, a history of events).
     */
    readonly state?: PresentationState
    /**
     * The step's status (the step-progress design): ONE round 20 tile per step, never a ring inside a tile. `done` the
     * success soft plate with a small check; `running` a small dot with a thin arc turning round it in the running tone (info) (still under reduced
     * motion); `waiting` the step that comes next, an empty dashed circle in Core; `skipped` and `notRun` a small grey dot only, no plate and no ring, the title muted; `error` the danger soft plate with a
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
    /** The whole entry opens what it tells (a run, a step's result): its title is the one control and names it, so it takes no link or button in `title`. */
    readonly onPress?: () => void
}

export type TimelineProps = NoChildren & {
    /** Names the list, e.g. "Order history". */
    readonly label: string
    readonly items: ReadonlyArray<TimelineItem>
    /**
     * The first read has no data yet. The list draws one skeleton entry per item it was given (a static marker,
     * a title line, and a time and a description line where that item has them), or a default few when it has none, in the same
     * named list, which is `aria-busy`. A refresh that has data is not loading. Loading comes first, then `error`.
     */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the entries. */
    readonly error?: ErrorData
}

/** An entry that says no outcome: no `status`, no `state`, and not the one the reader is at. */
const isPlainEntry = (item: Pick<TimelineItem, "state" | "status" | "isCurrent">): boolean => item.status === undefined && item.state === undefined && item.isCurrent !== true

/** The mark state of an entry: its `status`, else what its presentation state says (`isCurrent` makes a neutral or informative entry running); with neither, the grey dot. */
export const timelineMarkState = (item: Pick<TimelineItem, "state" | "status" | "isCurrent">): MarkState => {
    if (item.status !== undefined) return item.status
    if (isPlainEntry(item)) return "notRun"
    switch (item.state ?? "neutral") {
        case "affirmative": return "done"
        case "negative": return "error"
        case "cautionary": return "waiting"
        case "pending": return "running"
        case "unavailable": return "skipped"
        default: return item.isCurrent === true ? "running" : "done"
    }
}

/** One step's mark: composes IconTile inside MarkerContext(timeline) (A13-02). Decorative: the words say the state. */
const TimelineMark = ({ mark }: { readonly mark: MarkState }) => <IconTile state={mark} size="item" />

const DEFAULT_ENTRIES: ReadonlyArray<TimelineItem> = Array.from({ length: LOADING_ROWS }, (_, index) => ({ id: String(index), title: " ", timeLabel: " ", description: " " }))

/**
 * Use when events happened in order, or one run's steps have results; not when entries last from a start to an end: `ScheduleGrid`, or branch: `FlowGraph`.
 *
 * An ordered history of events. Each entry exposes `data-grammar-timeline-state` from the Common
 * presentation states and `data-grammar-current`; the connector line is the one `Stepper` has too (`stepLine`).
 * Each marker is one round 20 tile (the step-progress design): a check, an x, the turning info dot or a grey dot; the 2px line
 * under a done step is green, under a failed one red, under any other grey. The title names the step; one muted meta line follows it.
 */
export const Timeline = ({ label, items, isLoading: ownLoading, error }: TimelineProps) => {
    const isLoading = useIsLoading(ownLoading)
    if (!isLoading && error !== undefined) {
        return <div aria-label={label} role="group" className="starci-core-timeline" data-component="Timeline" data-tier="composite" data-grammar-timeline-error="true"><ErrorView error={error} /></div>
    }
    return (
    <ol
        aria-label={label}
        data-loading={String(isLoading)}
        {...(isLoading ? { "aria-busy": true } : {})}
        className="starci-core-timeline"
        data-component="Timeline"
        data-tier="composite"
    >
        {isLoading ? (items.length > 0 ? items : DEFAULT_ENTRIES).map((entry) => (
            <li key={entry.id} aria-hidden="true" className="starci-core-timeline-item" {...stepLine("notRun")} data-grammar-timeline-state="neutral" data-grammar-current="false" data-grammar-skeleton="true">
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
            // The entry the reader is at, when nothing says it is running: its mark stands still.
            const isStill = item.isCurrent === true && item.status === undefined && (state === "neutral" || state === "informative")
            const isStacked = item.description !== undefined && typeof item.description !== "string" && typeof item.description !== "number"
            return (
                <li
                    key={item.id}
                    aria-current={item.isCurrent ? "step" : undefined}
                    className="starci-core-timeline-item"
                    {...stepLine(mark)}
                    data-grammar-timeline-state={state}
                    data-grammar-current={item.isCurrent ? "true" : "false"}
                    data-grammar-attention={item.isAttention ? "true" : undefined}
                    data-grammar-mark-state={mark}
                    data-grammar-timeline-still={isStill ? "true" : undefined}
                    {...(isPlainEntry(item) ? { "data-grammar-timeline-plain": "true" } : {})}
                >
                    <span aria-hidden="true" className="starci-core-timeline-marker" data-grammar-timeline-marker="true">
                        <MarkerContext.Provider value="timeline">
                            <TimelineMark mark={mark} />
                        </MarkerContext.Provider>
                    </span>
                    <div className="starci-core-timeline-copy">
                        <p className="starci-core-timeline-title">{item.onPress === undefined ? item.title : <button type="button" className="starci-core-timeline-press" onClick={item.onPress}>{item.title}</button>}</p>
                        {item.timeLabel === undefined && item.description === undefined ? null : (
                            <div className="starci-core-timeline-meta" data-grammar-timeline-meta="true" data-grammar-timeline-stacked={isStacked ? "true" : undefined}>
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
