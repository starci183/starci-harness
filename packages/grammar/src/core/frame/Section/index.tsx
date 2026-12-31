"use client"

import { useSharedTrail } from "../../sharedTrail.js"
import { useId, type ReactNode } from "react"
import { BandInkScope } from "../../bandInkContext.js"
import { ListRow, hasLongMeta } from "../../composite/ListRow/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { SectionDepthScope } from "../../nestedBlockContext.js"
import { SectionFilterContext } from "../../sectionFilterContext.js"
import { Sublabel } from "../../leaf/Sublabel/index.js"
import { FigureCells, figureItems } from "./FigureCells.js"
import { ErrorView, LOADING_ROWS, type ErrorData } from "../../loadingState.js"
import { LoadingScope, useIsLoading } from "../../regionScope.js"
import { PaneHostContext, usePageChrome } from "../../paneContext.js"
import type { Figure, ListRowData } from "../../surfaceCardData.js"
import type { NoChildren } from "../../tier.js"
import { SectionCaption, SectionHead, type SectionHeadProps } from "./head.js"
import { Stand } from "../../standingContext.js"

export type { SectionConnection, SectionConnectionEnd, SectionHeadingLevel, SectionHeadProps } from "./head.js"

/** One row of a list section: the `ListRowData` a Board item has too, drawn by the same `ListRow`. */
export type SectionRow = ListRowData

/**
 * Full-width page section role (A19-17, Q10=B): states the content role of a top-level page section, never a colour,
 * surface, or pixel look.
 * - `content`: primary reading or document flow (`--background` / `--foreground`); adjacent `content` bands under
 *   `Page chrome="document"` alternate automatically onto `--surface-secondary` with `--grammar-seam-width` seams in CSS;
 * - `callout`: high-contrast emphasis or commitment region (`--foreground` / `--background`);
 * - `brand`: brand call-to-action region (`--accent` / `--accent-foreground`, Principle 6: brand role only).
 *
 * Each role spans the page width, centres its inner content at `--starci-core-page-measure` with horizontal page inset,
 * and keeps `overflow: visible` so sticky descendants (such as a legal or docs table of contents) continue to stick.
 */
export type SectionRole = "content" | "callout" | "brand"

type SectionRoleHost = {
    /** Full-width top-level page section role (`content`, `callout`, `brand`). Omit for an ordinary in-flow section. */
    readonly sectionRole?: SectionRole
}

type RegionSection = {
    readonly kind?: "region"
    /** What the section holds, set one row step apart under its head (proximity: a container in it takes the inline step or less). */
    readonly children: ReactNode
    /**
     * The toolbar that narrows everything the section holds (0.41.0): several lists or groups under one filter, a catalog. `Tabs kind="filter"`, a
     * `SearchField` and its `Select`s, drawn as a flat row between the head and the children, on the surface the section stands on, never a card.
     * A toolbar of one list is that list's own `filter` (`kind="list"`).
     */
    readonly filter?: ReactNode
}

type ListSection = {
    readonly kind: "list"
    /**
     * `rows` (default): title (16) with a supporting line (14), indented under the section title with p-4 at the list's edge and p-3 at a divider (0.48.0).
     * `settings` (0.48.0): the same rows flush with the section title (no indent), each a 16 title, its 14 hint and its `control` at the end (a Switch, a Select).
     * `keyValue`: each row is a key (`title`, 16, primary) and its `value` (14, secondary, at the end), so the hierarchy reads key then value. `suggestions`: what one may say, one row each, its plain text (14,
     * regular, wrapping, never truncated): a reply a message card offers takes `onPress` (it sends that text) and ends in a chevron; words to take along take a `control` that copies them.
     */
    readonly layout?: "rows" | "keyValue" | "suggestions" | "settings"
    /**
     * `aligned` (a rows list whose rows end in a time, a status chip and a command: threads, runs): the ends of every row stand in the same
     * columns down the list, one track each for the `meta` (time), the `badges` (status chip) and the commands (`action`, `menu`, the chevron), each track
     * as wide as its widest row, so the list reads as columns and never ragged; aligned lists that stand together in one column share those widths. Below 30rem of the list's width the rows keep the phone layout.
     */
    readonly trail?: "aligned"
    readonly items: readonly SectionRow[]
    /** What a list with no row says: one line and its action. */
    readonly empty: ReactNode
    /**
     * The row that narrows the list: `Tabs kind="filter"`, a `SearchField` and its `Select`s, drawn between the head and the rows as the same flat
     * wrapping row a region's `filter` draws (0.43.1).
     */
    readonly filter?: ReactNode
}

