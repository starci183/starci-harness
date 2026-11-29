import type { GraphTone } from "../types.js"

/**
 * What a bubble is, a closed set the app picks from. A knowledge base names `document` (a source, filled in its cluster's wash) and `fact` (read from one,
 * a ring); a learning roadmap names `concept` (an idea to learn, filled in a deeper wash) and `pattern` (a way of putting concepts to work, a double ring).
 */
export type KnowledgeKind = "document" | "fact" | "concept" | "pattern"

/** How up to date a bubble is; the app says it in its own words (`stateLabels`). */
export type KnowledgeState = "ready" | "pending" | "stale" | "error"

/** A topic: a cluster of bubbles with a name. */
export interface KnowledgeCluster {
    readonly id: string
    readonly name: string
    /** The tone of its bubbles; left out, the clusters take the tones in turn. */
    readonly tone?: GraphTone
}

/** A document or a fact. */
export interface KnowledgeItem {
    readonly id: string
    readonly name: string
    readonly kind: KnowledgeKind
    readonly clusterId: string
    /** The weight of the item (visits, uses, references: a count the app owns); it sizes the bubble. */
    readonly weight: number
    /** A fact points at the document it was read from: a line joins them. */
    readonly sourceId?: string
    readonly state?: KnowledgeState
    /**
     * Not open to the reader yet (a lesson still being written): the bubble is drawn in the muted ink, a click or Enter never reaches `onOpen`, and it is
     * left out of the keyboard order; pointing at it still shows its name card.
     */
    readonly disabled?: true
}

/**
 * Two items that belong together (a shared source, a common reader, an order of learning: the app says why); a line joins them, drawn once whichever way
 * it is given. A `directed` link ends in the graphs' open arrowhead at `to`, its point on the rim of the target bubble: read "`from` comes before `to`".
 * A pair given both ways draws one line with a head at each end that a directed link points at, so an undirected and a directed link give one head.
 */
export interface KnowledgeLink {
    readonly from: string
    readonly to: string
    /** Draw an arrowhead at `to`. */
    readonly directed?: true
}

/** One entry of the legend: a swatch and its words (the words are the app's). Give one of `kind`, `state`, `source` or `directed`. */
export interface KnowledgeLegendItem {
    readonly label: string
    readonly kind?: KnowledgeKind
    readonly state?: KnowledgeState
    /** The line from a fact to its source, or between two linked items. */
    readonly source?: true
    /** The line of a directed link, with its arrowhead. */
    readonly directed?: true
}

/** The words of the zoom controls. */
export interface KnowledgeZoomLabels {
    readonly zoomIn: string
    readonly zoomOut: string
    readonly fit: string
}

export interface KnowledgeMapProps {
    /** Names the map for assistive technology. */
    readonly label: string
    readonly clusters: readonly KnowledgeCluster[]
    readonly items: readonly KnowledgeItem[]
    /** Lines between related items, besides each item's line to its source; a pair is drawn once, with an arrowhead at each end a directed link points at. */
    readonly links?: readonly KnowledgeLink[]
    /** Fires with the id of the bubble that was clicked, opened with Enter or Space, or (touch, `linesOn: "focus"`) tapped a second time; never for a `disabled` item. */
    readonly onOpen?: (id: string) => void
    /** The words of the zoom buttons (the app's). */
    readonly zoomLabels: KnowledgeZoomLabels
    readonly legend?: readonly KnowledgeLegendItem[]
    /** The kind in a bubble's name card and its accessible name, in the app's language; give the kinds the map uses. */
    readonly kindLabels?: Readonly<Partial<Record<KnowledgeKind, string>>>
    readonly stateLabels?: Readonly<Partial<Record<KnowledgeState, string>>>
    /** The words for a weight. */
    readonly weightLabel?: (weight: number) => string
    /** The words before the source of an item in its name card. */
    readonly sourceLabel?: string
    /**
     * Draw each bubble's name under it: one caption line, cut with an ellipsis at `ITEM_NAME_WIDTH` (the room each bubble owns), and the layout keeps that
     * room so a name never meets a bubble or another name. Left out, a bubble's name shows in its name card only (a knowledge base's dense map).
     */
    readonly showNames?: true
    /**
     * When the lines are drawn. `"always"` (the default): every line at rest, the hovered bubble's lines raised. `"focus"`: no line at rest; hovering,
     * focusing or tapping a bubble draws only the lines that touch it (its prerequisites in, its dependents out, heads kept) and dims the bubbles not on
     * them. On touch with `"focus"`, the first tap on a bubble focuses it (its lines and its name card), a second tap on it opens it; a disabled bubble
     * focuses and never opens. For a map with many links (a course's roadmap), where every line at once is a web.
     */
    readonly linesOn?: "always" | "focus"
    /** The item the first view is centred on when the map is larger than its canvas (it opens at 100% on every screen); left out, the heaviest item. */
    readonly focusId?: string
    /** Shown instead of the map when there are no bubbles. */
    readonly emptyLabel?: string
    /** True while the data is fetched: a skeleton with no text. */
    readonly isLoading?: boolean
    readonly className?: string
}
