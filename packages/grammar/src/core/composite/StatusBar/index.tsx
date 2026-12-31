"use client"

import type { ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One fact of the status bar (a word count, "Đã lưu", a sync state); with `onPress` it is a quiet button. */
export type StatusBarItem = {
    readonly id: string
    /** Drawn as given, at the caption size: words, a glyph and words. */
    readonly content: ReactNode
    /** `danger` a failure (the save failed), `success` a settled good fact (saved); `neutral` (default) the muted caption colour. */
    readonly tone?: "neutral" | "danger" | "success"
    /** Makes the item a button (open the sync log, retry the save). */
    readonly onPress?: () => void
    /** The button's accessible name when its content is a glyph alone. */
    readonly label?: string
}

export type StatusBarProps = NoChildren & {
    /** The facts at the start of the bar. */
    readonly start?: readonly StatusBarItem[]
    /** The facts at the end of the bar. */
    readonly end?: readonly StatusBarItem[]
    /** The bar's accessible name ("Trạng thái"). */
    readonly label?: string
}

const StatusItem = ({ item }: { readonly item: StatusBarItem }) => {
    const tone = item.tone ?? "neutral"
    if (item.onPress === undefined) {
        return (
            <li className="starci-core-status-bar-item" data-tone={tone}>
                {item.content}
            </li>
        )
    }
    return (
        <li className="starci-core-status-bar-cell">
            <AriaButton className="starci-core-status-bar-item" data-tone={tone} data-pressable="true" onPress={item.onPress} {...(item.label === undefined ? {} : { "aria-label": item.label })}>
                {item.content}
            </AriaButton>
        </li>
    )
}

/**
 * Use when a vault states small facts at its foot (`status` of `VaultFrame`); not for news of an act: `Toast`.
 *
 * COMPOSITE - `StatusBar` (0.64.43): the thin bar at the foot of a vault (`VaultFrame` slot `status`): small facts about the open note and the
 * vault at the caption size, one group at the start and one at the end, each fact muted, in the danger tone for a failure or the success
 * tone for a settled good fact; a fact with `onPress` is a quiet button. A polite live region, so a fact that changes ("Đã lưu") is read.
 */
export const StatusBar = withRegionInert(({ start = [], end = [], label = "Status" }: StatusBarProps) => (
    <div className="starci-core-status-bar" data-tier="composite" data-component="StatusBar" role="status" aria-live="polite" aria-label={label}>
        <ul className="starci-core-status-bar-group">
            {start.map((item) => (
                <StatusItem key={item.id} item={item} />
            ))}
        </ul>
        <ul className="starci-core-status-bar-group" data-grammar-status-group="end">
            {end.map((item) => (
                <StatusItem key={item.id} item={item} />
            ))}
        </ul>
    </div>
))
