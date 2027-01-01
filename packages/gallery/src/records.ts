// The records beside the components (contexts/app/brand.md and data.yaml): `fe/**/shape.yaml`, its `shape.json` and `fe/gallery/shared/`. A reader keeps what
// is well formed; the gate (hfs `gallery`) refuses the rest. Only a record that cannot be read at all, or that draws nothing, is told here.
import fs from "node:fs"
import path from "node:path"
import { parse as parseYaml } from "yaml"
import { SHOT_SIZES } from "./shape.ts"
import type { Shape, ShapeDoc, ShapeFinding, ShapeKind, ShapePart, ShapeReview, ShapeWidth } from "./shape.ts"

/** The data of one shape, its `$shared` values not yet taken. */
export type Sample = Readonly<Record<string, unknown>>

/** What a frame needs to know of a shape besides the book: what is drawn, where, and with what. */
export interface ShapeDraw {
    readonly kind: ShapeKind
    /** The name of the React component a block is cut out by. */
    readonly component: string
    readonly select: string | null
    readonly at: string | null
    /** The skeleton of the thing borrows this shape (`loading: true`). */
    readonly isLoading: boolean
    readonly sample: Sample
}

export interface Thing {
    readonly doc: ShapeDoc
    /** By shape id. */
    readonly draws: Readonly<Record<string, ShapeDraw>>
}

/** One folder's files as they were read. */
export interface RecordFiles {
    /** The folder under `fe/`, with `/`. */
    readonly folder: string
    readonly doc: unknown
    readonly data: unknown
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter((one): one is string => one !== null) : [])
const entries = (value: unknown): [string, Record<string, unknown>][] => Object.entries(isRecord(value) ? value : {}).filter((one): one is [string, Record<string, unknown>] => isRecord(one[1]))
const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? (value as unknown[]).filter(isRecord) : [])

/** What the place of a folder says it holds; a record writes `kind` only when it differs. */
export function kindOfFolder(folder: string): ShapeKind {
    if (/(?:^|\/)components\/blocks\/|^packages\/[^/]+\/src\/(?:composites|frames|blocks)\//u.test(folder)) return "block"
    if (/(?:^|\/)features\/layouts\//u.test(folder)) return "layout"
    if (/(?:^|\/)features\/overlays\//u.test(folder)) return "overlay"
    return /(?:^|\/)features\/pages(?:\/|$)/u.test(folder) ? "page" : "block"
}

const KINDS: readonly ShapeKind[] = ["block", "page", "layout", "overlay"]

/** `shared`, then the shape's own: `params` and `mock` join by key, everything else is replaced whole. */
export function joined(shared: unknown, own: unknown): Sample {
    const base = isRecord(shared) ? shared : {}
    const top = isRecord(own) ? own : {}
    const out: Record<string, unknown> = { ...base, ...top }
    for (const key of ["params", "mock"]) {
        const [under, over] = [base[key], top[key]]
        if (isRecord(under) && isRecord(over)) out[key] = { ...under, ...over }
    }
    return out
}

/** Every `{ "$shared": "<name>" }` of a value replaced by what the file of that name holds. */
export function expandShared(value: unknown, shared: (name: string) => unknown, within: readonly string[] = []): unknown {
    if (Array.isArray(value)) return value.map((one) => expandShared(one, shared, within))
    if (!isRecord(value)) return value
    const name = value.$shared
    if (typeof name === "string") {
        if (within.includes(name)) throw new Error(`the shared data ${name} takes itself`)
        return expandShared(shared(name), shared, [...within, name])
    }
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, expandShared(one, shared, within)]))
}

/** The reader of `fe/gallery/shared/<name>.json`. */
export const sharedOf = (fe: string) => (name: string): unknown => {
    const file = path.join(fe, "gallery", "shared", `${name}.json`)
    if (!fs.existsSync(file)) throw new Error(`no shared data ${name} (fe/gallery/shared/${name}.json)`)
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown
}

const SKIPPED = new Set(["node_modules", "dist", "gallery"])

/** Every folder of `fe/` that holds a `shape.yaml`, in the order of their paths. A file that cannot be parsed reads as a problem. */
export function readRecords(fe: string): { readonly records: readonly RecordFiles[]; readonly problems: readonly string[] } {
    const folders: string[] = []
    const walk = (folder: string): void => {
        for (const entry of fs.readdirSync(path.join(fe, folder), { withFileTypes: true })) {
            if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue
            const next = folder === "" ? entry.name : `${folder}/${entry.name}`
            if (entry.isDirectory()) walk(next)
            else if (entry.name === "shape.yaml") folders.push(folder)
        }
    }
    walk("")
    const found: RecordFiles[] = []
    const problems: string[] = []
    for (const folder of folders.sort()) {
        const json = path.join(fe, folder, "shape.json")
        try {
            found.push({
                folder,
                doc: parseYaml(fs.readFileSync(path.join(fe, folder, "shape.yaml"), "utf8"), { version: "1.2", schema: "core", maxAliasCount: 0 }) as unknown,
                data: fs.existsSync(json) ? (JSON.parse(fs.readFileSync(json, "utf8")) as unknown) : {},
            })
        } catch (error) {
            problems.push(`${folder}: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : "cannot be read"}`)
        }
    }
    return { records: found, problems }
}

