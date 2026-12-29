// The gallery by shape (contexts/media/shape/what-is.yaml): gallery/shapes/<kind>s/<Name>/shape.yaml. A shape is what a thing is made of; loading is the skeleton of a shape, never a shape.
// The reader keeps what is well formed; the gate (hfs `gallery`) refuses the rest.
import { SHOT_WIDTHS } from "./explain.ts"
import type { Width } from "./explain.ts"

/** The folder of the shapes, relative to the gallery root. */
export const SHAPES_DIR = "shapes"
/** The record of one thing's shapes. */
export const SHAPE_FILE = "shape.yaml"
/** The schema a record is written in; a file of another number is no record. */
export const SHAPE_SCHEMA = 2
/** The four kinds of thing that have shapes, in the order the gallery lists them; the folder is the kind with an `s`. */
export const SHAPE_KINDS = ["block", "page", "layout", "overlay"] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

export interface Shape {
    readonly id: string
    readonly title: string
    /** What it is made of, in the words a reader sees; two shapes of one thing never have the same parts. */
    readonly parts: readonly string[]
    /** The cases that share the shape. */
    readonly covers: readonly string[]
    /** Whether the skeleton of the thing borrows this shape; the gallery never shows it, `--skeletons` shoots it for a check. */
    readonly loading: boolean
    /** The widths the shape stands at. */
    readonly widths: readonly Width[]
    readonly select: string | null
    /** The address it is seen at, when it differs from the thing's. */
    readonly at: string | null
    /** The sample of `gallery/data` it is seen with: undefined for the thing's own, null for none. */
    readonly data: string | null | undefined
}

/** Where a part of a page stands and why (contexts/ui/structure/fold/part-place.yaml). */
export interface ShapePart {
    readonly id: string
    readonly title: string
    readonly place: string | null
    readonly why: string | null
    /** What the closed row of a folded part says. */
    readonly answer: string | null
}

/** One finding of a review (contexts/media/shape/review-record.yaml). */
export interface ShapeFinding {
    readonly shape: string
    /** The rule or the component it breaks. */
    readonly law: string | null
    readonly says: string
    readonly verdict: "open" | "fixed" | "kept"
    readonly why: string | null
}

/** The review of a thing: the models, how many rounds, and every finding, the last round first. */
export interface ShapeReview {
    readonly builder: string
    readonly reviewer: string
    readonly rounds: number
    /** When the last round was made (ISO time), null when it says none. */
    readonly at: string | null
    /** Whether the last round still waits for its reviewer: it is half written, or its findings are answered and nobody looked again. */
    readonly isWaiting: boolean
    /** Whether the reviewer asks the owner, or a finding is open after the last round there may be. */
    readonly isForOwner: boolean
    /** Whether the last round is from before a reviewer wrote what it saw: such a review is made again. */
    readonly isOld: boolean
    readonly findings: readonly ShapeFinding[]
    /** The findings of the last round nobody settled. */
    readonly open: readonly ShapeFinding[]
    /** The sha256 of each picture the last round saw, by `<shape>.<width>`. */
    readonly shots: Readonly<Record<string, string>>
}

/** Where a thing stands: never reviewed, a round waiting for its reviewer, a question for the owner, a finding still open, to be looked at again, or reviewed. */
export type ShapeStatus = "none" | "waiting" | "owner" | "open" | "stale" | "reviewed"

/** The status of a thing from its review, the sha256 of the pictures on the disk and the pictures its shapes ask for; the same answer as hfs `reviewState`. */
export function shapeStatus(review: ShapeReview | null, shas: Readonly<Record<string, string>>, wanted: readonly string[]): ShapeStatus {
    if (review === null) return "none"
    if (review.isWaiting) return "waiting"
    if (review.isForOwner) return "owner"
    if (review.open.length > 0) return "open"
    if (review.isOld || wanted.some((shot) => review.shots[shot] === undefined)) return "stale"
    return Object.entries(shas).every(([shot, sha]) => review.shots[shot] === sha) ? "reviewed" : "stale"
}

/** Where one shape of a thing stands: its own findings, and the pictures of it the last round saw. */
export function shapeStateOf(review: ShapeReview | null, shape: string, shas: Readonly<Record<string, string>>, wanted: readonly string[]): ShapeStatus {
    if (review === null) return "none"
    if (review.isWaiting) return "waiting"
    const open = review.open.filter((finding) => finding.shape === shape)
    const isSeen = wanted.some((shot) => review.shots[shot] !== undefined) || review.findings.some((finding) => finding.shape === shape)
    if (!isSeen) return "none"
    return shapeStatus({ ...review, open, isForOwner: review.isForOwner && open.length > 0 }, shas, wanted)
}

export interface ShapeDoc {
    /** `<kind>s/<Name>`, the folder. */
    readonly id: string
    readonly kind: ShapeKind
    readonly name: string
    readonly title: string
    readonly source: string | null
    /** The small blocks drawn as parts of this one. */
    readonly with: readonly string[]
    /** The name of the React component a block is cut out by. */
    readonly component: string
    readonly select: string | null
    readonly area: string | null
    readonly app: string | null
    readonly at: string | null
    readonly data: string | null
    /** The parts with their places. */
    readonly layout: readonly ShapePart[]
    readonly shapes: readonly Shape[]
    /** The options weighed. */
    readonly considered: readonly { readonly option: string; readonly chosen: boolean; readonly why: string }[]
    readonly review: ShapeReview | null
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter((one): one is string => one !== null) : [])

