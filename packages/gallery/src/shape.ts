// The model of the gallery by shape (contexts/media/shape/record.yaml): a thing is one folder of `fe/` with a `shape.yaml`, its shapes are what it is made of. No file is
// read here (records.ts does) and nothing is drawn: the browser takes these types and the standing of a review.
export const SHOT_SIZES = ["1440", "390"] as const
/** A width a shape is drawn at. */
export type ShapeWidth = (typeof SHOT_SIZES)[number]
/** The four kinds of thing that have shapes, in the order the gallery lists them. */
export const SHAPE_KINDS = ["block", "page", "layout", "overlay"] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

export interface Shape {
    /** `<shape>`, or `<view>/<shape>`: what a finding and the address of the shape say. */
    readonly id: string
    readonly title: string
    /** What it is made of, in the words a reader sees. */
    readonly parts: readonly string[]
    /** The cases that share the shape. */
    readonly covers: readonly string[]
    /** The widths the shape stands at. */
    readonly widths: readonly ShapeWidth[]
    /** The name of the job file of its frame; empty when it has none. */
    readonly file: string
    /** Why it cannot be drawn, known before a browser is opened; null when it can be tried. */
    readonly broken: string | null
}

/** Where a part of a page stands and why (contexts/ui/structure/fold/part-place.yaml). */
export interface ShapePart {
    readonly id: string
    readonly title: string
    readonly place: string | null
    readonly why: string | null
    readonly answer: string | null
}

/** One finding of a review (contexts/media/shape/review-record.yaml). */
export interface ShapeFinding {
    readonly shape: string
    readonly says: string
    readonly fix: string | null
    readonly law: string | null
    readonly verdict: "open" | "fixed" | "kept"
    readonly why: string | null
}

/** The one look at a thing: who and when, which shapes were seen, and what was found. */
export interface ShapeReview {
    readonly by: string
    /** When the look was made (ISO time), null when it says none. */
    readonly at: string | null
    readonly seen: readonly string[]
    /** Null while the look is handed out and not written. */
    readonly findings: readonly ShapeFinding[] | null
    /** A question to the owner, removed once answered. */
    readonly ask: string | null
}

/** Where a thing stands: never looked at, handed out, a question for the owner, a finding open, a shape nobody saw, or reviewed. */
export type ShapeStatus = "none" | "waiting" | "owner" | "open" | "stale" | "reviewed"

export interface ShapeDoc {
    /** `<kind>s/<name>`: the address of the thing in the book. */
    readonly id: string
    readonly kind: ShapeKind
    /** The folder's name, or its path under `fe/` with `.` between when two folders share a name. */
    readonly name: string
    /** The folder under `fe/`. */
    readonly folder: string
    /** The app of `fe/apps` whose bundle draws it. */
    readonly app: string
    readonly title: string
    readonly area: string | null
    /** The address it is seen at. */
    readonly at: string | null
    /** The parts with their places. */
    readonly layout: readonly ShapePart[]
    readonly shapes: readonly Shape[]
    /** The options weighed. */
    readonly considered: readonly { readonly option: string; readonly chosen: boolean; readonly why: string }[]
    readonly review: ShapeReview | null
}

/** A thing with where its review stands, and each of its shapes. */
export interface LoadedShapes extends ShapeDoc {
    readonly status: ShapeStatus
    readonly states: Readonly<Record<string, ShapeStatus>>
}

/** The findings nobody settled. */
export const openFindings = (review: ShapeReview | null): readonly ShapeFinding[] => review?.findings?.filter((finding) => finding.verdict === "open") ?? []

/** Where a thing stands, from its review and the shapes it has now. */
export function shapeStatus(review: ShapeReview | null, shapes: readonly string[]): ShapeStatus {
    if (review === null) return "none"
    if (review.findings === null) return "waiting"
    if (review.ask !== null) return "owner"
    if (openFindings(review).length > 0) return "open"
    return shapes.every((shape) => review.seen.includes(shape)) ? "reviewed" : "stale"
}

/** Where one shape of a thing stands: its own findings, and whether the look saw it. */
export function shapeStateOf(review: ShapeReview | null, shape: string): ShapeStatus {
    if (review === null) return "none"
    if (review.findings === null) return "waiting"
    if (openFindings(review).some((finding) => finding.shape === shape)) return "open"
    return review.seen.includes(shape) ? "reviewed" : "none"
}

/** A thing with its standing. */
export function standing(doc: ShapeDoc): LoadedShapes {
    const ids = doc.shapes.map((shape) => shape.id)
    return { ...doc, status: shapeStatus(doc.review, ids), states: Object.fromEntries(ids.map((id) => [id, shapeStateOf(doc.review, id)])) }
}
