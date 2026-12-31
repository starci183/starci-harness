"use client"

import type { ReactNode } from "react"
import { Button as AriaButton } from "react-aria-components"
import { Tooltip } from "../../branch/Tooltip/index.js"
import { Badge } from "../../leaf/Badge/index.js"
import { OverlayCountContext } from "../../overlayCountContext.js"
import { withRegionInert } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** One place or tool of the ribbon: its glyph, its name (the tooltip and the accessible name), a count and a tone. */
export type RibbonItem = {
    readonly id: string
    /** The glyph, drawn as given (an app's icon at the control size). */
    readonly icon: ReactNode
    /** The name: the tooltip after the button and its accessible name. */
    readonly label: string
    /** A count on the glyph's top end (work waiting there); 0 or none draws nothing, above 99 reads "99+". */
    readonly badge?: number
    /** `danger`: the place holds a failure (a note whose read failed): the glyph and the count in the danger tone. */
    readonly tone?: "danger"
}

export type RibbonProps = NoChildren & {
    readonly items: readonly RibbonItem[]
    /** The items at the bottom of the column (settings, help), apart from the places above. */
    readonly bottomItems?: readonly RibbonItem[]
    /** The place shown now: its button wears the selected fill and `aria-current`. */
    readonly activeId?: string | undefined
    readonly onSelect: (id: string) => void
    /** The column's accessible name ("Thanh công cụ"). */
    readonly label?: string
}

const badgeText = (badge: number | undefined): string | null => (badge === undefined || badge <= 0 ? null : badge > 99 ? "99+" : String(badge))

const RibbonButton = ({ item, isActive, onSelect }: { readonly item: RibbonItem; readonly isActive: boolean; readonly onSelect: (id: string) => void }) => {
    const count = badgeText(item.badge)
    return (
        <Tooltip
            content={item.label}
            placement="end"
            trigger={
                <AriaButton
                    className="starci-core-ribbon-button"
                    aria-label={count === null ? item.label : `${item.label} (${count})`}
                    {...(isActive ? { "aria-current": "page" as const } : {})}
                    data-active={isActive ? "true" : "false"}
                    {...(item.tone === undefined ? {} : { "data-tone": item.tone })}
                    onPress={() => onSelect(item.id)}
                >
                    <span className="starci-core-ribbon-glyph" aria-hidden="true">{item.icon}</span>
                    {count === null ? null : <OverlayCountContext.Provider value="overlay"><span className="starci-core-ribbon-badge" aria-hidden="true"><Badge kind="count" tone={item.tone === "danger" ? "danger" : "accent"}>{count}</Badge></span></OverlayCountContext.Provider>}
                </AriaButton>
            }
        />
    )
}

/**
 * Use when a vault offers its places and tools in the `ribbon` of `VaultFrame`; not for the places of an app: `Sidebar`.
 *
 * COMPOSITE - `Ribbon` (0.64.43): the narrow column of glyph buttons at the far start of a vault (`VaultFrame` slot `ribbon`): the places
 * and tools of the page (files, search, graph, a command), each a square button with its name in a tooltip after it, the current one on
 * the selected fill, a count on its top end. The `bottomItems` stand at the foot of the column. A list of buttons for assistive technology,
 * each named by its label (and its count).
 */
export const Ribbon = withRegionInert(({ items, bottomItems = [], activeId, onSelect, label = "Ribbon" }: RibbonProps) => (
    <nav className="starci-core-ribbon" data-tier="composite" data-component="Ribbon" aria-label={label}>
        <ul className="starci-core-ribbon-group">
            {items.map((item) => (
                <li key={item.id}>
                    <RibbonButton item={item} isActive={item.id === activeId} onSelect={onSelect} />
                </li>
            ))}
        </ul>
        {bottomItems.length === 0 ? null : (
            <ul className="starci-core-ribbon-group" data-grammar-ribbon-group="bottom">
                {bottomItems.map((item) => (
                    <li key={item.id}>
                        <RibbonButton item={item} isActive={item.id === activeId} onSelect={onSelect} />
                    </li>
                ))}
            </ul>
        )}
    </nav>
))
