"use client"

import { useChoiceVariant } from "../../collectionItem.js"
import { Checkbox as HeroCheckbox, Link as HeroLink, Table as HeroTable, type Selection, type SortDescriptor } from "@heroui/react"
import { selectionTick } from "../../selectionTick.js"
import { useEffect, useRef, useState, type CSSProperties, type DragEventHandler, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { HeroCheck } from "../../leaf/Icon/heroicons.js"
import { Skeleton, SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { useIsLoading } from "../../regionScope.js"
import { PaneHostContext } from "../../paneContext.js"
import type { RowEdgeTone, RowGroundTone } from "../../surfaceCardData.js"
import type { NoChildren } from "../../tier.js"
import { Stand } from "../../standingContext.js"

/** A table of this many columns or fewer fits its container (its columns shrink to their words); a wider one keeps its natural width and scrolls. */
const FIT_COLUMNS = 4

export type DataTableColumn<Row extends DataTableRow = DataTableRow> = {
    readonly id: string
    readonly label: string
    /**
     * The heading stays for assistive technology but is not drawn: an action or menu column whose meaning is plain from its
     * cells (a row's main button, its ⋯ menu). Default false.
     */
    readonly isLabelHidden?: boolean
    /** The column that names each row for assistive technology. Defaults to the first column. */
    readonly isRowHeader?: boolean
    readonly allowsSorting?: boolean
    readonly align?: "start" | "end"
    /** A column of amounts or counts: its cells and heading never wrap, read in tabular numerals and align to the end. */
    readonly isNumeric?: boolean
    /**
     * Narrow-width mode. A `low` column leaves the header below the table's `collapseBelow` width and its value joins the
     * row as stacked secondary text (its label, then its cell) under the first `high` column's content. Default `high`.
     */
    readonly priority?: "high" | "low"
    /**
     * Makes every cell of the column an editor: the render returns a Select, NumberField, TagGroup or other field for the row.
     * The editor owns its keys and focus. Arrow keys, Enter, Space and typing stay inside it, Tab moves through the cell's fields
     * and Escape returns focus to the cell. A table with an editor column leaves the grid's arrow-key cell navigation for
     * cell-to-cell Tab and arrow movement from the cell itself (React Aria's `tab` keyboard behaviour), so editors work.
     */
    readonly editor?: (row: Row) => ReactNode
    /**
     * The width of the column (0.37.3). `"fill"` takes what the other columns leave (with `minWidth`, and `truncate` for a one-line ellipsis); `"fit"` is as wide as its content and
     * never wraps; a number is a fixed width in px. Default: when no column says, the first column that is not numeric fills and the numeric ones fit.
     */
    readonly width?: DataTableColumnWidth
    /** The least width in px a `fill` column keeps (and the least a resized column keeps). */
    readonly minWidth?: number
    /** One line with an ellipsis, the full text in the cell's `title` (a tooltip). For a text column; usually the `fill` one. */
    readonly truncate?: boolean
    /**
     * The column holds multi-line prose or sentences rather than single-line tokens: cells wrap naturally inside the column and align to the top,
     * instead of truncating on one line. Default false.
     */
    readonly isMultiline?: boolean
    /** The column leaves the table under this width: `"tablet"` (768) or `"desktop"` (1280). */
    readonly hideBelow?: "tablet" | "desktop"
}

/** How wide a column is: the rest of the row, its content, or px. */
export type DataTableColumnWidth = "fill" | "fit" | number

export type DataTableSort = {
    readonly columnId: string
    readonly direction: "ascending" | "descending"
}

export type DataTableRow = {
    readonly id: string
    /** A destination: the whole row becomes a link target, so a click or Enter on the row navigates through the app's router. */
    readonly href?: string
    /** The tone of the row's 2px leading edge (0.45.1): a row that waits for the reader or leads the table. A selected row draws the accent bar instead. */
    readonly edgeTone?: RowEdgeTone
    /**
     * The tone of the row's ground (0.46.2): the row is painted with that tone's soft pair (`x-soft` behind, `x-soft-foreground` on the words), full width, for a row whose status the
     * whole row should answer (an overdue invoice, a failed run). It stands beside `edgeTone` (the 2px bar) and the two may be set together; a selected row draws the selection fill over it.
     * The row's badge or cell still says the status in words: the colour is never the only cue.
     */
    readonly groundTone?: RowGroundTone
}

/**
 * The totals row of a table (0.46.2): one row after the last row, its `label` in the first column and each `values` entry, keyed by column id, in that column's cell, so a figure stands
 * under its own column in the same tabular numerals and alignment as the rows above it. Where the table scrolls (`maxBlockSize` or `fill`) the row stays at the bottom of the scroll region,
 * directly over the `footer`. It is not a data row: it is not selectable or pressable. A column the table folds into its rows on a narrow container keeps its figure as stacked secondary text.
 */
export type DataTableTotals = {
    /** The row's name in the first column, e.g. "Total". */
    readonly label: string
    /** The figures by column id. A column with no entry draws an empty cell. The first column shows the label, so an entry for it is not drawn. */
    readonly values: Readonly<Record<string, ReactNode>>
}

/** Cell effects belong to the caller; the table owns cell semantics, focus and activation. */
export type DataTableCellInteraction = {
    /** Invoked by a cell click or Enter/Space on the focused cell, excluding nested controls. */
    readonly onAction?: () => void
    readonly onDragOver?: DragEventHandler<HTMLDivElement>
    readonly onDragLeave?: DragEventHandler<HTMLDivElement>
    readonly onDrop?: DragEventHandler<HTMLDivElement>
}

/** A run of rows under one group heading row (a day of a ledger): its `label` and an optional end-of-group `fact`. */
export type DataTableGroup<Row extends DataTableRow = DataTableRow> = {
    readonly id: string
    /** The group heading, e.g. the date. */
    readonly label: string
    /** One short fact at the end of the heading row, e.g. the end-of-day balance. */
    readonly fact?: string
    readonly rows: ReadonlyArray<Row>
}

/** The rows of a table: one flat list, or groups of rows under heading rows inside the same table. */
type DataTableRows<Row extends DataTableRow> =
    | { readonly rows: ReadonlyArray<Row>; readonly groups?: undefined }
    | { readonly groups: ReadonlyArray<DataTableGroup<Row>>; readonly rows?: undefined }

export type DataTableProps<Row extends DataTableRow> = NoChildren & DataTableRows<Row> & {
    /** Names the table, e.g. "Invoices". */
    readonly label: string
    readonly columns: ReadonlyArray<DataTableColumn<Row>>
    readonly renderCell: (row: Row, columnId: string) => ReactNode
    /** Optional cell actions and native drop events. An actionable cell receives arrow-key focus itself. */
    readonly getCellInteraction?: (row: Row, columnId: string) => DataTableCellInteraction | undefined
    /** Controlled sort. Sorting the rows stays with the app; the table announces `aria-sort`. */
    readonly sort?: DataTableSort
    readonly onSortChange?: (sort: DataTableSort) => void
    readonly selectionMode?: "none" | "single" | "multiple"
    readonly selectedIds?: ReadonlyArray<string> | "all"
    readonly defaultSelectedIds?: ReadonlyArray<string> | "all"
    readonly onSelectionChange?: (ids: ReadonlyArray<string> | "all") => void
    /** App-owned accessible names of the selection checkboxes in multiple mode. */
    readonly selectAllLabel?: string
    /** Names the row's own record, so no two checkboxes sound alike. */
    readonly selectRowLabel?: (row: Row) => string
    /**
     * The first read has no data yet. The table is busy, the real column headers stay and the body draws one
     * skeleton row per row it was given (the block's same-shape placeholder), or a default few when it has none. A refresh that
     * has data is not loading. Loading comes first, then `error`, then `emptyContent`.
     */
    readonly isLoading?: boolean
    /** The read failed: this takes the place of the rows, as `emptyContent` does. */
    readonly error?: ErrorData
    /** Shown when there are no rows and the table is not loading. */
    readonly emptyContent: ReactNode
    /** Keep the column header visible while the body scrolls inside `maxBlockSize`. */
    readonly stickyHeader?: boolean
    /** Bounds the body so the table owns vertical scroll, e.g. "24rem". */
    readonly maxBlockSize?: string
    /**
     * Makes every row pressable (opens a drawer, a detail): called with the row's `id` on a click, or Enter / Space on the focused row
     * (React Aria's row action, so the row is a focus stop with the table's focus ring). The pressable row takes the pointer cursor and
     * the hover fill; buttons, links and editors inside a row keep their own press. Runs alongside a row `href` when both are given.
     * The row's title stays plain text: do not render it as a Link.
     */
    readonly onRowAction?: (id: string) => void
    /**
     * The detail of an open row (0.64.121): called per row, it returns what the row opened to, or null while the row is closed. It is drawn in a row of its own under the
     * record, across every column, and under the row's values in the phone list and cards. Never draw a detail inside a cell: it takes one column's width and stretches the row.
     * The app keeps which rows are open; a `RowExpander` in the row's last cell opens them. A press inside the detail never runs the row's action or selects it.
     */
    readonly renderDetail?: (row: Row) => ReactNode
    /** Container inline size in px below which `low` priority columns collapse into the row. Default 640. */
    readonly collapseBelow?: number
    /**
     * The footer slot: the table's pager, a `Pagination` with its `summary` ("1-4 of 8 results"), the summary at the start and the pages at the
     * end, 12 under the last row's hairline (no second line). Hidden while the table is loading or failed.
     */
    readonly footer?: ReactNode
    /**
     * Columns the user can drag wider or narrower (HeroUI's column resizing). The widths are remembered per table in localStorage under `id` (the `label` when there is no `id`),
     * read and written inside try/catch, so a blocked store only means the widths are not remembered. Default false.
     */
    readonly resizable?: boolean
    /** Names this table's remembered column widths. Defaults to `label`. */
    readonly id?: string
    /**
     * Under 768 px (or when a `cards` table sits in a narrower container): `list` draws each row as a list item (the first column its title, the other columns one muted line of values),
     * `cards` draws each row as a card whose first column is the title and every remaining column stacks below with its column label, with no horizontal scroll; `table` keeps the table.
     * Default `list` for a table of three or more columns, `table` otherwise. A `table` that has folded its `low` columns and is still wider than the phone
     * becomes the `list` too, so its last column is never cut (not with a `scrollHint`, an editor or `resizable`, where the table is meant to scroll).
     * In the `list` a declared `isRowHeader` column is the title, a column whose label has no letters (`#`) leads it (cards too), and a cell with nothing in it is left out with its column name.
     */
    readonly phone?: "list" | "table" | "cards"
    /**
     * App-owned words shown under a sideways-scrolling table while the scroll region overflows horizontally (e.g. "Swipe sideways to see more columns").
     * Hidden when the table fits its container, is loading, failed, empty, or rendered as a phone list or cards.
     */
    readonly scrollHint?: string
    /**
     * The table fills the height its host gives it (a cell of a stretched grid, a `Section fill`): the white body grows to the frame's foot and the `footer` sticks to the bottom.
     * Default false: the table is as tall as its rows.
     */
    readonly fill?: boolean
    /** A totals row after the last row, aligned to the columns and sticky at the foot of the scroll region (0.46.2). Hidden while the table is loading, failed or empty. */
    readonly totals?: DataTableTotals
    /**
     * Phone list with a `selectionMode` (0.46.2): the list starts selecting on a long press (about half a second) on a row, which selects it; while anything is selected a press toggles a row
     * instead of running its action or link, and each row's checkbox (named by `selectRowLabel`) shows. This is the words the count is announced with, e.g. `(count) => `${count} selected``;
     * it is drawn as a polite live status. Without it nothing is announced beyond the checkboxes' own state.
     */
    readonly selectedCountLabel?: (count: number) => string
}

/** The vendor row part filters aria-hidden out of its props, so the skeleton rows take it by ref. */
const hideFromAssistiveTechnology = (node: HTMLElement | null) => node?.setAttribute("aria-hidden", "true")

const SELECTION_COLUMN = "starci-data-table-selection"

/** The key of the totals row: a body row of the grid, held out of selection and action by `disabledKeys`. */
const TOTALS_ID = "starci-data-table-totals"

/** The key prefix of an open row's detail row: a body row a reader can enter with the arrows, never selected or pressed. */
const DETAIL_PREFIX = "starci-data-table-detail-"

const isDetailKey = (key: string | number): boolean => String(key).startsWith(DETAIL_PREFIX)

/** A press inside an open detail is the detail's own: it never runs the row's action. */
const keepPress = (event: { readonly stopPropagation: () => void }) => event.stopPropagation()

/** How long a press must hold on a phone list row to start selecting (ms), and how far the pointer may drift meanwhile (px). */
const LONG_PRESS_MS = 500
const LONG_PRESS_SLOP = 10

// Labels activate their associated inputs; editable content, media and ARIA widgets own their gestures too.
const CELL_CONTROL_SELECTOR = [
    "button", "a", "input", "select", "textarea", "label", "summary",
    "audio[controls]", "video[controls]", '[contenteditable]:not([contenteditable="false"])',
    '[tabindex]:not([tabindex="-1"])',
    ...["button", "link", "checkbox", "combobox", "listbox", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "radio", "searchbox", "slider", "spinbutton", "switch", "tab", "textbox", "treeitem"].map((role) => `[role="${role}"]`),
].join(",")

const isNestedCellControl = (target: EventTarget, cell: HTMLTableCellElement): boolean => {
    if (!(target instanceof Element)) return false
    const control = target.closest(CELL_CONTROL_SELECTOR)
    return control !== null && control !== cell && cell.contains(control)
}

const DEFAULT_COLLAPSE_BELOW = 640

/** The breakpoints a column's `hideBelow` and the phone list name (px). */
const BELOW_PX = { phone: 768, tablet: 768, desktop: 1280 } as const

/** Whether the viewport is narrower than `px` (false until mounted, so the server and the first client render agree). */
const useViewportBelow = (px: number): boolean => {
    const [below, setBelow] = useState(false)
    useEffect(() => {
        const query = window.matchMedia(`(max-width: ${px - 0.02}px)`)
        const update = () => setBelow(query.matches)
        update()
        query.addEventListener("change", update)
        return () => query.removeEventListener("change", update)
    }, [px])
    return below
}

const WIDTHS_KEY = "starci-grammar-table-widths:"

const readWidths = (id: string): Readonly<Record<string, number>> => {
    try {
        const raw = window.localStorage.getItem(WIDTHS_KEY + id)
        const parsed: unknown = raw === null ? {} : JSON.parse(raw)
        if (typeof parsed !== "object" || parsed === null) return {}
        return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0))
    } catch {
        return {}
    }
}

