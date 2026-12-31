"use client"

import { AgentName } from "../../leaf/AgentName/index.js"
import { Description as HeroDescription, Header as HeroHeader, Label as HeroLabel, ListBox as HeroListBox, Separator as HeroSeparator, type Selection } from "@heroui/react"
import { selectionTick } from "../../selectionTick.js"
import type { ComponentPropsWithRef, ReactNode } from "react"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { usePaneContext } from "../../paneContext.js"
import { useSurfaceNesting } from "../../surfaceContext.js"
import type { ItemDescriptionLines } from "../../collectionItem.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { useIsLoading } from "../../regionScope.js"
import { usePaneHost } from "../../paneContext.js"
import type { NoChildren } from "../../tier.js"

/** The leading identity slot is 32, 40 or 48px; HeroUI retains the row's own padding and radius. */
export type ListBoxSize = "sm" | "md" | "lg"

/** The fields every item has, selectable or a link. */
type ListBoxItemFields = {
    readonly id: string
    /** The row's title, its accessible name and its typeahead text. */
    readonly label: string
    /** The row names an AI agent (a member of the members pane): a small neutral "AI" Chip follows the label (`AgentName`). Not part of the accessible name or the typeahead text. */
    readonly isAgent?: boolean
    /** The Chip's word in the app's language; "AI" when omitted. Only with `isAgent`. */
    readonly agentLabel?: string
    /**
     * An optional decorative glyph in the title line, inside HeroUI's `Label` before `label`.
     * It sits on the text baseline in the shared leading wrapper, is `aria-hidden` and never
     * joins the name; a glyph that carries meaning belongs in `label` or `description`.
     */
    readonly labelLeading?: ReactNode
    readonly description?: ReactNode
    /** Preview lines before ellipsis; overrides the list's `descriptionLines` for this row. */
    readonly descriptionLines?: ItemDescriptionLines
    /** Unread copy uses the family's strong weight for both label and description. */
    readonly emphasis?: "unread"
    /**
     * Decorative identity content centred in the fixed slot for this item's size. A group room passes an
     * `AvatarGroup layout="grid"` (`md` 40px, the round-mark size of a list lead), centred in the slot.
     */
    readonly leading?: ReactNode
    /** Overrides the list's leading slot size for this item. */
    readonly size?: ListBoxSize
    readonly trailing?: ReactNode
    /** The short fact at the end of the title line (a time, a count): muted, one line, never shrunk. */
    readonly meta?: ReactNode
    /** Marks under the description, in one wrapping row (a status `Badge`, a channel `Badge`). */
    readonly footer?: ReactNode
    readonly isDisabled?: boolean
}

/** A row that is chosen, or that acts through the list's `onAction`. It has no address. */
export type ListBoxItem = ListBoxItemFields & { readonly href?: never }

/**
 * A row that goes to an address: a real anchor (`<a role="option">`) that opens `href` through the app's `GrammarRoot` router (client navigation) and in a new tab on a
 * modifier or middle click, with copy-link, Enter on the focused item and the focus ring; `onAction` runs alongside. A list that selects takes none: a row is chosen or it
 * leads somewhere, never both.
 */
export type ListBoxLink = ListBoxItemFields & { readonly href: string }

/** A named section whose caption and option content share an edge. Item ids are unique across sections. */
export type ListBoxSection<Row = ListBoxItem> = {
    readonly id: string
    readonly label: string
    readonly items: ReadonlyArray<Row>
}

type ListBoxRow = ListBoxItem | ListBoxLink

type ListBoxContent<Row> =
    | { readonly items: ReadonlyArray<Row>; readonly sections?: never }
    | { readonly items?: never; readonly sections: ReadonlyArray<ListBoxSection<Row>> }

type ListBoxSelecting = ListBoxContent<ListBoxItem> & {
    /** `single` is what a list without links does by itself. */
    readonly selectionMode?: "single" | "multiple"
    readonly selectedIds?: ReadonlyArray<string>
    readonly defaultSelectedIds?: ReadonlyArray<string>
    readonly onSelectionChange?: (ids: ReadonlyArray<string>) => void
}

type ListBoxActing = ListBoxContent<ListBoxRow> & {
    /** `none` makes an actionable (not selectable) list; rows then only fire `onAction`, or open their `href`. It is what a list with a link in it does by itself. */
    readonly selectionMode?: "none"
    readonly selectedIds?: never
    readonly defaultSelectedIds?: never
    readonly onSelectionChange?: never
}

/**
 * Skeleton rows for a loading list. They sit directly inside the busy listbox (an `aria-busy` listbox may be empty), NOT in
 * `renderEmptyState`: the vendor wraps that in an unnamed `role="option"`, and these rows are `aria-hidden`, so it would be a nameless option.
 */