type HeadlessFigures = Pick<SectionHeadProps, "id"> & {
    /** Names a strip whose visible heading already belongs to its surrounding region. */
    readonly ariaLabel: string
} & { readonly [Key in keyof Omit<SectionHeadProps, "id">]?: never }

/** A list whose visible heading already belongs to the surrounding region (a pane head): it draws no heading and is named by `ariaLabel`. */
type HeadlessList = ListSection & HeadlessFigures

/**
 * A region whose visible heading already belongs to the page or its surrounding region (0.43.1): a catalog toolbar and its lists under the
 * page title. It draws no heading and is named by `ariaLabel`, as a headless list is.
 */
type HeadlessRegion = RegionSection & HeadlessFigures

type FiguresSection = NoChildren & {
    readonly kind: "figures"
    readonly items: readonly Figure[]
} & ((SectionHeadProps & { readonly ariaLabel?: never }) | HeadlessFigures)

/** The status every section takes from its read. */
type SectionStatus = {
    /**
     * The first read has no data yet. The head keeps its title and draws `meta` and
     * `action` as geometry, and the caption below the body as a skeleton line; the count is hidden; the rows are drawn from the rows given (the block's same-shape placeholder)
     * or a default few; a region's children follow. A refresh that already has data is not loading. Inside a loading
     * region the section follows the region.
     */
    readonly isLoading?: boolean
    /** The read failed: the head stays and this takes the place of the body. Loading comes first, then error, then empty. */
    readonly error?: ErrorData
    /**
     * The section fills the height its host gives it (a cell of a stretched grid): the body (a `DataTable fill`, a `SurfaceCard height="fill"`) takes what the head and the caption leave.
     * A section without it keeps its own height.
     */
    readonly fill?: boolean
}

/** The one line under the body. */
type SectionCaption = {
    /**
     * One muted 12 line under the section's body: what a lone table, list or chart shows, its source or its period. The table, list
     * or chart is the surface and the section is its head and caption, never a card around it (lint `card-is-object`).
     * A caption is read after the body, so an instruction is never one: it is the `description`, under the title (or a field's own description).
     */
    readonly caption?: string
}

/** No Sublabel: every form that carries a Label or is headless takes none (the types refuse a Label and a Sublabel together). */
type NoSublabel = { readonly sublabel?: never }

/**
 * A GROUP inside a labelled section (0.37.7): it is named by a Sublabel (12 / 500 muted) set 8px above its body, never by a second Label. A section has
 * exactly ONE Label; sibling groups stand 32px apart. `sublabel` and `title` are never given together.
 */
type SublabelSection = (RegionSection | ListSection) & {
    readonly sublabel: string
    readonly id?: string
} & { readonly [Key in keyof Omit<SectionHeadProps, "id">]?: never } & { readonly ariaLabel?: never }

export type SectionProps = SectionStatus & SectionCaption & SectionRoleHost & (
    | (SectionHeadProps & NoSublabel & (RegionSection | ListSection))
    | (HeadlessList & NoSublabel)
    | (HeadlessRegion & NoSublabel)
    | (FiguresSection & NoSublabel)
    | SublabelSection
)