const writeWidths = (id: string, widths: Readonly<Record<string, number>>) => {
    try {
        window.localStorage.setItem(WIDTHS_KEY + id, JSON.stringify(widths))
    } catch {
        // A blocked or full store: the widths are simply not remembered.
    }
}

/** The width a column takes: its own, else (when no column names one) the first text column fills and the numeric ones fit. */
const widthOf = <Row extends DataTableRow>(column: DataTableColumn<Row>, columns: ReadonlyArray<DataTableColumn<Row>>): DataTableColumnWidth | undefined => {
    if (column.width !== undefined) return column.width
    // A numeric column fits its content whatever the other columns say (0.37.5): it never wraps and never shrinks below its figure.
    if (column.isNumeric === true) return "fit"
    // A multiline prose column fills available width so sentences wrap naturally instead of forcing nowrap.
    if (column.isMultiline === true) return "fill"
    // SHORT COLUMNS NEVER WRAP (owner law, 0.37.9): every column that is not the fill column is `fit` (nowrap, as wide as its content); the one fill column takes the rest and truncates.
    if (columns.some((other) => other.width === "fill")) return "fit"
    const flexible = columns.find((other) => other.width === undefined && other.isNumeric !== true && other.isLabelHidden !== true)
    return flexible?.id === column.id ? "fill" : "fit"
}

