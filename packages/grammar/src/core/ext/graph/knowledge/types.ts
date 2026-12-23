import type { GroupTone } from "../../../groupTones.js"
import type { GraphTone } from "../types.js"

/**
 * What a mark is, a closed set the app picks from. A knowledge base names `document` (a source: a rounded square filled in its cluster's wash, bordered in
 * its tone), `fact` (read from one: a solid dot in its cluster's tone) and `question` (something asked that the knowledge does not answer yet: a ring in the
 * danger tone, whatever its cluster's tone); a learning roadmap names `concept` (an idea to learn, a round bubble filled in a deeper wash) and `pattern`
 * (a way of putting concepts to work, a double ring).
 */
export type KnowledgeKind = "document" | "fact" | "question" | "concept" | "pattern"

/** How up to date a bubble is; the app says it in its own words (`stateLabels`). */
export type KnowledgeState = "ready" | "pending" | "stale" | "error"

/** A topic: a cluster of bubbles with a name. */
export interface KnowledgeCluster {
    readonly id: string
    readonly name: string
    /**
     * The tone of its bubbles; left out, the clusters take the group tones in turn (`group-1` to `group-10`, then muted). An app whose list can be filtered
     * names it (`groupToneAt` of the cluster's place in the whole list), so a topic keeps its colour. In the placed layout a `danger` cluster's region is outlined in the danger tone.
     */
    readonly tone?: GraphTone | GroupTone
    /** One caption line under the cluster's name (the app's words: "asked 3 times, no document yet"). */
    readonly note?: string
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
    /**
     * Where the item stands in the app's own plane (an embedding projected to two dimensions, any scale). When any item of the map has a place, the map is
     * laid out by place (`layoutPlaced`): each cluster a labelled region around its items; an item with none stands by its cluster's placed items.
     */
    readonly place?: { readonly x: number; readonly y: number }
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
    /**
     * Fires with a cluster's id when its name (and, in the placed layout, its region) is pressed or opened with Enter or Space; left out, the names are
     * plain text. Its accessible name is the cluster's name and its note.
     */
    readonly onOpenCluster?: (id: string) => void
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
    /**
     * A cluster to bring into view (a topic picked in a list beside the map): whenever it changes to a cluster that stands on the map, the view zooms and
     * pans so that cluster's region (placed layout) or its bubbles and name (grid layout) fill the canvas, never past 100% nor under the readable floor.
     * Left out, or back to undefined, the view stays where the reader left it.
     */
    readonly focusClusterId?: string
    /** Shown instead of the map when there are no bubbles. */
    readonly emptyLabel?: string
    /** True while the data is fetched: a skeleton with no text. */
    readonly isLoading?: boolean
}

/**
 * One item of a `KnowledgeLanes` roadmap: a `KnowledgeItem` (its `weight` is not drawn here) with the two things the lanes show of it. An item with a
 * `number` is a "ready" one (a lesson that is written): its chip is success-tinted and leads with the number in the round 20 IconTile.
 */
export interface KnowledgeLanesItem extends KnowledgeItem {
    /** A lesson's number, drawn in a round 20px IconTile instead of the kind glyph; items with a number are the "ready" ones. */
    readonly number?: number
    /** One sentence shown in the detail card. */
    readonly description?: string
}

/** Every word a `KnowledgeLanes` draws; all of them the app's, in its own language. */
export interface KnowledgeLanesWords {
    /** The header of the first column (the clusters), e.g. "Group". */
    readonly cluster: string
    /** A step column's header, e.g. `(s) => \`Step ${s}\``; also the caption of an item's step on a phone. Steps count from 0. */
    readonly step: (step: number) => string
    /** Under a cluster's name: how many of its items are ready, e.g. "3 / 15". */
    readonly count: (ready: number, total: number) => string
    /** The detail card's list of prerequisites, e.g. "Learn first". */
    readonly requires: string
    /** The detail card's list of the items this one unlocks, e.g. "Unlocks". */
    readonly unlocks: string
    /** Stands in for an empty `requires` or `unlocks` list. */
    readonly none: string
    /** The detail card's button for an item that opens (not `disabled`). */
    readonly open: string
    /** The badge of a `disabled` item (a lesson not written yet), in its chip's name and in the detail card. */
    readonly soon: string
    /** The detail card's words while nothing is selected. */
    readonly hint: string
    /** The toggle that shows only the items with a `number`. */
    readonly readyOnly: string
    /** The toggle that shows every item. */
    readonly all: string
}

export interface KnowledgeLanesProps {
    /** Names the roadmap for assistive technology. */
    readonly label: string
    /** The rows, one per cluster, in the order given. A cluster with no item still draws its row. */
    readonly clusters: readonly KnowledgeCluster[]
    readonly items: readonly KnowledgeLanesItem[]
    /** Directed, whatever `directed` says: `from` is a prerequisite of `to`. A link to an unknown id is ignored. They decide each item's step (`stepsOf`). */
    readonly links: readonly KnowledgeLink[]
    readonly words: KnowledgeLanesWords
    /** The kind in a chip's accessible name and in the detail card, in the app's language; give the kinds the roadmap uses. */
    readonly kindLabels?: Readonly<Partial<Record<KnowledgeKind, string>>>
    /** Fires from the detail card's `open` button; never for a `disabled` item. */
    readonly onOpen?: (id: string) => void
    /**
     * The selected item, for an app that jumps here from elsewhere (another tab): when it changes the roadmap selects that item and scrolls its chip
     * into view. The reader's own selections reach the app through `onSelect`.
     */
    readonly selectedId?: string
    /** Fires when the reader selects an item (click, Enter, a chip of the detail card) or clears the selection (Escape, a click on an empty spot). */
    readonly onSelect?: (id: string | undefined) => void
    /** True while the data is fetched: a skeleton with no text. */
    readonly isLoading?: boolean
    /** Shown instead of the grid when there are no items. */
    readonly emptyLabel?: string
}