const loadingSkeleton = (items: ReadonlyArray<ListBoxRow>, size: ListBoxSize) => (
    <div className="starci-core-list-box-skeleton" data-grammar-list-skeleton="true">
        {(items.length > 0 ? items : Array.from({ length: LOADING_ROWS }, (_, index): ListBoxRow => ({ id: String(index), label: " ", description: " " }))).map((item) => (
            <div key={item.id} aria-hidden="true" className="starci-core-list-box-skeleton-option" data-grammar-skeleton="true" data-grammar-list-size={item.size ?? size}>
                {item.leading === undefined ? null : <span data-grammar-list-leading="true"><Skeleton shape="circle" size={(item.size ?? size) === "sm" ? "sm" : "md"} /></span>}
                <span data-grammar-list-copy="true">
                    <span className="starci-core-list-box-label"><Skeleton shape="text" /></span>
                    {item.description === undefined ? null : <span className="starci-core-list-box-description"><Skeleton shape="text" lines={item.descriptionLines === 2 || item.descriptionLines === 3 ? item.descriptionLines : 1} /></span>}
                </span>
                {item.trailing === undefined ? null : <span className="starci-core-list-box-skeleton-trailing" data-grammar-list-trailing="true"><Skeleton shape="rect" /></span>}
            </div>
        ))}
    </div>
)

export type ListBoxProps = NoChildren & (ListBoxSelecting | ListBoxActing) & {
    /** Names the list, e.g. "Members". */
    readonly label: string
    /** The panel list box shares the field and tabs edge; its content keeps HeroUI's list and item padding. */
    readonly inset?: "default" | "panel"
    /** Description lines for every row: `wrap` (default) shows the whole text over as many lines as it needs; 1, 2 or 3 clamp with an ellipsis. */
    readonly descriptionLines?: ItemDescriptionLines
    /** The leading slot size shared by rows (default md, 40px); a row may override it. */
    readonly size?: ListBoxSize
    readonly onAction?: (id: string) => void
    /**
     * The vendor selection indicator (the check at the end of a selected row). `check` (default) keeps HeroUI's anatomy; `none`
     * omits `ListBox.ItemIndicator` for a list whose selected row already reads from its fill (a conversation list), so the
     * row shows the fill and no check. Selection, `aria-selected` and keyboard behaviour are unchanged.
     */
    readonly selectionIndicator?: "check" | "none"
    readonly emptyContent?: ReactNode
    /**
     * The first read has no data yet. The list draws one skeleton option per item it was given, each with the
     * leading mark, description lines and trailing node that item has (the block's same-shape placeholder), or a default few when
     * it has none, inside the same named list, which is `aria-busy`. A refresh that has data is not loading. Loading comes first,
     * then `error`, then `emptyContent`.
     */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the options, as `emptyContent` does. */
    readonly error?: ErrorData
}

/**
 * A list of selectable or actionable rows (`role="listbox"`). Arrow keys, Home/End and typeahead
 * move between rows; Space/Enter select. A row is HeroUI's own item: its `Label` (with a `Description` under it), then the vendor
 * selection indicator at the end of the row; the selected row carries the vendor `aria-selected`.
 * Use when rows are selected or acted on as a list of choices; not for rows that are a page's records: `Section kind="list"`.
 */