function readReview(value: unknown): ShapeReview | null {
    if (!isRecord(value) || text(value.by) === null) return null
    const findings = Array.isArray(value.findings)
        ? records(value.findings).flatMap((finding): ShapeFinding[] => {
              const verdict = (["open", "fixed", "kept"] as const).find((one) => one === finding.verdict)
              const says = text(finding.says)
              return verdict === undefined || says === null ? [] : [{ shape: text(finding.shape) ?? "", says, fix: text(finding.fix), law: text(finding.law), verdict, why: text(finding.why) }]
          })
        : null
    return { by: text(value.by) ?? "", at: text(value.at), seen: list(value.seen), findings, ask: text(value.ask) }
}

const fileOf = (address: string): string => address.replaceAll(/[^\w.-]+/gu, "__")

/** The app a folder is drawn in: its own, else (a shared package) the first of `apps` that is asked for. */
const appOf = (folder: string, fallback: string): string => /^apps\/([^/]+)\//u.exec(folder)?.[1] ?? fallback

/** The things of the records, each with its shapes. `fallbackApp` draws what stands in none of `apps`. */
export function readThings(found: readonly RecordFiles[], fallbackApp: string, apps: readonly string[]): { readonly things: readonly Thing[]; readonly problems: readonly string[] } {
    const named = new Map<string, number>()
    const inApp = (folder: string): string => {
        const app = appOf(folder, fallbackApp)
        return `${apps.includes(app) ? app : fallbackApp}/${path.posix.basename(folder)}`
    }
    for (const { folder } of found) for (const key of [path.posix.basename(folder), inApp(folder)]) named.set(key, (named.get(key) ?? 0) + 1)
    const things: Thing[] = []
    const problems: string[] = []
    for (const one of found) {
        const { folder } = one
        const doc = isRecord(one.doc) ? one.doc : {}
        const data = isRecord(one.data) ? one.data : {}
        const base = path.posix.basename(folder)
        const whole = folder.replaceAll("/", ".")
        const name = named.get(base) === 1 ? base : whole
        // the frames of an app are its own, so a name another app uses too stays short there
        const frameName = named.get(inApp(folder)) === 1 ? base : whole
        const top = KINDS.find((kind) => kind === doc.kind) ?? kindOfFolder(folder)
        const shapes: Shape[] = []
        const layout: ShapePart[] = []
        const draws: Record<string, ShapeDraw> = {}
        const considered: { option: string; chosen: boolean; why: string }[] = []
        for (const [view, holder] of [["", doc] as const, ...entries(doc.views)]) {
            const parts = new Map(entries(holder.parts))
            const viewTitle = view === "" ? null : (text(holder.title) ?? view)
            for (const [id, part] of parts) {
                const title = text(part.title) ?? id
                layout.push({ id: view === "" ? id : `${view}/${id}`, title: viewTitle === null ? title : `${viewTitle}: ${title}`, place: text(part.place), why: text(part.why), answer: text(part.answer) })
            }
            for (const option of records(holder.considered)) {
                const said = text(option.option)
                if (said !== null) considered.push({ option: said, chosen: option.chosen === true, why: text(option.why) ?? "" })
            }
            // a view takes `at`, `with` and `area` from the top, nothing else
            const kind = KINDS.find((each) => each === holder.kind) ?? (view === "" ? top : kindOfFolder(folder))
            for (const [key, shape] of entries(holder.shapes)) {
                const id = view === "" ? key : `${view}/${key}`
                const widths: readonly ShapeWidth[] = Array.isArray(shape.widths) ? SHOT_SIZES.filter((width) => (shape.widths as unknown[]).map(String).includes(width)) : SHOT_SIZES
                const title = text(shape.title) ?? key
                shapes.push({
                    id,
                    title: viewTitle === null ? title : `${viewTitle}: ${title}`,
                    parts: list(shape.has).map((part) => text(parts.get(part)?.title) ?? part),
                    covers: list(shape.covers),
                    widths: widths.length === 0 ? SHOT_SIZES : widths,
                    file: fileOf(`${frameName}#${id}`),
                    broken: null,
                })
                draws[id] = {
                    kind,
                    component: text(holder.component) ?? base,
                    select: text(shape.select) ?? text(holder.select),
                    at: text(shape.at) ?? text(holder.at) ?? text(doc.at),
                    isLoading: shape.loading === true,
                    sample: joined(data.shared, data[id]),
                }
            }
        }
        if (shapes.length === 0) {
            problems.push(`${folder}: the record has no shape`)
            continue
        }
        things.push({
            draws,
            doc: {
                id: `${top}s/${name}`,
                kind: top,
                name,
                folder,
                app: appOf(folder, fallbackApp),
                title: text(doc.title) ?? base,
                area: text(doc.area),
                at: text(doc.at),
                layout,
                shapes,
                considered,
                review: readReview(doc.review),
            },
        })
    }
    return { things, problems }
}
