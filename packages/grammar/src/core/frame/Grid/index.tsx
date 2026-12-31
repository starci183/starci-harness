import { Children, type ReactNode } from "react"
import { FormGrid, type FormGridColumns, type FormGridGap } from "../FormGrid/index.js"
import { PrimaryRailLayout, type PrimaryRailLayoutProps } from "../PrimaryRailLayout/index.js"
import { FeaturedSurface } from "../../surfaceContext.js"
import type { NoChildren } from "../../tier.js"

/**
 * The most cards a row of a `cards` grid holds once its width allows; below that it holds fewer. `balanced` (0.36.2) picks the cap from the number of
 * cards so the last row is never one orphan: 5 or 6 cards cap at 3 (3 + 2, 3 + 3), 7 or 8 at 4 (4 + 3, 4 + 4), up to 4 cards at their own count.
 */
export type GridCardColumns = 2 | 3 | 4 | 5 | "balanced"

/** The column cap a `balanced` grid of `count` cards takes. */
export const balancedColumns = (count: number): 2 | 3 | 4 => count <= 2 ? 2 : count <= 3 ? 3 : count === 4 ? 4 : count <= 6 ? 3 : 4

type GridCardsProps = {
    /** Peer cards of one collection: equal tracks, the inline gap on both axes. */
    readonly kind: "cards"
    readonly children: ReactNode
    /** The most cards per row. Omit it to fit as many tracks of the card minimum as the width holds. */
    readonly columns?: GridCardColumns
    /** The space between cards: `card` (default; the card gap, 16 on a phone and 24 from 48rem) or `inline` (8, tiles). */
    readonly gap?: "card" | "inline"
    /** `stretch` (default): every card of a row takes the height of the tallest. `start`: each card keeps its own height. */
    readonly align?: "stretch" | "start"
    /**
     * The track floor (0.47.1). `card` (default): 16rem, so a phone holds one card per row. `tile`: 9rem, for small peers (a product, a table, a
     * provider) that stand two to a row on a 390 phone and as many as the width holds on a wide page; `columns` still caps the row. A card in a
     * `tile` grid keeps its own touch targets: the floor narrows the track, never the control. Cells that are all bare `Image`s hold no words, so in a
     * host too narrow for three tracks of 9rem they stand three to a row (never under 5rem each).
     */
    readonly size?: "card" | "tile"
}

type GridFormProps = {
    /** The fields of one form, through the form layout: labels, controls and messages on shared rows. */
    readonly kind: "form"
    readonly children: ReactNode
    readonly columns?: FormGridColumns
    /** `section` (default, 32) between the fields of a form; `row` (16) between the fields of one repeated row under its own name. */
    readonly gap?: FormGridGap
    /** `beside`: names in one column and their controls in the next, 8 apart, one field per row (a list of keys). Default `above`. */
    readonly labels?: "above" | "beside"
}

type GridMainRailProps = Omit<PrimaryRailLayoutProps, "className"> & {
    /** Dominant content and one subordinate rail, the region gap between them on both axes. */
    readonly kind: "main-rail"
}

type GridWeekProps = {
    /** A dated event agenda, or one summary per day; the kind owns its responsive tracks and spacing (both the inline gap). */
    readonly kind: "week" | "week-summary"
    readonly label: string
    /** Seven consecutive days in reading order, including the days with no entries. */
    readonly children: ReactNode
}

type GridSectionsProps = {
    /** Independent named working regions; each child keeps its own heading owner. */
    readonly kind: "sections"
    readonly children: ReactNode
}

type GridPairProps = NoChildren & {
    /** Two portions of one reading, comparison or showcase unit, in reading order. */
    readonly kind: "pair"
    readonly leading: ReactNode
    readonly trailing: ReactNode
    /**
     * What the two portions are: `equal` (default; two equal peers) or `narrative-media`
     * (narrative copy beside a wider media, demo or summary frame: 5/7 tracks from 48rem).
     */
    readonly relation?: "equal" | "narrative-media"
}

type GridFeaturedProps = NoChildren & {
    /** One focus between two symmetric supporting groups, in reading order. */
    readonly kind: "featured"
    readonly leading: ReactNode
    readonly featured: ReactNode
    readonly trailing: ReactNode
}

export type GridKind = "cards" | "form" | "main-rail" | "week" | "week-summary" | "sections" | "pair" | "featured"
export type GridProps = GridCardsProps | GridFormProps | GridMainRailProps | GridWeekProps | GridSectionsProps | GridPairProps | GridFeaturedProps

const RelatedRegions = (props: GridSectionsProps | GridPairProps | GridFeaturedProps) => (
    <div
        className="starci-core-grid-relations"
        data-component="Grid"
        data-tier="frame"
        data-grammar-grid-kind={props.kind}
        {...(props.kind === "pair" ? { "data-grammar-grid-relation": props.relation ?? "equal" } : {})}
    >
        <div className="starci-core-grid-regions">
            {props.kind === "sections" ? props.children : (
                <>
                    <div data-grammar-grid-slot="leading">{props.leading}</div>
                    {props.kind === "featured" ? <div data-grammar-grid-slot="featured"><FeaturedSurface>{props.featured}</FeaturedSurface></div> : null}
                    <div data-grammar-grid-slot="trailing">{props.trailing}</div>
                </>
            )}
        </div>
    </div>
)

const WeekGrid = ({ kind, label, children }: GridWeekProps) => {
    if (process.env.NODE_ENV !== "production" && Children.count(children) !== 7) throw new Error("GRID_WEEK_REQUIRES_SEVEN_DAYS: supply seven consecutive day regions, including empty days")
    return (
        <div
            aria-label={label}
            role="region"
            className="starci-core-grid-week"
            data-component="Grid"
            data-tier="frame"
            data-grammar-grid-kind={kind}
        >
            <div className="starci-core-grid-week-days">{children}</div>
        </div>
    )
}

/**
 * Use when things stand side by side and their relation names the layout (`kind`); not for a list in one column: `Section`, or panes that scroll alone: `PaneGrid`.
 *
 * A two-dimensional layout named by what it lays out. `cards` is the Grammar's card grid; `form` is the form layout
 * and `main-rail` the primary-and-rail layout, so each layout has one owner and the app names it by kind. No kind takes a class; a gap, where a kind has a choice, is named by relation.
 */
export const Grid = (props: GridProps) => {
    if (props.kind === "form") {
        const { kind, ...form } = props
        return <FormGrid {...form} />
    }
    if (props.kind === "main-rail") {
        const { kind, ...layout } = props
        return <PrimaryRailLayout {...layout} />
    }
    if (props.kind === "sections" || props.kind === "pair" || props.kind === "featured") return <RelatedRegions {...props} />
    if (props.kind !== "cards") return <WeekGrid {...props} />
    return (
        <div
            className="starci-core-grid"
            data-component="Grid"
            data-tier="frame"
            data-grammar-grid-kind="cards"
            data-grammar-grid-columns={props.columns === undefined ? "fit" : props.columns === "balanced" ? String(balancedColumns(Children.toArray(props.children).length)) : String(props.columns)}
            data-grammar-grid-gap={props.gap ?? "card"}
            data-grammar-grid-align={props.align ?? "stretch"}
            data-grammar-grid-size={props.size ?? "card"}
        >
            {props.children}
        </div>
    )
}