export const ListBox = ({
    label,
    items = [],
    sections,
    inset,
    size = "md",
    descriptionLines = "wrap",
    selectionMode: selectionModeProp,
    selectedIds,
    defaultSelectedIds,
    onSelectionChange,
    onAction,
    selectionIndicator = "check",
    emptyContent,
    isLoading: ownLoading,
    error,
}: ListBoxProps) => {
    const isLoading = useIsLoading(ownLoading)
    const nested = useSurfaceNesting()
    const inPane = usePaneContext() !== undefined
    const resolvedInset = inset ?? (nested || inPane ? "panel" : "default")
    const allItems: ReadonlyArray<ListBoxRow> = sections === undefined ? items : sections.flatMap((section) => section.items)
    const selectionMode = selectionModeProp ?? (allItems.some((item) => item.href !== undefined) ? "none" : "single")
    const renderLabel = (item: ListBoxRow) => (
        <HeroLabel data-grammar-item-label="true">
            {item.labelLeading === undefined ? null : (
                <><span aria-hidden="true" data-grammar-list-leading="label">{item.labelLeading}</span>{" "}</>
            )}
            <AgentName isAgent={item.isAgent === true} {...(item.agentLabel === undefined ? {} : { agentLabel: item.agentLabel })} name={item.label} />
        </HeroLabel>
    )
    const renderDescription = (item: ListBoxRow) => item.description === undefined ? null : (
        <HeroDescription data-grammar-item-description="true" data-grammar-description-lines={item.descriptionLines ?? descriptionLines}>{item.description}</HeroDescription>
    )
    const trailingOf = (item: ListBoxRow) => item.trailing === undefined ? null : <span data-grammar-list-trailing="true">{item.trailing}</span>
    /** A talk: the time ends the name's line and the count the last message's, so the words take the whole width between. */
    const isTrailingUnderMeta = (item: ListBoxRow) => item.meta !== undefined && item.description !== undefined && item.trailing !== undefined
    const inPalette = usePaneHost() === "command-palette"
    const renderItem = (item: ListBoxRow) => (
        <HeroListBox.Item
            key={item.id}
            id={item.id}
            aria-label={item.label}
            className="starci-core-list-box-item"
            data-grammar-list-item="true"
            data-grammar-list-size={item.size ?? size}
            data-grammar-list-emphasis={item.emphasis}
            {...(selectionMode === "none" || selectionIndicator === "none" ? {} : { "data-grammar-list-ticked": "true" })}
            {...(inPalette ? { "data-grammar-in-palette": "true" } : {})}
            textValue={item.label}
            {...(item.href === undefined || selectionMode !== "none" ? {} : { href: item.href, "data-grammar-list-link": "true" })}
            {...(item.isDisabled === undefined ? {} : { isDisabled: item.isDisabled })}
        >
            <>
            {item.leading === undefined ? null : <span aria-hidden="true" data-grammar-list-leading="true">{item.leading}</span>}
            {item.description === undefined && item.footer === undefined && item.meta === undefined ? renderLabel(item) : (
                <div data-grammar-list-copy="true">
                    {item.meta === undefined ? renderLabel(item) : (
                        <div data-grammar-list-head="true">{renderLabel(item)}<span data-grammar-list-meta="true">{item.meta}</span></div>
                    )}
                    {isTrailingUnderMeta(item) ? <div data-grammar-list-head="true">{renderDescription(item)}{trailingOf(item)}</div> : renderDescription(item)}
                    {item.footer === undefined ? null : <div data-grammar-list-footer="true">{item.footer}</div>}
                </div>
            )}
            {isTrailingUnderMeta(item) ? null : trailingOf(item)}
            {selectionMode === "none" || selectionIndicator === "none" ? null : <HeroListBox.ItemIndicator>{selectionTick}</HeroListBox.ItemIndicator>}
            </>
        </HeroListBox.Item>
    )
    return (
    <HeroListBox
        aria-label={label}
        className="starci-core-list-box"
        data-component="ListBox"
        data-tier="branch"
        data-loading={String(isLoading)}
        {...(isLoading ? { render: (domProps: ComponentPropsWithRef<"div">) => <div {...domProps} aria-busy="true" inert tabIndex={-1}>{loadingSkeleton(allItems, size)}</div> } : {})}
        data-grammar-list-inset={resolvedInset}
        {...(inPane && resolvedInset === "panel" ? { style: { paddingInline: 0 } } : {})}
        data-grammar-list-size={size}
        data-grammar-list-selection={selectionMode}
        selectionMode={selectionMode}
        {...(selectedIds === undefined ? {} : { selectedKeys: new Set(selectedIds) })}
        {...(defaultSelectedIds === undefined ? {} : { defaultSelectedKeys: new Set(defaultSelectedIds) })}
        {...(onSelectionChange === undefined ? {} : {
            onSelectionChange: (selection: Selection) => onSelectionChange(selection === "all" ? allItems.map((item) => item.id) : [...selection].map(String)),
        })}
        {...(onAction === undefined ? {} : { onAction: (key: string | number) => onAction(String(key)) })}
        {...(isLoading
            ? {}
            : error !== undefined ? { renderEmptyState: () => <div className="starci-core-list-box-empty" data-grammar-list-error="true"><ErrorView error={error} /></div> }
            : emptyContent === undefined ? {} : { renderEmptyState: () => <div className="starci-core-list-box-empty" data-grammar-list-empty="true">{emptyContent}</div> })}
    >
        {isLoading ? [] : error !== undefined ? [] : sections === undefined ? items.map(renderItem) : sections.flatMap((section, index) => {
            const sectionElement = <HeroListBox.Section key={section.id} id={`${section.id}-section`} aria-label={section.label}>
                <HeroHeader data-grammar-list-section-header="true">{section.label}</HeroHeader>
                {section.items.map(renderItem)}
            </HeroListBox.Section>
            return index === 0 ? [sectionElement] : [<HeroSeparator key={`separator-${index}`} />, sectionElement]
        })}
    </HeroListBox>
    )
}