/**
 * The placeholder row of a list that has no row to measure yet (0.48.0), in the shape its layout's real rows take, so the skeleton is the loaded list's box: a
 * `rows` row is a label over a line, a `keyValue` row a key and its value, a `settings` row a label, its hint and the control at the end, a `suggestions`
 * row one line. A block that knows more (a leading mark, a meta) passes its same-shape placeholder rows as `items`.
 */
const placeholderRow = (layout: ListSection["layout"], index: number): SectionRow => {
    const id = `loading-${String(index)}`
    if (layout === "keyValue") return { id, title: " ", value: " " }
    if (layout === "settings") return { id, title: " ", description: " ", control: <span /> }
    if (layout === "suggestions") return { id, title: " " }
    return { id, title: " ", description: " " }
}

const listRows = (props: ListSection, isLoading: boolean) => {
    if (isLoading && props.items.length === 0) {
        return Array.from({ length: LOADING_ROWS }, (_, index) => <ListRow key={index} row={placeholderRow(props.layout, index)} isLoading />)
    }
    return props.items.map((row) => <ListRow key={row.id} row={row} isLoading={isLoading} />)
}

/**
 * The flat row that narrows a section's body (a list's rows, or everything a region holds): its peers side by side, never a card. One wrapping
 * row in the order given (tabs, then the search, then the selects), the controls on one bottom edge: the tabs hug their labels, the search
 * grows into what is left, each select keeps its own width. Below the narrow step (the row's own width under 48rem) the peers stack, each
 * the row's full width. A list's filter and a region's are this one row.
 */
export const FilterRow = ({ filter, isLoading }: { readonly filter: ReactNode; readonly isLoading: boolean }) => filter === undefined ? null : (
    <div className="starci-core-section-filter">
        <PaneHostContext.Provider value="section-filter">
            <SectionFilterContext.Provider value={true}>
                {isLoading ? <SkeletonPlaceholder shape="block">{filter}</SkeletonPlaceholder> : filter}
            </SectionFilterContext.Provider>
        </PaneHostContext.Provider>
    </div>
)

const ListBody = ({ list, isLoading, error }: { readonly list: ListSection; readonly isLoading: boolean; readonly error: ErrorData | undefined }) => {
    const isAligned = list.trail === "aligned" && (list.layout === undefined || list.layout === "rows")
    const rows = useSharedTrail<HTMLOListElement & HTMLUListElement>(isAligned && !isLoading && list.items.length > 0)
    const ordered = list.items.length > 0 && list.items.every((item) => item.leading?.position !== undefined || item.leading?.step !== undefined)
    const Rows = ordered ? "ol" : "ul"
    const filter = <FilterRow filter={list.filter} isLoading={isLoading} />
    if (!isLoading && error !== undefined) return <>{filter}<ErrorView error={error} /></>
    return (
        <>
            {filter}
            {!isLoading && list.items.length === 0 ? list.empty : (
                <Rows
                    ref={rows}
                    className="starci-core-section-list"
                    role="list"
                    aria-busy={isLoading || undefined}
                    data-grammar-list="true"
                    {...(list.layout === "keyValue" || list.layout === "suggestions" || list.layout === "settings" ? { "data-grammar-list-layout": list.layout } : {})}
                    {...(isAligned ? { "data-grammar-list-trail": "aligned" } : {})}
                >
                    <Stand isRaised list={{ layout: list.layout ?? "rows", isMetaUnder: list.items.some(hasLongMeta) }}>{listRows(list, isLoading)}</Stand>
                </Rows>
            )}
        </>
    )
}

