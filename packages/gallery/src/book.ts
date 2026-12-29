// The book of shapes (contexts/media/shape/shots.yaml): what an address means, what a place of the menu holds and what the menu counts. Nothing here draws.
import type { LoadedShapes } from "./load.ts"
import type { ShapeFinding, ShapeKind, ShapeReview, ShapeStatus } from "./shape.ts"

/** The kinds as a reader looks for them: the page first, then what stands on it, then what opens over it, then its frame. */
export const BOOK_KINDS: readonly ShapeKind[] = ["page", "block", "overlay", "layout"]

/** The order a coordinator reads them: what is wrong, what the owner must answer, what is to be looked at again, what waits, what nobody looked at, what is done. */
export const BOOK_STATUSES: readonly ShapeStatus[] = ["open", "owner", "stale", "waiting", "none", "reviewed"]

/** One entry of the menu that shows things: a kind, a review status, an area, or the flows. */
export type Place =
    | { readonly type: "kind"; readonly kind: ShapeKind }
    | { readonly type: "status"; readonly status: ShapeStatus }
    | { readonly type: "area"; readonly area: string }
    | { readonly type: "flows" }

/** What an address of the book names: a place of the menu, or a thing and perhaps one shape of it. */
export interface Address {
    readonly place: Place | null
    readonly thing: string | null
    readonly shape: string | null
}

const NOWHERE: Address = { place: null, thing: null, shape: null }

/** The part of the address after `#/shapes/` of a place; it is also the menu's id of it. */
export function addressOf(place: Place): string {
    if (place.type === "kind") return `${place.kind}s`
    if (place.type === "status") return `status/${place.status}`
    return place.type === "area" ? `area/${place.area}` : "flows"
}

/** Reads the part of the address after `#/shapes/`; what names nothing reads as the start of the book. */
export function readAddress(address: string): Address {
    const [first = "", second, third] = address.split("/").filter((part) => part !== "")
    const kind = BOOK_KINDS.find((one) => `${one}s` === first)
    if (kind !== undefined) {
        return second === undefined ? { ...NOWHERE, place: { type: "kind", kind } } : { place: null, thing: `${first}/${second}`, shape: third ?? null }
    }
    if (first === "flows") return { ...NOWHERE, place: { type: "flows" } }
    if (first === "area" && second !== undefined) return { ...NOWHERE, place: { type: "area", area: second } }
    const status = BOOK_STATUSES.find((one) => one === second)
    return first === "status" && status !== undefined ? { ...NOWHERE, place: { type: "status", status } } : NOWHERE
}

/** A 404 or an error page: nobody comes for it, so it stands last. */
const isSystem = (thing: LoadedShapes): boolean => /NotFound|Error/u.test(thing.name)

const inOrder = (one: LoadedShapes, other: LoadedShapes): number =>
    Number(isSystem(one)) - Number(isSystem(other)) || (one.area ?? "").localeCompare(other.area ?? "") || one.title.localeCompare(other.title)

const isAt = (thing: LoadedShapes, place: Place): boolean => {
    if (place.type === "kind") return thing.kind === place.kind
    if (place.type === "status") return thing.status === place.status
    return place.type === "area" && thing.area === place.area
}

export interface KindGroup {
    readonly kind: ShapeKind
    readonly things: readonly LoadedShapes[]
}

/** What a place shows, kind by kind; a search looks through every thing, whatever the place. */
export function groupsIn(things: readonly LoadedShapes[], place: Place, query: string): readonly KindGroup[] {
    const needle = query.trim().toLowerCase()
    const found = things.filter((thing) => (needle === "" ? isAt(thing, place) : thing.name.toLowerCase().includes(needle) || thing.title.toLowerCase().includes(needle)))
    return BOOK_KINDS.flatMap((kind) => {
        const ofKind = found.filter((thing) => thing.kind === kind).sort(inOrder)
        return ofKind.length === 0 ? [] : [{ kind, things: ofKind }]
    })
}

/** The list "previous" and "next" of one thing walk: the place it was opened from, else its kind. */
export function walkOf(things: readonly LoadedShapes[], place: Place, id: string): readonly LoadedShapes[] {
    const listed = groupsIn(things, place, "").flatMap((group) => group.things)
    if (listed.some((thing) => thing.id === id)) return listed
    const thing = things.find((one) => one.id === id)
    return thing === undefined ? [] : groupsIn(things, { type: "kind", kind: thing.kind }, "").flatMap((group) => group.things)
}

export interface Counts {
    /** The kinds that have things, in the menu's order. */
    readonly kinds: readonly (readonly [ShapeKind, number])[]
    readonly statuses: Readonly<Record<ShapeStatus, number>>
    readonly areas: readonly string[]
}

/** The numbers of the menu. */
export function countsOf(things: readonly LoadedShapes[]): Counts {
    const statuses: Record<ShapeStatus, number> = { open: 0, owner: 0, stale: 0, waiting: 0, none: 0, reviewed: 0 }
    for (const thing of things) statuses[thing.status] += 1
    return {
        kinds: BOOK_KINDS.flatMap((kind) => {
            const count = things.filter((thing) => thing.kind === kind).length
            return count === 0 ? [] : [[kind, count] as const]
        }),
        statuses,
        areas: [...new Set(things.flatMap((thing) => (thing.area === null ? [] : [thing.area])))].sort(),
    }
}

/** Where the book opens: the pages, else the first kind there is. */
export const defaultPlace = (things: readonly LoadedShapes[]): Place => ({ type: "kind", kind: countsOf(things).kinds[0]?.[0] ?? "page" })

/** The most places the bar of a phone holds beside "more". */
const BAR_PLACES = 4

/**
 * The bar of a phone: the places asked for, and behind "more" whatever else the menu has. A bar of two repeats them in "more", since the Grammar's bar
 * holds three places at least; one place needs no bar.
 */
export function bottomPlaces<T>(first: readonly T[], all: readonly T[]): { readonly items: readonly T[]; readonly more: readonly T[] } | null {
    const items = first.slice(0, BAR_PLACES)
    const more = all.filter((place) => !items.includes(place))
    if (items.length + more.length < 2) return null
    return { items, more: items.length === 2 && more.length === 0 ? items : more }
}

/** The findings the last round does not hold open: fixed, kept, or open in a round that is over. */
export const settledOf = (review: ShapeReview | null): readonly ShapeFinding[] => (review === null ? [] : review.findings.filter((finding) => !review.open.some((open) => open.says === finding.says && open.shape === finding.shape)))

/** Parts said one after another, each ended once; what is absent is left out. */
export const sentences = (parts: readonly (string | null)[]): string =>
    parts
        .filter((part): part is string => part !== null && part !== "")
        .reduce((all, part) => (all === "" ? part : `${all}${/[.!?…]$/u.test(all) ? "" : "."} ${part}`), "")

/** When the last picture was taken, in milliseconds; null when there is none. */
export const takenAtOf = (things: readonly LoadedShapes[]): number | null => {
    const times = things.flatMap((thing) => (thing.takenAt === null ? [] : [thing.takenAt]))
    return times.length === 0 ? null : Math.max(...times)
}
