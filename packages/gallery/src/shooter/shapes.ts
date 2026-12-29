// The shapes as shots (contexts/media/shape/shots.yaml): which pictures gallery/shapes asks for, and how a block, a layout or an overlay is cut out of the page it is seen on.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { parse as parseYaml } from "yaml"
import { SHAPE_FILE, SHAPE_KINDS, SHAPE_SCHEMA, SHAPES_DIR, readShapes, shapeShot } from "../shape.ts"
import type { ShapeDoc, ShapeKind } from "../shape.ts"
import { dataOf } from "./entries.ts"
import type { DiscoveredScreen, ScreenStateEntry } from "./entries.ts"

/** The room left round a block, in pixels; a page and an overlay are their own box. */
const MARGIN = 24
/** What an overlay is when the record names no selector: the last one open is taken. */
const OVERLAYS = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]"

/** The fields of a state that answer a read or wait for one; a skeleton has none of them. */
const ANSWERS: ReadonlySet<string> = new Set(["mock", "patch", "actions", "waitFor"])

/** What is cut out of the page. */
export interface Cut {
    readonly kind: ShapeKind
    readonly component: string
    readonly select: string | null
}

/** One picture family of a shape: the shape itself, or its skeleton. */
export interface ShapeJob {
    readonly screen: DiscoveredScreen
    readonly entry: ScreenStateEntry
    readonly state: string
    readonly cut: Cut
    readonly widths: readonly string[]
    readonly fileOf: (width: "1440" | "390") => string
}

/** Every record of `gallery/shapes`; a file that is no record is a problem, by its path. */
export function discoverShapes(repoRoot: string): { readonly docs: readonly ShapeDoc[]; readonly problems: readonly string[] } {
    const docs: ShapeDoc[] = []
    const problems: string[] = []
    for (const kind of SHAPE_KINDS) {
        const dir = join(repoRoot, "gallery", SHAPES_DIR, `${kind}s`)
        if (!existsSync(dir)) continue
        for (const name of readdirSync(dir).sort()) {
            const file = join(dir, name, SHAPE_FILE)
            if (!existsSync(file)) continue
            let value: unknown
            try {
                value = parseYaml(readFileSync(file, "utf8"), { version: "1.2", schema: "core", maxAliasCount: 0 })
            } catch {
                value = undefined
            }
            const doc = readShapes(`${kind}s`, name, value)
            const isOther = typeof value === "object" && value !== null && !Array.isArray(value) && (value as Record<string, unknown>).schema !== SHAPE_SCHEMA
            if (doc === null) problems.push(`${SHAPES_DIR}/${kind}s/${name}/${SHAPE_FILE}: ${isOther ? `needs schema: ${String(SHAPE_SCHEMA)}` : "not a record of shapes"}`)
            else docs.push(doc)
        }
    }
    return { docs, problems }
}

/** The pictures the filters ask for: `<kind>s/<Name>`, a kind's folder, or `<kind>s/<Name>/<shape>`; no filter is every one. `skeletons` asks for the skeletons in place of the shapes: a check, never a picture of the gallery. */
export function shapeJobs(repoRoot: string, docs: readonly ShapeDoc[], filters: readonly string[], skeletons = false): ShapeJob[] {
    const jobs: ShapeJob[] = []
    for (const doc of docs) {
        for (const shape of doc.shapes) {
            const id = `${doc.id}/${shape.id}`
            if (filters.length > 0 && !filters.some((filter) => id === filter || id.startsWith(`${filter}/`))) continue
            const sample = shape.data === undefined ? doc.data : shape.data
            const at = shape.at ?? doc.at
            // the address of the record leads; the one of a sample stands in when the record gives the thing's own
            const entry: ScreenStateEntry = { ...(sample === null ? {} : dataOf(repoRoot, sample)), ...(shape.at === null ? {} : { path: shape.at }) }
            const dir = join(repoRoot, "gallery", SHAPES_DIR, ...doc.id.split("/"))
            const screen: DiscoveredScreen = { id, area: doc.id, screen: shape.id, dir, ...(at === null ? {} : { route: at }), ...(doc.app === null ? {} : { app: doc.app }) }
            const cut: Cut = { kind: doc.kind, component: doc.component, select: shape.select ?? doc.select }
            const own = { screen, cut, widths: shape.widths }
            if (!skeletons) {
                jobs.push({ ...own, entry, state: "loaded", fileOf: (width) => join(dir, shapeShot(shape.id, width, false)) })
                continue
            }
            if (!shape.loading) continue
            // the skeleton: every read of the page is held, so no mock may answer and no step can be taken
            const held = Object.fromEntries(Object.entries(entry).filter(([key]) => !ANSWERS.has(key))) as ScreenStateEntry
            jobs.push({ ...own, screen: { ...screen, id: `${id}.loading` }, entry: held, state: "loading", fileOf: (width) => join(dir, shapeShot(shape.id, width, true)) })
        }
    }
    return jobs
}