/** The kind a folder of `gallery/shapes/` holds, or null. */
export const kindOfFolder = (folder: string): ShapeKind | null => SHAPE_KINDS.find((kind) => `${kind}s` === folder) ?? null

/** The file name of one picture: `<shape>.<width>.png`, `<shape>.loading.<width>.png` for its skeleton. */
export const shapeShot = (shape: string, width: Width, isLoading: boolean): string => `${shape}${isLoading ? ".loading" : ""}.${width}.png`

const VERDICTS = ["open", "fixed", "kept"] as const

/** What a reviewer writes of the pictures before anything else, and its last word on a round. */
const THINK_LINES = ["saw", "job", "beauty", "better"] as const
const ROUND_VERDICTS: readonly unknown[] = ["pass", "fix", "owner"]
const MAX_ROUNDS = 4

function readFindings(round: Readonly<Record<string, unknown>>): ShapeFinding[] {
    return (Array.isArray(round.findings) ? (round.findings as unknown[]).filter(isRecord) : []).flatMap((finding) => {
        const verdict = VERDICTS.find((one) => one === finding.verdict)
        const says = text(finding.says)
        return verdict === undefined || says === null ? [] : [{ shape: text(finding.shape) ?? "", law: text(finding.law), says, verdict, why: text(finding.why) }]
    })
}

function readReview(value: unknown): ShapeReview | null {
    if (!isRecord(value) || !Array.isArray(value.rounds) || value.rounds.length === 0) return null
    const rounds = (value.rounds as unknown[]).filter(isRecord)
    const last = rounds.at(-1) ?? {}
    const think = isRecord(last.think) ? last.think : {}
    const isOld = last.think === undefined
    const isWritten = Array.isArray(last.findings) && (isOld || (THINK_LINES.every((line) => text(think[line]) !== null) && ROUND_VERDICTS.includes(last.verdict)))
    const open = isWritten ? readFindings(last).filter((finding) => finding.verdict === "open") : []
    return {
        builder: text(value.builder) ?? "",
        reviewer: text(value.reviewer) ?? "",
        rounds: rounds.length,
        at: text(last.at),
        isWaiting: !isWritten || (last.verdict === "fix" && !isOld && open.length === 0),
        isForOwner: isWritten && ((last.verdict === "owner" && !isOld) || (open.length > 0 && rounds.length >= MAX_ROUNDS)),
        isOld,
        shots: Object.fromEntries(Object.entries(isRecord(last.shots) ? last.shots : {}).flatMap(([shot, sha]) => (typeof sha === "string" ? [[shot, sha]] : []))),
        findings: [...rounds].reverse().flatMap(readFindings),
        open,
    }
}

/** Reads one shape.yaml value; null when it is no record of this schema, of a known kind, with at least one shape. */
export function readShapes(folder: string, name: string, value: unknown): ShapeDoc | null {
    const kind = kindOfFolder(folder)
    if (kind === null || !isRecord(value) || value.schema !== SHAPE_SCHEMA) return null
    const parts = isRecord(value.parts) ? value.parts : {}
    /** The words of a part named by id. */
    const partTitle = (id: string): string => {
        const part = parts[id]
        return (isRecord(part) ? text(part.title) : null) ?? id
    }
    const shapes: Shape[] = []
    for (const [id, one] of Object.entries(isRecord(value.shapes) ? value.shapes : {})) {
        if (!isRecord(one)) continue
        const widths = Array.isArray(one.widths) ? SHOT_WIDTHS.filter((width) => (one.widths as unknown[]).map(String).includes(width)) : SHOT_WIDTHS
        shapes.push({
            id,
            title: text(one.title) ?? id,
            parts: list(one.has).map(partTitle),
            covers: list(one.covers),
            loading: one.loading === true,
            widths,
            select: text(one.select),
            at: text(one.at),
            data: one.data === null ? null : (text(one.data) ?? undefined),
        })
    }
    if (shapes.length === 0) return null
    return {
        id: `${folder}/${name}`,
        kind,
        name,
        title: text(value.title) ?? name,
        source: text(value.source),
        with: list(value.with),
        component: text(value.component) ?? name,
        select: text(value.select),
        area: text(value.area),
        app: text(value.app),
        at: text(value.at),
        data: text(value.data),
        layout: Object.entries(parts).flatMap(([id, part]) => (isRecord(part) ? [{ id, title: text(part.title) ?? id, place: text(part.place), why: text(part.why), answer: text(part.answer) }] : [])),
        shapes,
        considered: (Array.isArray(value.considered) ? (value.considered as unknown[]) : []).filter(isRecord).flatMap((one) => {
            const option = text(one.option)
            return option === null ? [] : [{ option, chosen: one.chosen === true, why: text(one.why) ?? "" }]
        }),
        review: readReview(value.review),
    }
}