/** A fill column truncates (one line, an ellipsis) unless it says `truncate={false}` or `isMultiline`; any other column states its own `truncate`. */
const truncates = (width: DataTableColumnWidth | undefined, column: { readonly truncate?: boolean | undefined; readonly isMultiline?: boolean | undefined }): boolean =>
    column.isMultiline === true ? false : (column.truncate ?? width === "fill")

const widthAttrs = (width: DataTableColumnWidth | undefined, column: { readonly minWidth?: number | undefined; readonly truncate?: boolean | undefined; readonly isMultiline?: boolean | undefined }) => ({
    ...(width === undefined ? {} : { "data-grammar-table-width": typeof width === "number" ? "fixed" : width }),
    ...(truncates(width, column) ? { "data-grammar-table-truncate": "true" } : {}),
    ...(column.isMultiline === true ? { "data-grammar-table-multiline": "true" } : {}),
    ...(typeof width === "number" || column.minWidth !== undefined
        ? { style: { ...(typeof width === "number" ? { "--starci-core-col-width": `${width}px` } : {}), ...(column.minWidth === undefined ? {} : { "--_col-min": `${column.minWidth}px` }) } as CSSProperties }
        : {}),
})

/** A truncating cell: one line, an ellipsis, and the whole text in the tooltip the first time the pointer is over it. */
const TruncateBox = ({ children }: { readonly children: ReactNode }) => (
    <span
        className="starci-core-data-table-truncate"
        onMouseEnter={(event) => {
            const box = event.currentTarget
            if (box.title === "" && box.scrollWidth > box.clientWidth) box.title = box.textContent ?? ""
        }}
    >
        {children}
    </span>
)

// An editor owns its pointer and key gestures; they must not select the row, run its action or follow its link.
const stopEditorPress = (event: { stopPropagation: () => void }) => event.stopPropagation()

const EditorHost = ({ children }: { readonly children: ReactNode }) => (
    <div
        className="starci-core-data-table-editor"
        data-grammar-cell-editor="true"
        onClick={stopEditorPress}
        onPointerDown={stopEditorPress}
        onPointerUp={stopEditorPress}
        onMouseDown={stopEditorPress}
        onKeyDown={(event) => {
            if (event.key !== "Escape") return
            const cell = event.currentTarget.closest<HTMLElement>("[role='gridcell']")
            if (cell === null) return
            event.preventDefault()
            event.stopPropagation()
            cell.focus()
        }}
    >
        {children}
    </div>
)

type CellBodyProps<Row extends DataTableRow> = {
    readonly row: Row
    readonly column: DataTableColumn<Row>
    readonly renderBody: (row: Row, column: DataTableColumn<Row>) => ReactNode
    /** Low-priority columns folded into this cell as stacked secondary text. */
    readonly collapsed: ReadonlyArray<DataTableColumn<Row>>
    readonly renderCell: (row: Row, columnId: string) => ReactNode
    /** The row's destination, on the row-header cell only: its content becomes the row's real anchor (see `TableRowLink`). */
    readonly href?: string
}

/**
 * The anchor of a table row that has an `href` (0.39.4). The vendor row already navigates on press and on Enter through the app's router, but a `tr` is not an
 * anchor: it has no middle-click, no "open in new tab" and no copy-link. The row-header cell's content is therefore also a real `<a>` stretched over the row
 * (CSS `::after`); it is out of the tab order (the row is the one keyboard stop, with its focus ring) and a primary click is left to the row's press, which
 * navigates through `GrammarRoot`'s router (and opens a new tab itself on a modifier click), so one click navigates once. A middle-click or the context menu is the platform's.
 */
const TableRowLink = ({ href, children }: { readonly href: string; readonly children: ReactNode }) => (
    <a
        href={href}
        tabIndex={-1}
        className="starci-core-data-table-row-link"
        data-grammar-table-row-anchor="true"
        onClick={(event) => { if (event.button === 0) event.preventDefault() }}
    >
        {children}
    </a>
)

const CellBody = <Row extends DataTableRow>({ row, column, renderBody, collapsed, renderCell, href }: CellBodyProps<Row>) => (
    <>
        {href === undefined ? renderBody(row, column) : <TableRowLink href={href}>{renderBody(row, column)}</TableRowLink>}
        {collapsed.length === 0 ? null : (
            <div className="starci-core-data-table-secondary" data-grammar-table-secondary="true">
                {collapsed.map((hidden) => (
                    <div key={hidden.id} className="starci-core-data-table-secondary-item" data-grammar-table-secondary-column={hidden.id}>
                        <span className={hidden.isLabelHidden === true ? "starci-core-visually-hidden" : "starci-core-data-table-secondary-label"}>{hidden.label}</span>
                        <span className="starci-core-data-table-secondary-value">{hidden.editor === undefined ? renderCell(row, hidden.id) : <EditorHost>{hidden.editor(row)}</EditorHost>}</span>
                    </div>
                ))}
            </div>
        )}
    </>
)

const toSortDescriptor = (sort: DataTableSort): SortDescriptor => ({ column: sort.columnId, direction: sort.direction })

const toIds = (selection: Selection): ReadonlyArray<string> | "all" => selection === "all" ? "all" : [...selection].map(String).filter((id) => !isDetailKey(id))

const toSelection = (ids: ReadonlyArray<string> | "all"): Selection => ids === "all" ? "all" : new Set(ids)

const SelectionCheckbox = ({ label }: { readonly label: string | undefined }) => {
    const choiceVariant = useChoiceVariant()
    return (
        <HeroCheckbox variant={choiceVariant} className="starci-core-data-table-checkbox" slot="selection" {...(label === undefined ? {} : { "aria-label": label })}>
            <HeroCheckbox.Content>
                <HeroCheckbox.Control className="starci-core-data-table-check">
                    <HeroCheckbox.Indicator>{selectionTick}</HeroCheckbox.Indicator>
                </HeroCheckbox.Control>
            </HeroCheckbox.Content>
        </HeroCheckbox>
    )
}

/*
 * Consumer hooks: `starci-core-data-table-sort`, `starci-core-data-table-body`,
 * `starci-core-data-table-checkbox` name HeroUI parts whose vendor paint Common leaves as it is. No
 * shipped sheet paints them; the Grammar name lets a consumer or family select those parts without
 * reaching for vendor class names.
 */

