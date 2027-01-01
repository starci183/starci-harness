// What of a drawn frame is the shape: the box the book shows, everything else of the frame made invisible.
import type { Box, Job } from "./job.ts"

interface Fiber {
    readonly type: unknown
    readonly tag: number
    readonly stateNode: unknown
    readonly child: Fiber | null
    readonly sibling: Fiber | null
    readonly return: Fiber | null
}

const PORTAL = 4
/** The room left round a block, in pixels. */
const MARGIN = 24
export const OVERLAY = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]"
const STRIPES = "repeating-linear-gradient(45deg, transparent 0 14px, rgb(0 0 0 / 0.06) 14px 28px)"
/** What stands in a frame of a layout where its page would. */
export const PLACE_STYLE = { flex: 1, minHeight: 320, height: "100%", borderRadius: 12, background: STRIPES } as const

/** A layout, or a block that takes the whole window (`select: body`), draws round a page: the page's own place is striped. */
export const masksPage = (job: Pick<Job, "kind" | "select">): boolean => job.kind !== "page" && job.kind !== "overlay" && job.select === "body"

export function maskPage(): void {
    const inside = document.querySelector<HTMLElement>("main")
    if (inside === null) return
    for (const child of inside.children) (child as HTMLElement).style.visibility = "hidden"
    inside.style.backgroundImage = STRIPES
}

const plain = (box: DOMRect): Box => ({ x: box.x + window.scrollX, y: box.y + window.scrollY, width: box.width, height: box.height })

/** A box with its margin, held inside the window's width. */
export function withMargin(box: Box, width: number, margin: number = MARGIN): Box {
    const x = Math.max(0, Math.floor(box.x - margin))
    const y = Math.max(0, Math.floor(box.y - margin))
    return { x, y, width: Math.min(width - x, Math.ceil(box.width + 2 * margin)), height: Math.ceil(box.height + 2 * margin) }
}

const alone = (keep: readonly Element[]): void => {
    for (const node of keep) {
        for (let at = node; at.parentElement !== null && at !== document.body; at = at.parentElement) {
            for (const other of at.parentElement.children) {
                if (other !== at && !keep.some((one) => other.contains(one))) (other as HTMLElement).style.setProperty("visibility", "hidden", "important")
            }
        }
    }
}

const isPainted = (colour: string): boolean => colour !== "transparent" && colour !== "rgba(0, 0, 0, 0)"

/** The dimmed layer behind a dialog: laid on every element behind the block it would add up to black. */
const isSeeThrough = (colour: string): boolean => /^rgba\(|\/ /u.test(colour) && !/(?:, |\/ )1\)$/u.test(colour)

/** Whether something of a wait without words is seen: a logo that loaded, a drawing, a spinner, a skeleton. */
export const hasMark = (place: Element): boolean =>
    [...place.querySelectorAll('img,svg,canvas,video,[class*="skeleton"],[class*="spinner"]')].some((one) => {
        const { width, height } = one.getBoundingClientRect()
        return width >= 8 && height >= 8 && one.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !("naturalWidth" in one && one.naturalWidth === 0)
    })

/** A block's margin can reach past the pane it stands in: all that stands behind the block takes the nearest ground, without edge or shadow. */
function onGround(block: Element): void {
    const behind: HTMLElement[] = []
    for (let at = block.parentElement; at !== null; at = at.parentElement) behind.push(at)
    const ground = behind.map((one) => getComputedStyle(one).backgroundColor).find(isPainted)
    if (ground === undefined || isSeeThrough(ground)) return
    for (const one of behind) {
        one.style.setProperty("background", ground, "important")
        one.style.setProperty("box-shadow", "none", "important")
        one.style.setProperty("border-color", "transparent", "important")
    }
}

/** The first component of that name on the tree React shows now. A node's own pointer may be the tree before the last draw, which lacks what
 * arrived since, so the walk starts at the root. */
function fiberNamed(component: string): Fiber | null {
    // a page that brings its own document is drawn on the body, and the usual place is gone
    const mount = document.querySelector("#root") ?? document.body
    const key = Object.keys(mount).find((one) => one.startsWith("__reactContainer"))
    if (key === undefined) return null
    const made = (mount as unknown as Record<string, { readonly stateNode: { readonly current: Fiber } }>)[key]
    const waiting: Fiber[] = made === undefined ? [] : [made.stateNode.current]
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
        if (typeof at.type === "function" && at.type.name === component) return at
        if (at.sibling !== null) waiting.push(at.sibling)
        if (at.child !== null) waiting.push(at.child)
    }
    return null
}