export interface Box {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
}

/** Runs in the page: hides what stands inside a layout, so the picture is the frame alone. */
export function maskLayout(selector: string): boolean {
    const inside = document.querySelector<HTMLElement>(selector)
    if (inside === null) return false
    for (const child of Array.from(inside.children)) (child as HTMLElement).style.visibility = "hidden"
    inside.style.backgroundImage = "repeating-linear-gradient(45deg, transparent 0 14px, rgb(0 0 0 / 0.06) 14px 28px)"
    return true
}

/** Runs in the page: the box of what the page itself draws, inside its layout, measured on the whole document; null when it has no such region. */
export function pageBox(selector: string): Box | null {
    const rect = document.querySelector(selector)?.getBoundingClientRect()
    if (rect === undefined || rect.width === 0 || rect.height === 0) return null
    return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height }
}

/** The styles an overlay is pictured with: what it covers is not drawn, so its rounded corners show nothing. */
export const overlayAlone = (selector: string): string => {
    const own = `:is(${selector})`
    return `html, body { background: transparent !important } body * { visibility: hidden !important } ${own}, ${own} * { visibility: visible !important }`
}

/** Runs in the page: the box of the last open overlay, or null. */
export function overlayBox(selector: string): Box | null {
    const open = Array.from(document.querySelectorAll(selector)).filter((element) => element.getBoundingClientRect().width > 0)
    const rect = open.at(-1)?.getBoundingClientRect()
    return rect === undefined ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

/**
 * Runs in the page: the box round what a component draws, found by its name on React's own tree (a development build keeps the names), or by a selector. A portal is not
 * followed, an element that only spans the page without drawing anything is not counted, and what a closed disclosure folds away is not either (it keeps its size while nothing of
 * it shows), so the box is as tight as the block.
 */
export function blockBox(ask: { readonly component: string; readonly select: string | null }): Box | null {
    interface Fiber {
        readonly type: unknown
        readonly tag: number
        readonly stateNode: unknown
        readonly child: Fiber | null
        readonly sibling: Fiber | null
        readonly return: Fiber | null
    }
    if (ask.select !== null) {
        const rect = document.querySelector(ask.select)?.getBoundingClientRect()
        return rect === undefined || rect.width === 0 ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }
    const fiberOf = (element: Element): Fiber | null => {
        const key = Object.keys(element).find((one) => one.startsWith("__reactFiber"))
        return key === undefined ? null : ((element as unknown as Record<string, Fiber>)[key] ?? null)
    }
    let root: Fiber | null = null
    for (const element of Array.from(document.querySelectorAll("body *"))) {
        for (let at = fiberOf(element); at !== null && root === null; at = at.return) {
            if (typeof at.type === "function" && at.type.name === ask.component) root = at
        }
        if (root !== null) break
    }
    if (root === null) return null
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    const PORTAL = 4
    const isFolded = (element: Element): boolean => {
        const style = getComputedStyle(element)
        if (style.display === "contents") return false
        return !element.checkVisibility() || (style.overflowY !== "visible" && element.getBoundingClientRect().height < 1)
    }
    const walk = (from: Fiber | null): void => {
        for (let at = from; at !== null; at = at.sibling) {
            if (at.tag === PORTAL) continue
            if (at.stateNode instanceof Element) {
                const element = at.stateNode
                if (isFolded(element)) continue
                const rect = element.getBoundingClientRect()
                const isDrawn = element.firstElementChild === null || getComputedStyle(element).boxShadow !== "none" || Array.from(element.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "")
                if (isDrawn && rect.width > 0 && rect.height > 0) {
                    left = Math.min(left, rect.left)
                    top = Math.min(top, rect.top)
                    right = Math.max(right, rect.right)
                    bottom = Math.max(bottom, rect.bottom)
                }
            }
            walk(at.child)
        }
    }
    walk(root.child)
    return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

/** The selector a page, an overlay or the inside of a layout is taken by. */
export const selectorOf = (cut: Cut): string => cut.select ?? (cut.kind === "overlay" ? OVERLAYS : "main")

/** A box with its margin, held inside the page. */
export function withMargin(box: Box, width: number, height: number, margin: number = MARGIN): Box {
    const x = Math.max(0, Math.floor(box.x - margin))
    const y = Math.max(0, Math.floor(box.y - margin))
    return { x, y, width: Math.min(width, Math.ceil(box.x + box.width + margin)) - x, height: Math.min(height, Math.ceil(box.y + box.height + margin)) - y }
}