/**
 * Tabular data with sortable columns (`aria-sort`), row selection (`aria-selected`,
 * `data-grammar-selected`), empty and loading states, an optional sticky header, and its own
 * horizontal scroll so a wide table never widens a 360px page. It is HeroUI's secondary table: no tray and no sheet of its own, flat on whatever holds it
 * (only its phone `list` and `cards` take a sheet on the desk, as lists do there). It stands under its `Section` (head, `filter` row, caption) with its pager in `footer`.
 * Use when records are compared across columns; not for rows of a title and a line: `Section kind="list"` or `ListBox`.
 */
export const DataTable = <Row extends DataTableRow>({
    label,
    columns,
    rows: flatRows,
    groups,
    renderCell,
    getCellInteraction,
    sort,
    onSortChange,
    selectionMode = "none",
    selectedIds,
    defaultSelectedIds,
    onSelectionChange,
    selectAllLabel,
    selectRowLabel,
    isLoading: ownLoading,
    error,
    emptyContent,
    stickyHeader = false,
    maxBlockSize,
    onRowAction,
    renderDetail,
    collapseBelow = DEFAULT_COLLAPSE_BELOW,
    footer,
    resizable = false,
    id: tableId,
    phone,
    scrollHint,
    fill = false,
    totals,
    selectedCountLabel,
}: DataTableProps<Row>) => {
    const rows: ReadonlyArray<Row> = groups === undefined ? flatRows ?? [] : groups.flatMap((group) => group.rows)
    const scrollRef = useRef<HTMLDivElement>(null)
    const press = useRef<{ timer: number | undefined; x: number; y: number; fired: boolean; touch: boolean }>({ timer: undefined, x: 0, y: 0, fired: false, touch: false })
    useEffect(() => () => { if (press.current.timer !== undefined) window.clearTimeout(press.current.timer) }, [])
    const [width, setWidth] = useState<number | null>(null)
    // The scroll region scrolls sideways (0.48.0): it is then a named, keyboard-focusable region, so a keyboard reader reaches the hidden columns with the arrows.
    const [overflows, setOverflows] = useState(false)
    const belowTablet = useViewportBelow(BELOW_PX.tablet)
    const belowDesktop = useViewportBelow(BELOW_PX.desktop)
    const available = columns.filter((column) => !((column.hideBelow === "tablet" && belowTablet) || (column.hideBelow === "desktop" && belowDesktop)))
    const hasEditors = columns.some((column) => column.editor !== undefined)
    const phoneMode = phone ?? (available.length >= 3 ? "list" : "table")
    // `phone="table"` that folded its low columns and still does not fit: kept until the viewport leaves the phone, since a list cannot say how wide its table was.
    const [isCramped, setIsCramped] = useState(false)
    const isList = belowTablet && (phoneMode === "list" || (phoneMode === "table" && isCramped)) && !hasEditors
    const isCards = (belowTablet || (width !== null && width < BELOW_PX.phone)) && phoneMode === "cards" && !hasEditors
    const isStacked = isList || isCards
    useEffect(() => {
        const element = scrollRef.current
        if (element === null) return
        const measure = () => setOverflows(element.scrollWidth > element.clientWidth + 1)
        const observer = new ResizeObserver((entries) => {
            // The region's own entry sets the width; the content's entry (observed for the overflow) never does.
            const own = entries.find((entry) => entry.target === element)
            if (own !== undefined) setWidth(own.contentRect.width)
            measure()
        })
        observer.observe(element)
        if (element.firstElementChild !== null) observer.observe(element.firstElementChild)
        return () => observer.disconnect()
    }, [isList, isCards])
    const hasHigh = available.some((column) => column.priority !== "low")
    const narrow = hasHigh && width !== null && width < collapseBelow
    const collapsed = narrow ? available.filter((column) => column.priority === "low") : []
    const shown = narrow ? available.filter((column) => column.priority !== "low") : available
    const foldedOverflow = belowTablet && phoneMode === "table" && collapsed.length > 0 && overflows && !isStacked && !hasEditors && !resizable && scrollHint === undefined
    useEffect(() => {
        if (!belowTablet) setIsCramped(false)
        else if (foldedOverflow) setIsCramped(true)
    }, [belowTablet, foldedOverflow])
    const hasSizes = shown.some((column) => widthOf(column, shown) !== undefined)
    const fills = shown.filter((column) => widthOf(column, shown) === "fill").length
    // Remembered widths of a resizable table: read after mount (the store is the browser's), then the columns start from them.
    const memoryId = tableId ?? label
    const [remembered, setRemembered] = useState<Readonly<Record<string, number>> | null>(null)
    useEffect(() => {
        if (resizable) setRemembered(readWidths(memoryId))
    }, [resizable, memoryId])
    const startWidth = (column: DataTableColumn<Row>): number | `${number}fr` | undefined => {
        const saved = remembered?.[column.id]
        if (saved !== undefined) return saved
        const wide = widthOf(column, shown)
        return typeof wide === "number" ? wide : wide === "fill" ? "1fr" as const : wide === "fit" ? Math.max(column.minWidth ?? 0, 24 + column.label.length * 9) : undefined
    }
    const rowHeaderId = shown.find((column) => column.isRowHeader)?.id ?? shown[0]?.id
    const hostColumnId = rowHeaderId
    const renderBody = (row: Row, column: DataTableColumn<Row>): ReactNode => column.editor === undefined
        ? truncates(widthOf(column, shown), column) ? <TruncateBox>{renderCell(row, column.id)}</TruncateBox> : renderCell(row, column.id)
        : <EditorHost>{column.editor(row)}</EditorHost>
    const multiple = selectionMode === "multiple"
    // Selection is always held here so every row can expose its own `data-grammar-selected`.
    const [uncontrolledSelection, setUncontrolledSelection] = useState<ReadonlyArray<string> | "all">(defaultSelectedIds ?? [])
    const selection = selectedIds ?? uncontrolledSelection
    const isRowSelected = (id: string) => selection === "all" || selection.includes(id)
    const isLoading = useIsLoading(ownLoading)
    const skeletonRows = isLoading ? Array.from({ length: rows.length > 0 ? Math.min(12, rows.length) : LOADING_ROWS }, (_, index) => ({ id: `starci-skeleton-${index}`, source: rows[index] })) : []
    // A loading cell is the ready cell's own box under a shimmer when the caller gives placeholder rows, else a line of text.
    const bone = (source: Row | undefined, column: DataTableColumn<Row>) => source === undefined || column.editor !== undefined
        ? <Skeleton shape="text" />
        : <SkeletonPlaceholder shape="block">{renderCell(source, column.id)}</SkeletonPlaceholder>
    const failed = !isLoading && error !== undefined
    const visibleRows = isLoading || failed ? [] : rows
    // Rows in order, a group's heading row before its rows (a group with no rows draws no heading).
    const entries: ReadonlyArray<{ readonly group: DataTableGroup<Row> | undefined; readonly row: Row | undefined }> = isLoading || failed
        ? []
        : groups === undefined
            ? visibleRows.map((row) => ({ group: undefined, row }))
            : groups.filter((group) => group.rows.length > 0).flatMap((group) => [{ group, row: undefined }, ...group.rows.map((row) => ({ group: undefined, row }))])
    const detailOf = (row: Row): ReactNode => {
        const detail = renderDetail?.(row)
        return detail === undefined || detail === false || detail === "" ? null : detail
    }
    const openIds = renderDetail === undefined ? [] : visibleRows.filter((row) => detailOf(row) !== null).map((row) => row.id)
    const showTotals = totals !== undefined && !isLoading && !failed && rows.length > 0
    const columnCount = shown.length + (multiple ? 1 : 0)
    const state = isLoading ? "loading" : failed ? "error" : rows.length === 0 ? "empty" : "ready"
    const scrollStyle = maxBlockSize === undefined ? undefined : { "--starci-core-data-table-max-block-size": maxBlockSize } as CSSProperties
    // RAC filters consumer key handlers out of Cell props. The native scroll owner captures activation before its grid handlers.
    const onCellKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "Enter" && event.key !== " ") return
        const cell = event.target
        if (!(cell instanceof HTMLTableCellElement) || cell.closest(".starci-core-data-table-scroll") !== event.currentTarget) return
        const row = visibleRows.find((candidate) => candidate.id === cell.dataset.grammarRowId)
        const columnId = cell.dataset.grammarColumnId
        if (row === undefined || columnId === undefined) return
        const action = getCellInteraction?.(row, columnId)?.onAction
        if (action === undefined) return
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) action()
    }
    const onResizeEnd = (sizes: Map<string | number, number | string>) => {
        const next: Record<string, number> = {}
        for (const [key, size] of sizes) if (typeof size === "number" && key !== SELECTION_COLUMN) next[String(key)] = Math.round(size)
        setRemembered(next)
        writeWidths(memoryId, next)
    }
    const content = (
                <HeroTable.Content
                    aria-label={label}
                    {...(hasEditors ? { keyboardNavigationBehavior: "tab" as const } : getCellInteraction === undefined ? {} : { keyboardNavigationBehavior: "arrow" as const })}
                    className="starci-core-data-table-content"
                    selectionMode={isLoading ? "none" : selectionMode}
                    {...(showTotals || openIds.length > 0 ? { disabledKeys: [...(showTotals ? [TOTALS_ID] : []), ...openIds.map((id) => `${DETAIL_PREFIX}${id}`)] } : {})}
                    // A detail holds real controls: its row leaves selection but the arrows still reach it.
                    {...(openIds.length > 0 ? { disabledBehavior: "selection" as const } : {})}
                    {...(sort === undefined ? {} : { sortDescriptor: toSortDescriptor(sort) })}
                    {...(onSortChange === undefined ? {} : {
                        onSortChange: (descriptor: SortDescriptor) => onSortChange({ columnId: String(descriptor.column), direction: descriptor.direction }),
                    })}
                    selectedKeys={toSelection(selection)}
                    onSelectionChange={(next: Selection) => {
                        const ids = toIds(next)
                        if (selectedIds === undefined) setUncontrolledSelection(ids)
                        onSelectionChange?.(ids)
                    }}
                    {...(onRowAction === undefined ? {} : { onRowAction: (key: string | number) => { if (!isDetailKey(key) && key !== TOTALS_ID) onRowAction(String(key)) } })}
                >
                    <HeroTable.Header className="starci-core-data-table-header">
                        {multiple ? (
                            <HeroTable.Column className="starci-core-data-table-column" data-grammar-table-selection="true" id={SELECTION_COLUMN}>
                                <SelectionCheckbox label={selectAllLabel} />
                            </HeroTable.Column>
                        ) : null}
                        {shown.map((column) => (
                            <HeroTable.Column
                                key={column.id}
                                id={column.id}
                                allowsSorting={column.allowsSorting === true}
                                className="starci-core-data-table-column"
                                data-grammar-table-align={column.align ?? (column.isNumeric === true ? "end" : "start")}
                                {...(column.isNumeric === true ? { "data-grammar-table-numeric": "true" } : {})}
                                {...widthAttrs(widthOf(column, shown), column)}
                                {...(resizable ? { ...(startWidth(column) === undefined ? {} : { defaultWidth: startWidth(column) as number | `${number}fr` }), minWidth: column.minWidth ?? 64 } : {})}
                                isRowHeader={column.id === rowHeaderId}
                                textValue={column.label}
                            >
                                {({ sortDirection }: { readonly sortDirection: "ascending" | "descending" | undefined }) => <>
                                    {column.allowsSorting === true
                                        ? <HeroTable.SortableColumnHeader className="starci-core-data-table-sort" {...(sortDirection === undefined ? {} : { sortDirection })}>{column.label}</HeroTable.SortableColumnHeader>
                                        : column.isLabelHidden === true ? <span className="starci-core-visually-hidden">{column.label}</span> : column.label}
                                    {resizable ? <HeroTable.ColumnResizer className="starci-core-data-table-resizer" /> : null}
                                </>}
                            </HeroTable.Column>
                        ))}
                    </HeroTable.Header>
                    <HeroTable.Body
                        className="starci-core-data-table-body"
                        renderEmptyState={() => failed
                            ? <div className="starci-core-data-table-placeholder" data-grammar-table-error="true"><ErrorView error={error} /></div>
                            : <div className="starci-core-data-table-placeholder" data-grammar-table-empty="true">{emptyContent}</div>}
                    >
                        {skeletonRows.map((row) => (
                            <HeroTable.Row key={row.id} id={row.id} ref={hideFromAssistiveTechnology} className="starci-core-data-table-row" data-grammar-table-row="true" data-grammar-skeleton="true" data-grammar-selected="false">
                                {multiple ? <HeroTable.Cell className="starci-core-data-table-cell" data-grammar-table-selection="true">{null}</HeroTable.Cell> : null}
                                {shown.map((column) => (
                                    <HeroTable.Cell key={column.id} className="starci-core-data-table-cell" data-grammar-table-align={column.align ?? (column.isNumeric === true ? "end" : "start")} {...widthAttrs(widthOf(column, shown), column)}>{bone(row.source, column)}</HeroTable.Cell>
                                ))}
                            </HeroTable.Row>
                        ))}
                        {entries.flatMap(({ group, row }) => group !== undefined ? [(
                            <HeroTable.Row key={`group-${group.id}`} id={`group-${group.id}`} textValue={group.label} className="starci-core-data-table-row starci-core-data-table-group-row" data-grammar-table-group="true" data-grammar-selected="false">
                                <HeroTable.Cell className="starci-core-data-table-cell starci-core-data-table-group-cell" colSpan={columnCount}>
                                    <div className="starci-core-data-table-group-line">
                                        <span className="starci-core-data-table-group-label">{group.label}</span>
                                        {group.fact === undefined ? null : <span className="starci-core-data-table-group-fact" data-grammar-table-numeric="true">{group.fact}</span>}
                                    </div>
                                </HeroTable.Cell>
                            </HeroTable.Row>
                        )] : row === undefined ? [] : [(
                            <HeroTable.Row
                                key={row.id}
                                id={row.id}
                                className="starci-core-data-table-row"
                                data-grammar-table-row="true"
                                {...(openIds.includes(row.id) ? { "data-grammar-table-row-open": "true" } : {})}
                                {...(row.href === undefined ? {} : { href: row.href })}
                                data-grammar-table-row-link={row.href === undefined ? "false" : "true"}
                                {...(row.edgeTone === undefined ? {} : { "data-edge-tone": row.edgeTone })}
                                {...(row.groundTone === undefined ? {} : { "data-ground-tone": row.groundTone })}
                                data-grammar-table-row-pressable={row.href !== undefined || onRowAction !== undefined ? "true" : "false"}
                                data-grammar-selected={selectionMode !== "none" && isRowSelected(row.id) ? "true" : "false"}
                            >
                                {multiple ? (
                                        <HeroTable.Cell className="starci-core-data-table-cell" data-grammar-table-selection="true">
                                            <SelectionCheckbox label={selectRowLabel?.(row)} />
                                        </HeroTable.Cell>
                                    ) : null}
                                    {shown.map((column) => {
                                        const interaction = getCellInteraction?.(row, column.id)
                                        return <HeroTable.Cell
                                            key={column.id}
                                            className="starci-core-data-table-cell"
                                            data-grammar-table-align={column.align ?? (column.isNumeric === true ? "end" : "start")}
                                            {...(column.isNumeric === true ? { "data-grammar-table-numeric": "true" } : {})}
                                            {...widthAttrs(widthOf(column, shown), column)}
                                            data-grammar-cell-interaction={interaction === undefined ? "false" : "true"}
                                            data-grammar-row-id={row.id}
                                            data-grammar-column-id={column.id}
                                            {...(column.id === rowHeaderId ? { "data-grammar-table-row-header": "true" } : {})}
                                            {...(interaction?.onAction === undefined ? {} : {
                                                focusMode: "cell" as const,
                                                onClick: (event: MouseEvent<HTMLTableCellElement>) => {
                                                    // Descendant controls keep their own actions; plain cell content activates the cell.
                                                    if (isNestedCellControl(event.target, event.currentTarget)) return
                                                    event.stopPropagation()
                                                    interaction.onAction?.()
                                                },
                                            })}
                                        >
                                            <>
                                            {interaction === undefined ? <CellBody row={row} column={column} renderBody={renderBody} collapsed={column.id === hostColumnId ? collapsed : []} renderCell={renderCell} {...(column.id === rowHeaderId && row.href !== undefined ? { href: row.href } : {})} /> : (
                                                <div
                                                    className="starci-core-data-table-cell-content"
                                                    {...(interaction.onDragOver === undefined ? {} : { onDragOver: interaction.onDragOver })}
                                                    {...(interaction.onDragLeave === undefined ? {} : { onDragLeave: interaction.onDragLeave })}
                                                    {...(interaction.onDrop === undefined ? {} : { onDrop: interaction.onDrop })}
                                                >
                                                    <CellBody row={row} column={column} renderBody={renderBody} collapsed={column.id === hostColumnId ? collapsed : []} renderCell={renderCell} {...(column.id === rowHeaderId && row.href !== undefined ? { href: row.href } : {})} />
                                                </div>
                                            )}
                                            </>
                                        </HeroTable.Cell>
                                    })}
                            </HeroTable.Row>
                        ), ...(openIds.includes(row.id) ? [(
                            <HeroTable.Row key={`${DETAIL_PREFIX}${row.id}`} id={`${DETAIL_PREFIX}${row.id}`} textValue="" className="starci-core-data-table-row starci-core-data-table-detail-row" data-grammar-table-detail="true" data-grammar-selected="false">
                                <HeroTable.Cell className="starci-core-data-table-cell starci-core-data-table-detail-cell" colSpan={columnCount}>
                                    <div className="starci-core-data-table-detail">{detailOf(row)}</div>
                                </HeroTable.Cell>
                            </HeroTable.Row>
                        )] : [])])}
                        {showTotals ? (
                            <HeroTable.Row key={TOTALS_ID} id={TOTALS_ID} textValue={totals.label} className="starci-core-data-table-row starci-core-data-table-totals-row" data-grammar-table-totals="true" data-grammar-selected="false">
                                {multiple ? <HeroTable.Cell className="starci-core-data-table-cell" data-grammar-table-selection="true">{null}</HeroTable.Cell> : null}
                                {shown.map((column) => (
                                    <HeroTable.Cell
                                        key={column.id}
                                        className="starci-core-data-table-cell"
                                        data-grammar-table-align={column.align ?? (column.isNumeric === true ? "end" : "start")}
                                        {...(column.isNumeric === true ? { "data-grammar-table-numeric": "true" } : {})}
                                        {...widthAttrs(widthOf(column, shown), column)}
                                        data-grammar-column-id={column.id}
                                        {...(column.id === rowHeaderId ? { "data-grammar-table-row-header": "true" } : {})}
                                    >
                                        {column.id === hostColumnId ? (
                                            <>
                                                {totals.label}
                                                {collapsed.length === 0 ? null : (
                                                    <div className="starci-core-data-table-secondary" data-grammar-table-secondary="true">
                                                        {collapsed.map((hidden) => (
                                                            <div key={hidden.id} className="starci-core-data-table-secondary-item" data-grammar-table-secondary-column={hidden.id}>
                                                                <span className="starci-core-data-table-secondary-label">{hidden.label}</span>
                                                                <span className="starci-core-data-table-secondary-value">{totals.values[hidden.id] ?? null}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </>
                                        ) : totals.values[column.id] ?? null}
                                    </HeroTable.Cell>
                                ))}
                            </HeroTable.Row>
                        ) : null}
                    </HeroTable.Body>
                </HeroTable.Content>
    )
    // Under 768 px a table of three or more columns is a list: the row header (else the first column) the title, every other column, the low ones too, a labelled value.
    // A column whose label has no letter ("#") only numbers the rows: on a phone it is no labelled value of its own ("#: 1") but leads the title.
    const orderColumn = available.find((column) => column.isRowHeader !== true && column.label.trim() !== "" && !/\p{L}/u.test(column.label))
    const titleColumn = available.find((column) => column.isRowHeader) ?? available.find((column) => column !== orderColumn) ?? available[0]
    const otherColumns = available.filter((column) => column.id !== titleColumn?.id && column !== orderColumn)
    const cardTitleColumn = titleColumn
    // A column whose name is hidden (a row's menu or command) is no fact: it stands at the end of the title's line, never under a printed name.
    const endColumns = otherColumns.filter((column) => column.isLabelHidden === true)
    const factColumns = otherColumns.filter((column) => column.isLabelHidden !== true)
    const cardOtherColumns = factColumns
    const stackedHead = (title: ReactNode, valueOf: (column: DataTableColumn<Row>) => ReactNode) => endColumns.length === 0 ? title : (
        <div className="starci-core-data-table-stacked-head">
            {title}
            <div className="starci-core-data-table-stacked-end">{endColumns.map((column) => listValue(column, valueOf(column)))}</div>
        </div>
    )
    const orderMark = (row: Row) => orderColumn === undefined || orderColumn === titleColumn ? null : <span className="starci-core-data-table-order">{renderCell(row, orderColumn.id)}</span>
    // Selection on a phone list or cards (0.46.2): a long press on a row selects it, a press toggles while anything is selected, every row holds a real checkbox for the keyboard and assistive technology.
    const selectableList = isStacked && selectionMode !== "none" && !isLoading && !failed
    const selectedCount = selection === "all" ? rows.length : selection.length
    const selecting = selectableList && selectedCount > 0
    const commitSelection = (ids: ReadonlyArray<string>) => {
        if (selectedIds === undefined) setUncontrolledSelection(ids)
        onSelectionChange?.(ids)
    }
    const toggleRow = (id: string) => {
        const current: ReadonlyArray<string> = selection === "all" ? rows.map((candidate) => candidate.id) : selection
        const selected = current.includes(id)
        commitSelection(selectionMode === "single" ? (selected ? [] : [id]) : selected ? current.filter((candidate) => candidate !== id) : [...current, id])
    }
    const clearPress = () => {
        if (press.current.timer !== undefined) window.clearTimeout(press.current.timer)
        press.current.timer = undefined
    }
    const selectionHandlers = (row: Row) => !selectableList ? {} : {
        onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
            if (event.button !== 0 || (event.target instanceof Element && event.target.closest("[data-grammar-list-select], [data-grammar-table-detail]") !== null)) return
            clearPress()
            press.current = { timer: undefined, x: event.clientX, y: event.clientY, fired: false, touch: event.pointerType === "touch" }
            press.current.timer = window.setTimeout(() => {
                press.current.timer = undefined
                press.current.fired = true
                toggleRow(row.id)
                try { navigator.vibrate?.(10) } catch { /* a device without haptics: the checkbox is the feedback */ }
            }, LONG_PRESS_MS)
        },
        onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
            if (press.current.timer !== undefined && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > LONG_PRESS_SLOP) clearPress()
        },
        onPointerUp: clearPress,
        onPointerCancel: clearPress,
        onPointerLeave: clearPress,
        // The platform's long-press menu (and a selected word) must not open over the selection a long press just made.
        onContextMenu: (event: MouseEvent<HTMLDivElement>) => { if (press.current.touch) event.preventDefault() },
        onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
            if (event.target instanceof Element && event.target.closest("[data-grammar-list-select], [data-grammar-table-detail]") !== null) return
            // The click that ends a long press is not a tap: it neither toggles the row again nor follows its action or link.
            if (press.current.fired) {
                press.current.fired = false
                event.preventDefault()
                event.stopPropagation()
                return
            }
            if (!selecting || (event.target instanceof Element && event.target.closest("button, input, select, textarea, [role='button']:not([data-grammar-table-row-anchor])") !== null)) return
            event.preventDefault()
            event.stopPropagation()
            toggleRow(row.id)
        },
    }
    const stackedDetail = (row: Row) => openIds.includes(row.id)
        ? <div className="starci-core-data-table-detail" data-grammar-table-detail="true" onClick={keepPress}>{detailOf(row)}</div>
        : null
    const listRow = (row: Row) => {
        const title = titleColumn === undefined ? null : renderCell(row, titleColumn.id)
        // A row with an `href` is a real anchor: the title is the link (stretched over the row, as `ListRow`'s is), so the platform owns Enter, middle-click,
        // the modifier click, copy-link and the focus order, and `GrammarRoot`'s router makes a plain click a client navigation. Its own `onRowAction` still runs
        // on the same click (it bubbles), so the anchor is the row's one tab stop.
        const pressKeys = row.href !== undefined ? {} : { tabIndex: 0, onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onRowAction?.(row.id) } } }
        return (
            <div
                key={row.id}
                role="listitem"
                className="starci-core-data-table-list-row"
                data-grammar-selected={selectionMode !== "none" && isRowSelected(row.id) ? "true" : "false"}
                data-grammar-table-row-pressable={onRowAction !== undefined || row.href !== undefined || selecting ? "true" : "false"}
                data-grammar-table-row-link={row.href === undefined ? "false" : "true"}
                {...(selectableList ? { "data-grammar-table-row-selectable": "true" } : {})}
                {...(row.edgeTone === undefined ? {} : { "data-edge-tone": row.edgeTone })}
                {...(row.groundTone === undefined ? {} : { "data-ground-tone": row.groundTone })}
                {...(onRowAction === undefined ? {} : { onClick: () => onRowAction(row.id), ...pressKeys })}
                {...selectionHandlers(row)}
            >
                {stackedHead((
                    <div className="starci-core-data-table-list-title" {...(selectableList ? { "data-grammar-list-select-host": "true" } : {})}>
                        {selectableList ? (
                            <label className="starci-core-data-table-list-select" data-grammar-list-select="true" onClick={(event) => event.stopPropagation()}>
                                <input type="checkbox" checked={isRowSelected(row.id)} onChange={() => toggleRow(row.id)} aria-label={selectRowLabel?.(row) ?? row.id} />
                                <span className="starci-core-data-table-list-mark" aria-hidden="true">
                                    <HeroCheck />
                                </span>
                            </label>
                        ) : null}
                        {orderMark(row)}
                        {row.href === undefined ? title : (
                            <HeroLink
                                className="starci-core-link starci-core-data-table-list-link"
                                data-grammar-link-content="text"
                                data-grammar-link-variant="plain"
                                data-grammar-table-row-anchor="true"
                                href={row.href}
                            >
                                {title}
                            </HeroLink>
                        )}
                    </div>
                ), (column) => renderCell(row, column.id))}
                <div className="starci-core-data-table-list-meta">
                    {factColumns.map((column) => listValue(column, renderCell(row, column.id)))}
                </div>
                {stackedDetail(row)}
            </div>
        )
    }
    // A value on the phone list says its column before it, so "12" means something (an empty one is not drawn at all, by CSS: only the page knows what a cell's component drew); a status (a Badge, a Chip, a StatusDot) says itself, and CSS keeps its column name for a screen reader only.
    const listValue = (column: DataTableColumn<Row>, value: ReactNode) => (
        <span key={column.id} className="starci-core-data-table-list-value" data-grammar-table-column-id={column.id} {...(column.isLabelHidden === true ? { "data-grammar-table-label-hidden": "true" } : {})}>
            {column.label === "" || value === null || value === undefined || value === false || value === "" ? null : <span className={column.isLabelHidden === true ? "starci-core-visually-hidden" : "starci-core-data-table-list-label starci-core-data-table-secondary-label"}>{column.label}</span>}
            <span className="starci-core-data-table-list-content">{value}</span>
        </span>
    )
    const listBody = (
        <div ref={scrollRef} className="starci-core-data-table-list" role="list" aria-label={label} aria-busy={isLoading || undefined} data-grammar-table-state={state} {...(selectableList ? { "data-grammar-selecting": selecting ? "true" : "false" } : {})}>
            {isLoading ? skeletonRows.map((row) => <div key={row.id} role="listitem" className="starci-core-data-table-list-row" data-grammar-skeleton="true">
                {row.source === undefined || titleColumn === undefined ? <Skeleton shape="text" /> : (
                    <>
                        {stackedHead(<div className="starci-core-data-table-list-title">{bone(row.source, titleColumn)}</div>, (column) => bone(row.source as Row, column))}
                        <div className="starci-core-data-table-list-meta">{factColumns.map((column) => listValue(column, bone(row.source as Row, column)))}</div>
                    </>
                )}
            </div>) : null}
            {failed ? <div className="starci-core-data-table-placeholder" data-grammar-table-error="true"><ErrorView error={error} /></div> : null}
            {!isLoading && !failed && rows.length === 0 ? <div className="starci-core-data-table-placeholder" data-grammar-table-empty="true">{emptyContent}</div> : null}
            {entries.map(({ group, row }) => group !== undefined
                ? <div key={`group-${group.id}`} role="presentation" className="starci-core-data-table-list-group"><span>{group.label}</span>{group.fact === undefined ? null : <span>{group.fact}</span>}</div>
                : row === undefined ? null : listRow(row))}
            {showTotals ? (
                <div role="listitem" className="starci-core-data-table-list-row starci-core-data-table-list-totals" data-grammar-table-totals="true">
                    <div className="starci-core-data-table-list-title">{totals.label}</div>
                    <div className="starci-core-data-table-list-meta">
                        {otherColumns.filter((column) => totals.values[column.id] !== undefined).map((column) => (
                            <span key={column.id} className="starci-core-data-table-list-value" data-grammar-table-column-id={column.id}>
                                <span className="starci-core-data-table-secondary-label">{column.label}</span> {totals.values[column.id]}
                            </span>
                        ))}
                    </div>
                </div>
            ) : null}
        </div>
    )
    const cardRow = (row: Row) => {
        const title = cardTitleColumn === undefined ? null : renderCell(row, cardTitleColumn.id)
        const pressKeys = row.href !== undefined ? {} : { tabIndex: 0, onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onRowAction?.(row.id) } } }
        return (
            <div
                key={row.id}
                role="listitem"
                className="starci-core-data-table-card"
                data-grammar-table-card="true"
                data-grammar-selected={selectionMode !== "none" && isRowSelected(row.id) ? "true" : "false"}
                data-grammar-table-row-pressable={onRowAction !== undefined || row.href !== undefined || selecting ? "true" : "false"}
                data-grammar-table-row-link={row.href === undefined ? "false" : "true"}
                {...(selectableList ? { "data-grammar-table-row-selectable": "true" } : {})}
                {...(row.edgeTone === undefined ? {} : { "data-edge-tone": row.edgeTone })}
                {...(row.groundTone === undefined ? {} : { "data-ground-tone": row.groundTone })}
                {...(onRowAction === undefined ? {} : { onClick: () => onRowAction(row.id), ...pressKeys })}
                {...selectionHandlers(row)}
            >
                {stackedHead((
                    <div className="starci-core-data-table-card-title" {...(selectableList ? { "data-grammar-list-select-host": "true" } : {})}>
                        {selectableList ? (
                            <label className="starci-core-data-table-list-select" data-grammar-list-select="true" onClick={(event) => event.stopPropagation()}>
                                <input type="checkbox" checked={isRowSelected(row.id)} onChange={() => toggleRow(row.id)} aria-label={selectRowLabel?.(row) ?? row.id} />
                                <span className="starci-core-data-table-list-mark" aria-hidden="true">
                                    <HeroCheck />
                                </span>
                            </label>
                        ) : null}
                        {orderMark(row)}
                        {row.href === undefined ? title : (
                            <HeroLink
                                className="starci-core-link starci-core-data-table-list-link"
                                data-grammar-link-content="text"
                                data-grammar-link-variant="plain"
                                data-grammar-table-row-anchor="true"
                                href={row.href}
                            >
                                {title}
                            </HeroLink>
                        )}
                    </div>
                ), (column) => renderCell(row, column.id))}
                {cardOtherColumns.length === 0 ? null : (
                    <dl className="starci-core-data-table-card-fields">
                        {cardOtherColumns.map((column) => (
                            <div key={column.id} className="starci-core-data-table-card-field" data-grammar-table-column-id={column.id}>
                                <dt className="starci-core-data-table-card-label">{column.label}</dt>
                                <dd className="starci-core-data-table-card-value" {...(column.isNumeric === true ? { "data-grammar-table-numeric": "true" } : {})}>{renderCell(row, column.id)}</dd>
                            </div>
                        ))}
                    </dl>
                )}
                {stackedDetail(row)}
            </div>
        )
    }
    const cardsBody = (
        <div ref={scrollRef} className="starci-core-data-table-cards" role="list" aria-label={label} aria-busy={isLoading || undefined} data-grammar-table-state={state} {...(selectableList ? { "data-grammar-selecting": selecting ? "true" : "false" } : {})}>
            {isLoading ? skeletonRows.map((row) => <div key={row.id} role="listitem" className="starci-core-data-table-card" data-grammar-table-card="true" data-grammar-skeleton="true">
                {row.source === undefined || cardTitleColumn === undefined ? <><Skeleton shape="text" /><Skeleton shape="text" /></> : (
                    <>
                        {stackedHead(<div className="starci-core-data-table-card-title">{bone(row.source, cardTitleColumn)}</div>, (column) => bone(row.source as Row, column))}
                        {cardOtherColumns.length === 0 ? null : (
                            <dl className="starci-core-data-table-card-fields">
                                {cardOtherColumns.map((column) => (
                                    <div key={column.id} className="starci-core-data-table-card-field" data-grammar-table-column-id={column.id}>
                                        <dt className="starci-core-data-table-card-label">{column.label}</dt>
                                        <dd className="starci-core-data-table-card-value">{bone(row.source, column)}</dd>
                                    </div>
                                ))}
                            </dl>
                        )}
                    </>
                )}
            </div>) : null}
            {failed ? <div className="starci-core-data-table-placeholder" data-grammar-table-error="true"><ErrorView error={error} /></div> : null}
            {!isLoading && !failed && rows.length === 0 ? <div className="starci-core-data-table-placeholder" data-grammar-table-empty="true">{emptyContent}</div> : null}
            {entries.map(({ group, row }) => group !== undefined
                ? <div key={`group-${group.id}`} role="presentation" className="starci-core-data-table-list-group"><span>{group.label}</span>{group.fact === undefined ? null : <span>{group.fact}</span>}</div>
                : row === undefined ? null : cardRow(row))}
            {showTotals ? (
                <div role="listitem" className="starci-core-data-table-card starci-core-data-table-card-totals" data-grammar-table-card="true" data-grammar-table-totals="true">
                    <div className="starci-core-data-table-card-title">{totals.label}</div>
                    <dl className="starci-core-data-table-card-fields">
                        {cardOtherColumns.filter((column) => totals.values[column.id] !== undefined).map((column) => (
                            <div key={column.id} className="starci-core-data-table-card-field" data-grammar-table-column-id={column.id}>
                                <dt className="starci-core-data-table-card-label">{column.label}</dt>
                                <dd className="starci-core-data-table-card-value" data-grammar-table-numeric="true">{totals.values[column.id]}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            ) : null}
        </div>
    )
    const selectionStatus = selectableList && selectedCountLabel !== undefined
        ? <span className="starci-core-visually-hidden" role="status" aria-live="polite">{selecting ? selectedCountLabel(selectedCount) : ""}</span>
        : null
    const table = (
        <HeroTable
            aria-busy={isLoading || undefined}
            className="starci-core-data-table"
            variant="secondary"
            data-component="DataTable"
            data-tier="branch"
            data-grammar-table-state={state}
            data-grammar-table-sticky={stickyHeader ? "true" : "false"}
            data-grammar-table-bounded={maxBlockSize === undefined ? "false" : "true"}
            data-grammar-table-narrow={narrow ? "true" : "false"}
            data-grammar-table-editors={hasEditors ? "true" : "false"}
            data-grammar-table-fit={shown.length <= FIT_COLUMNS ? "true" : "false"}
            data-grammar-table-sized={hasSizes ? "true" : "false"}
            data-grammar-table-resizable={resizable ? "true" : "false"}
            data-grammar-table-list={isList ? "true" : "false"}
            data-grammar-table-cards={isCards ? "true" : "false"}
            data-grammar-table-fill={fill ? "true" : "false"}
            {...(fills > 1 ? { style: { "--_col-fills": fills } as CSSProperties } : {})}
        >
            <Stand isRaised>
            {isList ? listBody : isCards ? cardsBody : <HeroTable.ScrollContainer ref={scrollRef} className="starci-core-data-table-scroll" data-grammar-table-scroll="true" {...(overflows ? { tabIndex: 0, role: "region", "aria-label": label, "data-grammar-table-overflows": "true" } : {})} style={scrollStyle} onKeyDownCapture={onCellKeyDown}>
                {resizable ? <HeroTable.ResizableContainer onResizeEnd={onResizeEnd}>{content}</HeroTable.ResizableContainer> : content}
            </HeroTable.ScrollContainer>}
            {scrollHint !== undefined && !isStacked && !isLoading && !failed && rows.length > 0 && overflows ? (
                <p className="starci-core-data-table-scroll-hint" data-grammar-table-scroll-hint="true">{scrollHint}</p>
            ) : null}
            {selectionStatus}
            {footer === undefined || isLoading || failed ? null : (
                <HeroTable.Footer className="starci-core-data-table-footer" data-grammar-table-footer="true">
                    <PaneHostContext.Provider value="table-footer">{footer}</PaneHostContext.Provider>
                </HeroTable.Footer>
            )}
            </Stand>
        </HeroTable>
    )
    return table
}