/**
 * Use when a named part of a page holds a list, facts, figures or a region (never a card round them); not when it is one object with a face of its own: `SurfaceCard`.
 *
 * A named part of a page: a real `<section>` landmark with no surface, border or padding, headed by its own title.
 * The title is the heading and the landmark's name, so there is no free heading to place and no label to repeat.
 * Its head, its filter and its body are blocks under one heading: one row step apart (the section step before 0.27),
 * one step closer than the region step a section keeps from its siblings (the proximity law).
 *
 * `kind="region"` (the default) holds `children`, with an optional flat `filter` row that narrows all of them (a catalog of several lists under one
 * toolbar, never a rowless card borrowed for its zones); a region whose heading the page already gives takes `ariaLabel` in place of `title`
 * (0.43.1). `kind="list"` is THE list, wherever it stands (the page canvas, a card body, a
 * drawer, a pane): rows divided by hairlines, bare, or in one surface where the list is pressed on the page. Typed `items`, an optional `layout`, an optional `filter` and a required `empty` state; its title owns the list heading and
 * accessible name.
 * `kind="figures"` is the one strip of key figures: flat, with no tile, ground or border round a figure or the strip and a hairline between two figures, wherever it stands, never a bordered card; a required `ariaLabel`
 * keeps an already-headed strip headless, while `title` gives a strip its own visible heading. Those forms cannot be mixed.
 * A table is never a card either: a `Section` (its head, its `filter`) over a flat `DataTable` whose `footer` holds the pager.
 */
export const Section = (props: SectionProps) => {
    const { eyebrow, title, description, count, isAttention, fact, meta, action, connection, headingLevel = 2, id, error, sectionRole } = props
    const isLoading = useIsLoading(props.isLoading)
    const pageChrome = usePageChrome()
    const failed = !isLoading && error !== undefined
    const headingId = useId()
    const body = (() => {
        if (props.kind === "list") return <ListBody list={props} isLoading={isLoading} error={error} />
        if (props.kind === "figures") return failed ? <ErrorView error={error} /> : <FigureCells items={figureItems(props.items, isLoading)} isLoading={isLoading} />
        const filter = <FilterRow filter={props.filter} isLoading={isLoading} />
        if (failed) return <>{filter}<ErrorView error={error} /></>
        return <>{filter}<LoadingScope isLoading={isLoading}>{props.children}</LoadingScope></>
    })()
    const content = (
        <>
            {props.sublabel === undefined ? null : <Sublabel>{props.sublabel}</Sublabel>}
            {title === undefined ? null : <SectionHead
                eyebrow={eyebrow}
                headingId={headingId}
                level={headingLevel}
                title={title}
                description={description}
                connection={connection}
                count={failed ? undefined : count}
                isAttention={isAttention}
                fact={failed ? undefined : fact}
                meta={meta}
                action={action}
                isLoading={isLoading}
            />}
            <SectionDepthScope>
                <PaneHostContext.Provider value="section">{body}</PaneHostContext.Provider>
            </SectionDepthScope>
            {failed ? null : <SectionCaption line={props.caption} isLoading={isLoading} />}
        </>
    )
    return (
        <section
            id={id}
            aria-labelledby={title === undefined ? undefined : headingId}
            aria-label={title === undefined ? props.sublabel ?? ("ariaLabel" in props ? props.ariaLabel : undefined) : undefined}
            aria-busy={isLoading ? true : undefined}
            data-grammar-loading-region={isLoading ? "true" : undefined}
            className="starci-core-section"
            data-component="Section"
            data-tier="frame"
            data-grammar-section-kind={props.kind ?? "region"}
            data-grammar-section-role={sectionRole}
            data-grammar-in-document={pageChrome?.chrome === "document" ? "true" : undefined}
            data-grammar-skeleton={isLoading ? "true" : undefined}
            data-grammar-section-fill={props.fill === true ? "true" : undefined}
            data-grammar-section-sublabel={props.sublabel === undefined ? undefined : "true"}
        >
            {sectionRole === undefined ? content : (
                <div className="starci-core-section-role-inner">
                    <BandInkScope band={sectionRole === "content" ? null : sectionRole}>{content}</BandInkScope>
                </div>
            )}
        </section>
    )
}
