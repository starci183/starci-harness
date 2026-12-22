// The gallery by shape (PROJECT-GALLERY-11): gallery/shapes/<kind>s/<Name>/shape.yaml. A shape is what a thing is made of; loading is the skeleton of a shape, never a shape.
// The reader keeps what is well formed; the gate (hfs `gallery`) refuses the rest.
import { SHOT_WIDTHS } from "./explain.ts"
import type { Width } from "./explain.ts"

/** The folder of the shapes, relative to the gallery root. */
export const SHAPES_DIR = "shapes"
/** The record of one thing's shapes. */
export const SHAPE_FILE = "shape.yaml"
/** The four kinds of thing that have shapes, in the order the gallery lists them; the folder is the kind with an `s`. */
export const SHAPE_KINDS = ["block", "page", "layout", "overlay"] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

export interface Shape {
    readonly id: string
    readonly title: string
    /** What it is made of; two shapes of one thing never have the same parts. */
    readonly parts: readonly string[]
    /** The cases that share the shape. */
    readonly covers: readonly string[]
    /** Whether the skeleton of the thing borrows this shape; the gallery never shows it, `--skeletons` shoots it for a check. */
    readonly loading: boolean
    /** The widths the shape stands at. */
    readonly widths: readonly Width[]
    /** The gallery screen it is seen on, when it differs from the thing's. */
    readonly screen: string | null
    readonly select: string | null
    /** The state laid over the screen's `*.state.json` (the fields of a screen state). */
    readonly state: Readonly<Record<string, unknown>>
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
    readonly screen: string | null
    readonly shapes: readonly Shape[]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter((one): one is string => one !== null) : [])

/** The kind a folder of `gallery/shapes/` holds, or null. */
export const kindOfFolder = (folder: string): ShapeKind | null => SHAPE_KINDS.find((kind) => `${kind}s` === folder) ?? null

/** The file name of one picture: `<shape>.<width>.png`, `<shape>.loading.<width>.png` for its skeleton. */
export const shapeShot = (shape: string, width: Width, isLoading: boolean): string => `${shape}${isLoading ? ".loading" : ""}.${width}.png`

/** Reads one shape.yaml value; null when it is no record of a known kind with at least one shape. */
export function readShapes(folder: string, name: string, value: unknown): ShapeDoc | null {
    const kind = kindOfFolder(folder)
    if (kind === null || !isRecord(value) || !Array.isArray(value.shapes)) return null
    const shapes: Shape[] = []
    for (const one of value.shapes as unknown[]) {
        if (!isRecord(one)) continue
        const id = text(one.id)
        if (id === null || shapes.some((known) => known.id === id)) continue
        const widths = Array.isArray(one.widths) ? SHOT_WIDTHS.filter((width) => (one.widths as unknown[]).map(String).includes(width)) : SHOT_WIDTHS
        shapes.push({
            id,
            title: text(one.title) ?? id,
            parts: list(one.parts),
            covers: list(one.covers),
            loading: one.loading === true,
            widths,
            screen: text(one.screen),
            select: text(one.select),
            state: isRecord(one.state) ? one.state : {},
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
        screen: text(value.screen),
        shapes,
    }
}