const isFolded = (element: Element): boolean => {
    const style = getComputedStyle(element)
    if (style.display === "contents") return false
    return !element.checkVisibility() || (style.overflowY !== "visible" && element.getBoundingClientRect().height < 1)
}

const isDrawn = (element: Element): boolean =>
    element.firstElementChild === null || getComputedStyle(element).boxShadow !== "none" || [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "")

const hosts = (from: Fiber | null): Element[] => {
    const found: Element[] = []
    for (let at = from; at !== null; at = at.sibling) {
        if (at.tag === PORTAL) continue
        if (at.stateNode instanceof Element) found.push(at.stateNode)
        else found.push(...hosts(at.child))
    }
    return found
}

/** The box round what a component draws, found by its name on React's tree, or by a selector; what is not of it is hidden. A look that only
 * measures hides nothing: what is drawn after it would stay hidden. */
export function blockBox(job: Pick<Job, "component" | "select">, isMeasureOnly = false): Box | null {
    if (job.select !== null) {
        const element = document.querySelector(job.select)
        const box = element?.getBoundingClientRect()
        if (element === null || box === undefined || box.width === 0) return null
        if (!isMeasureOnly) {
            alone([element])
            onGround(element)
        }
        return plain(box)
    }
    const root = fiberNamed(job.component)
    if (root === null) return null
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
    const walk = (from: Fiber | null): void => {
        for (let at = from; at !== null; at = at.sibling) {
            if (at.tag === PORTAL) continue
            if (at.stateNode instanceof Element) {
                const element = at.stateNode
                if (isFolded(element)) continue
                const box = element.getBoundingClientRect()
                if (isDrawn(element) && box.width > 1 && box.height > 1) [left, top, right, bottom] = [Math.min(left, box.left), Math.min(top, box.top), Math.max(right, box.right), Math.max(bottom, box.bottom)]
            }
            walk(at.child)
        }
    }
    walk(root.child)
    if (!(right > left && bottom > top)) return null
    if (!isMeasureOnly) {
        const drawn = hosts(root.child)
        alone(drawn)
        if (drawn[0] !== undefined) onGround(drawn[0])
    }
    return { x: left + window.scrollX, y: top + window.scrollY, width: right - left, height: bottom - top }
}

const ALONE = `body * { visibility: hidden !important } :is(${OVERLAY}), :is(${OVERLAY}) * { visibility: visible !important } html, body, [data-grammar-overlay-backdrop] { background: transparent !important; backdrop-filter: none !important } body:has([role=dialog],[role=alertdialog]) :is([role=menu],[role=listbox]):not(:is([role=dialog],[role=alertdialog]) *), body:has([role=dialog],[role=alertdialog]) :is([role=menu],[role=listbox]):not(:is([role=dialog],[role=alertdialog]) *) * { visibility: hidden !important }`

/** The box of the last overlay that is open, with nothing of the page behind it; null when none is. */
export function overlayBox(select: string | null): Box | null {
    const open = [...document.querySelectorAll(select ?? OVERLAY)].filter((one) => one.getBoundingClientRect().width > 0)
    const last = open.at(-1)
    if (last === undefined) return null
    const box = plain(last.getBoundingClientRect())
    const style = document.createElement("style")
    style.textContent = ALONE
    document.head.append(style)
    return box
}

/** The colour a box stands on: that of what is at its corner, inside the margin, or of the nearest thing behind it that has one. */
export function groundOf(box: Box, isOverlay: boolean): string {
    const x = isOverlay ? box.x + box.width / 2 : box.x + 2
    const y = isOverlay ? box.y + 6 : box.y + 2
    for (let at: Element | null = document.elementFromPoint(x - window.scrollX, y - window.scrollY) ?? document.body; at !== null; at = at.parentElement) {
        const colour = getComputedStyle(at).backgroundColor
        if (isPainted(colour)) return colour
    }
    return ""
}
