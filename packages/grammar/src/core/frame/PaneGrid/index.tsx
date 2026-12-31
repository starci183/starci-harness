"use client"

import { Drawer } from "@heroui/react"
import {
    Children,
    cloneElement,
    createContext,
    isValidElement,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type AriaAttributes,
    type AriaRole,
    type CSSProperties,
    type ReactElement,
    type ReactNode,
} from "react"
import { useKeepPlace } from "../../keepPlace.js"
import { roomInPort, scrollPortOf } from "../../scrollPort.js"
import { HeroXMark } from "../../leaf/Icon/heroicons.js"
import { PaneSection } from "../PaneSection/index.js"
import { PaneHeader } from "../../composite/PaneHeader/index.js"
import { PageToolbar, toolbarOfRow, type TabRows } from "../PageToolbar/index.js"
import { Tabs } from "../../branch/Tabs/index.js"
import { TabsLineHost } from "../../zoneContext.js"
import { VerticalScrollRegionPart } from "../VerticalScrollRegion/index.js"
import { SurfaceNesting } from "../../surfaceContext.js"
import { useOverlayContainer } from "../../overlayScope.js"
import { PaneContext, PaneHeadRowContext, PaneHostContext, PaneOpenerContext, usePageChrome, usePaneContext, usePaneHeadRow, type PaneContextValue, type PaneHeadRowMode, type PaneInset, type PaneOpenerValue, InPaneSectionContext } from "../../paneContext.js"
import {
    buildResponsivePaneGridModels,
    paneBreakpoints,
    parseAreas,
    trackToCss,
    type PaneBreakpoint,
    type PaneEdges,
    type PaneGridModel,
    type PaneResponsive,
    type PaneTrack,
} from "./layout.js"
import { Stand } from "../../standingContext.js"

export type { PaneInset } from "../../paneContext.js"
export type { PaneBreakpoint, PaneByBreakpoint, PaneResponsive, PaneTrack } from "./layout.js"

type CustomProperties = CSSProperties & { readonly [name: `--${string}`]: string | undefined }
type Models = Readonly<Record<PaneBreakpoint, PaneGridModel>>

const PaneModelsContext = createContext<Models | undefined>(undefined)

/** What a pane holds: a well of capped `cards`, `full` bleed (a graph canvas, an editor), or one `chat` (a `ChatFrame`). */
export type PaneContent = "cards" | "full" | "chat"

type PaneAreaProps = {
    /** The name of this pane in the grid's `areas`. */
    readonly area: string
}

/** A pane that holds one chat: its one child is a `ChatFrame`, which draws the header, the thread and the footer, so the pane takes no `footer`, `head` or `inset`. */
type PaneChatProps = {
    /** `chat`: the pane IS one chat, full-bleed. */
    readonly content: "chat"
    /** The one `ChatFrame`. */
    readonly children: ReactNode
    readonly inset?: never
    readonly footer?: never
    readonly head?: never
}

type PaneBandsProps = {
    /**
     * `content` (default): the pane publishes the Grammar pane inset to its PaneSections. `flush`: zero inset, for a
     * nested PaneGrid or a full-bleed canvas.
     */
    readonly inset?: PaneInset
    /**
     * What the pane holds. `cards`: a well of cards; its content is capped at `--grammar-content-max` (80rem) and centred INSIDE the pane,
     * while the pane itself spans its grid track. `full`: a graph canvas, an editor or a side pane (a rail, an aside), full-bleed, never capped.
     * `narrow`: use when a pane holds little, a few rows or settings: one column of 560 in the middle of the pane, which keeps its full size.
     * Default: `cards`.
     */
    readonly content?: "cards" | "full" | "narrow"
    /** PaneSection elements, or one PaneGrid. */
    readonly children?: ReactNode
    /**
     * A band fixed at the bottom of the pane: a form's action bar. Give it a `PaneSection as="footer"` (or several PaneSections). The pane body above it
     * is the pane's own scroll region (no visible scrollbar) and only the body scrolls; the footer never leaves the pane's bottom edge. The footer shares the pane's inset.
     */
    readonly footer?: ReactNode
    /**
     * A sticky one-row head for an aside or detail pane: the title, a muted sublabel under it and, when `onClose` is given, a small close icon button at the end. It is the
     * first band of the pane's stack (a `PaneSection align="center"` holding a `PaneHeader`), so the shared head-row mode and the head height token apply; it stays at the top while the body scrolls.
     */
    readonly head?: PaneHeadSlot
}

/** What the `head` slot of a Pane draws. */
export type PaneHeadSlot = {
    readonly title: string
    /** The muted sublabel under the title. */
    readonly description?: string
    /** Draws the close icon button at the end of the head. */
    readonly onClose?: () => void
    /** The close button's accessible name; required with `onClose`. */
    readonly closeLabel?: string
    /** The pane's commands at the end of the title row: icon buttons and at most one `Button`. */
    readonly actions?: ReactNode
    /**
     * The pane's own tab rows (split panes), the page header's tuple: row 1 under the title, 8 below it, flush on the head's bottom
     * line, which spans the pane's edges and meets the divider (the tab text keeps the pane's content edge); row 2, the compact filter row that narrows
     * this pane only, on the pane's toolbar tier 8 under that line. A filter that narrows every pane (a 7 / 30 day period) is the page header's row 2.
     * The head stays fixed while the pane body scrolls on its own.
     */
    readonly tabs?: TabRows
}

type PaneScrollProps =
    | {
        /** The pane is its own vertical scroll owner; it then needs an accessible name. */
        readonly scroll: true
        /**
         * The name this pane keeps its place under ("leads"). Someone who opens an item of it and comes back finds the list where they left it, in the same tab of the browser. One name
         * for one list: a list filtered another way is another name. On a phone the page scrolls, not the pane, and the app's router keeps that place.
         */
        readonly keepPlace?: string
        readonly label: string
    }
    | {
        readonly scroll?: false
        readonly keepPlace?: never
        /** Accessible name; a pane with a label is exposed as a region. */
        readonly label?: string
    }

type PaneCollapseProps =
    | {
        /** Wherever the pane's area is not arranged (below 48rem for a single `areas`) the pane becomes a Drawer opened from a trigger above the grid. */
        readonly collapse: "drawer"
        /** `bar` (default): the grid draws the opener above itself. `none`: see the next variant. */
        readonly trigger?: "bar"
        /** Accessible name of the drawer. */
        readonly collapseLabel: string
        /** Visible and accessible label of the trigger. */
        readonly openLabel: string
        /** Accessible label of the drawer's close control. */
        readonly closeLabel: string
        /** Controlled drawer state. */
        readonly isOpen: boolean
        /** Receives trigger, backdrop, close-control and Escape changes. */
        readonly onOpenChange: (isOpen: boolean) => void
    }
    | {
        /** The app owns `isOpen` and draws the opener itself (an icon in a pane head): the grid draws no trigger bar, at any width. */
        readonly collapse: "drawer"
        readonly trigger: "none"
        readonly collapseLabel: string
        readonly openLabel?: never
        readonly closeLabel: string
        readonly isOpen: boolean
        readonly onOpenChange: (isOpen: boolean) => void
    }
    | {
        /**
         * The grid owns the open state and the opener is a `PaneHeader` `drawerOpener={{ pane: area, ... }}` in the same grid: the page holds
         * no state (a server page can render it). The grid draws no trigger bar; the head shows the icon button below the collapse width.
         */
        readonly collapse: "drawer"
        readonly trigger: "head"
        readonly collapseLabel: string
        readonly openLabel?: never
        readonly closeLabel: string
        readonly isOpen?: never
        readonly onOpenChange?: never
    }
    | {
        readonly collapse?: undefined
        readonly trigger?: never
        readonly collapseLabel?: never
        readonly openLabel?: never
        readonly closeLabel?: never
        readonly isOpen?: never
        readonly onOpenChange?: never
    }

export type PaneProps = PaneAreaProps & (PaneChatProps & { readonly scroll?: never; readonly keepPlace?: never; readonly label?: string } | PaneBandsProps & PaneScrollProps) & PaneCollapseProps

const isDevelopment = process.env.NODE_ENV !== "production"

/** A pane's section registry: PaneSection and a nested PaneGrid register on mount; a content pane with none is reported in development. */
const usePaneRegistry = (area: string, inset: PaneInset, checks: boolean): PaneContextValue => {
    const count = useRef(0)
    const register = useCallback(() => {
        count.current += 1
        return () => {
            count.current -= 1
        }
    }, [])
    useEffect(() => {
        if (isDevelopment && checks && inset === "content" && count.current === 0) {
            console.error(`PANE_WITHOUT_SECTION: ${area}`)
        }
    }, [area, inset, checks])
    return useMemo(() => ({ area, inset, register }), [area, inset, register])
}

/**
 * Use when a named area of a `PaneGrid` holds bands (`PaneSection`), one grid or one `ChatFrame`; not a `SurfaceCard` round it.
 *
 * One pane of a PaneGrid, placed by `area`. Panes sit flush. The pane in area `main`, `room`, `thread` or
 * `chat` is the white sheet (`--surface`); the others stand on the desk (`--background`). Columns have no line between them; panes stacked in rows
 * keep one. A list on a bare pane (`rail`, `aside`, `list`, any other name)
 * that can be pressed (a link, button or control in it, or its skeleton) stands in one white sheet there; a read-only list stays bare. A white pane
 * keeps the full height of the grid however little it holds; for little content take `content="narrow"`. The pane owns its content inset:
 * it never pads itself, it publishes the inline and block insets (and whether its block end is the grid's outer edge or
 * a divider) to its PaneSections, so dividers and scrollbars stay full-bleed. A pane takes no app class.
 */
export const Pane = (props: PaneProps) => {
    const { area, inset = "content", label, scroll = false, keepPlace, content: contentKind, children, footer, head } = props
    const place = useKeepPlace(keepPlace)
    const isChat = contentKind === "chat"
    const models = useContext(PaneModelsContext)
    const pane = usePaneRegistry(area, inset, !isChat)
    const shown = "flex"
    const vars: Record<string, string> = {}
    let hasEdge = false
    if (models !== undefined) {
        for (const breakpoint of paneBreakpoints) {
            const edges: PaneEdges | undefined = models[breakpoint].edges[area]
            vars[`--starci-core-pane-d-${breakpoint}`] = edges === undefined ? "none" : shown
            vars[`--starci-core-pane-i-${breakpoint}`] = edges?.inline === true ? "var(--grammar-hairline)" : "0px"
            vars[`--starci-core-pane-b-${breakpoint}`] = edges?.block === true ? "var(--grammar-hairline)" : "0px"
            // The inline insets (0.64.23): a side that faces a divider keeps the pane inset; a side on the grid's outer edge takes the outer inset
            // (the page inset in a panes page, so the first and last panes line up with the header band; the pane inset elsewhere).
            vars[`--starci-core-pane-is-${breakpoint}`] = edges?.inline === true ? "var(--grammar-pane-inset-inline)" : "var(--grammar-pane-outer-inset-inline)"
            vars[`--starci-core-pane-ie-${breakpoint}`] = edges?.inlineEnd === true ? "var(--grammar-pane-inset-inline)" : "var(--grammar-pane-outer-inset-inline)"
            hasEdge = hasEdge || edges?.inline === true || edges?.block === true
            vars[`--starci-core-pane-be-${breakpoint}`] = edges?.blockEnd === "divider"
                ? "var(--grammar-pane-inset-block-end-divider)"
                : "var(--grammar-pane-inset-block-end-outer)"
        }
    }
    const style: CustomProperties = { gridArea: area, ...vars }
    // The head band: the title row, row 1 (its bottom line the band's edge) and row 2 on the pane's toolbar tier, all in the one sticky head.
    const headHost = head?.tabs === undefined ? "pane-head-slot" : head.tabs[1] === undefined ? "pane-head-slot-tabs" : "pane-head-slot-filter"
    const headBand = head === undefined ? null : (
        <PaneHostContext.Provider value={headHost}>
            <PaneSection align={head.tabs === undefined ? "center" : "start"}>
                <PaneHeader
                    title={head.title}
                    {...(head.description === undefined ? {} : { description: head.description })}
                    {...(head.actions === undefined ? {} : { actions: head.actions })}
                    {...(head.onClose === undefined ? {} : { close: { label: head.closeLabel ?? "", onPress: head.onClose } })}
                />
                {head.tabs === undefined ? null : <TabsLineHost><Tabs {...head.tabs[0]} inset="none" /></TabsLineHost>}
                {head.tabs?.[1] === undefined ? null : <PageToolbar {...toolbarOfRow(head.tabs[1])} />}
            </PaneSection>
        </PaneHostContext.Provider>
    )
    const stack = <div className="starci-core-pane-stack" data-grammar-pane-stack="true" data-grammar-in-pane="true">{headBand}{children}</div>
    const body = scroll
        ? (
            <VerticalScrollRegionPart
                ref={place}
                aria-label={label}
                className="starci-core-pane-scroll"
                isScrollable
            >
                {stack}
            </VerticalScrollRegionPart>
        )
        : stack
    const footed = footer === undefined ? body : (
        <>
            {scroll ? body : <div className="starci-core-pane-body" data-grammar-pane-body="true">{body}</div>}
            <div className="starci-core-pane-footer" data-grammar-pane-footer-slot="true" data-grammar-in-pane="true">
                <div className="starci-core-pane-stack" data-grammar-in-pane="true">
                    <PaneHostContext.Provider value="pane-footer">{footer}</PaneHostContext.Provider>
                </div>
            </div>
        </>
    )
    const content = <PaneContext.Provider value={pane}><Stand isInPane>{footed}</Stand></PaneContext.Provider>
    const shared = {
        className: "starci-core-pane",
        "data-component": "Pane",
        "data-tier": "frame",
        "data-grammar-pane-area": area,
        "data-grammar-pane-scroll": scroll ? "true" : undefined,
        "data-grammar-pane-head": head === undefined ? undefined : "true",
        "data-grammar-pane-head-tabs": head?.tabs === undefined ? undefined : "true",
        "data-grammar-pane-head-filter": head?.tabs?.[1] === undefined ? undefined : "true",
        "data-grammar-pane-footer": footer === undefined ? undefined : "true",
        "data-grammar-pane-inset": inset,
        "data-grammar-pane-content": contentKind ?? "cards",
        "data-grammar-pane-content-explicit": contentKind === undefined ? undefined : "true",
        style,
    }
    return label === undefined || scroll
        ? <div {...shared}>{content}</div>
        : <section {...shared} aria-label={label}>{content}</section>
}

export type PaneGridProps = Omit<AriaAttributes, "aria-label"> & {
    readonly id?: string
    readonly role?: AriaRole
    readonly lang?: string
    readonly dir?: "ltr" | "rtl" | "auto"
    readonly "data-testid"?: string
    /** Accessible name for the whole grid landmark. */
    readonly label: string
    /**
     * `grid-template-areas` rows, for example `["a b c", "d d d"]`; `.` is an empty cell. Give an object keyed by
     * breakpoint (`base`, `medium` from 48rem, `wide` from 70rem) to rearrange: a pane whose area is missing at a
     * breakpoint is hidden there, or becomes a drawer when it has `collapse="drawer"`. A single array arranges the
     * grid from `base` up, except that a pane with `collapse="drawer"` leaves it below 48rem.
     */
    readonly areas: PaneResponsive<ReadonlyArray<string>>
    /** Column tracks, left to right (also per breakpoint); a missing track is `fill`. */
    readonly columns?: PaneResponsive<ReadonlyArray<PaneTrack>>
    /**
     * Row tracks, top to bottom (also per breakpoint); a missing track is `fill`. The grid is the height of the page, so `auto` is a row as tall as
     * its content only beside a `fill` row: rows that are all `auto` share the whole height between them.
     */
    readonly rows?: PaneResponsive<ReadonlyArray<PaneTrack>>
    /** `Pane` elements as direct children (`null`, `false` and arrays of Panes are legal; anything else throws, in production too). A `Pane` built in a server component is recognised. */
    readonly children?: ReactNode
}

const LAZY_TYPE = Symbol.for("react.lazy")

/**
 * Whether an element type is `Pane`. A `Pane` built in a React Server Component reaches the client as a lazy client reference
 * (`$$typeof: react.lazy`), not as the `Pane` function: its lazy is read here (a pending one suspends, as React reads any lazy) and
 * compared with `Pane`, so a server-built pane is a pane.
 */
const isPaneType = (type: unknown): boolean => {
    if (type === Pane) return true
    if (typeof type !== "object" || type === null || (type as { readonly $$typeof?: symbol }).$$typeof !== LAZY_TYPE) return false
    const lazy = type as { readonly _init?: (payload: unknown) => unknown; readonly _payload?: unknown }
    if (typeof lazy._init !== "function") return false
    const resolved = lazy._init(lazy._payload)
    return resolved === Pane || (typeof resolved === "object" && resolved !== null && (resolved as { readonly default?: unknown }).default === Pane)
}

const isPane = (child: ReactNode): child is ReactElement<PaneProps> =>
    isValidElement(child) && isPaneType(child.type)

/** A readable name for a child that is not a Pane, for `PANE_GRID_CHILD_NOT_PANE`. */
const childTypeName = (child: ReactNode): string => {
    if (!isValidElement(child)) return typeof child
    const { type } = child
    if (typeof type === "string") return type
    if (typeof type === "function") return type.name === "" ? "component" : type.name
    if (typeof type === "symbol") return "Fragment"
    // A lazy or a client reference that is not a Pane: the shape of a child built in a server component.
    return "a client reference that is not a Pane (a Pane built in a server component: mark the module that builds the PaneGrid children \"use client\")"
}

/** Whether the area is in the first grid column wherever it appears: its drawer then opens from the start side. */
const isStartColumn = (models: Models, area: string): boolean =>
    paneBreakpoints.some((breakpoint) => parseAreas(models[breakpoint].areas).some((row) => row[0] === area))

const gridVars = (models: Models, hasTrigger: (breakpoint: PaneBreakpoint) => boolean): CustomProperties => {
    const vars: Record<string, string> = {}
    for (const breakpoint of paneBreakpoints) {
        const model = models[breakpoint]
        vars[`--starci-core-pane-grid-areas-${breakpoint}`] = model.areas.map((row) => `"${row}"`).join(" ")
        vars[`--starci-core-pane-grid-columns-${breakpoint}`] = model.columns.map(trackToCss).join(" ")
        vars[`--starci-core-pane-grid-rows-${breakpoint}`] = model.rows.map(trackToCss).join(" ")
        vars[`--starci-core-pane-grid-triggers-${breakpoint}`] = hasTrigger(breakpoint) ? "flex" : "none"
    }
    return vars
}

/** The parts whose strip is a pane's head when they open its first band (0.64.55): a vault's note tabs and its side panel. */
const TAB_STRIP_HEADS = ["starci-core-note-tabs", "starci-core-side-panel"] as const

/** Whether a pane's stack opens with a tab-strip head (a first band whose first element is a `NoteTabs` or a `SidePanel`). */
const paneHasTabStripHead = (pane: Element): boolean => {
    const first = pane.querySelector(".starci-core-pane-stack")?.firstElementChild?.firstElementChild
    return first !== null && first !== undefined && TAB_STRIP_HEADS.some((name) => first.classList.contains(name))
}

/** Whether a pane's stack opens with a head: a first band that is a `header`, one whose first element is a `PaneHeader`, or a tab-strip head. */
const paneHasHead = (pane: Element): boolean => {
    const first = pane.querySelector(".starci-core-pane-stack")?.firstElementChild
    if (first === null || first === undefined) return false
    // A section that opens with a header and holds more than it is content, not a head: cutting it to the head's height would lose the rest.
    const isHeaderAlone = first.firstElementChild?.classList.contains("starci-core-pane-header") === true && first.childElementCount === 1
    return first.tagName === "HEADER" || isHeaderAlone || paneHasTabStripHead(pane)
}

/**
 * The panes that stand in a stack: another shown pane is above or below them and none is beside them. Read from the boxes, so it holds for every arrangement and for
 * nested grids; the height of a head never changes the answer.
 */
const stackedPanes = (leaves: ReadonlyArray<Element>): ReadonlySet<Element> => {
    const shown = leaves.map((pane) => ({ pane, box: pane.getBoundingClientRect() })).filter(({ box }) => box.width > 0 && box.height > 0)
    return new Set(shown
        .filter(({ pane, box }) => shown.length > 1 && !shown.some((other) => other.pane !== pane && other.box.top < box.bottom - 1 && other.box.bottom > box.top + 1))
        .map(({ pane }) => pane))
}

/**
 * The shared head row (0.37.3) is decided per outermost grid: `row` when EVERY leaf pane (a pane that holds no PaneGrid) has a head, `lone` when only some do or
 * when a pane stands in a stack (its head then has no neighbour to be level with, `data-grammar-pane-head-size="own"`), `none` when none does. CSS cannot ask "does every pane have a head" (no nested `:has`), so the grid writes the answer on its tracks and keeps it current.
 */
const useHeadRowMode = () => {
    const ref = useRef<HTMLDivElement>(null)
    const [headRowMode, setHeadRowMode] = useState<PaneHeadRowMode>("none")
    useEffect(() => {
        const tracks = ref.current
        if (tracks === null || tracks.closest(".starci-core-pane") !== null) return undefined
        const decide = () => {
            const leaves = Array.from(tracks.querySelectorAll(".starci-core-pane")).filter((pane) => pane.querySelector(".starci-core-pane-grid") === null)
            const heads = leaves.filter(paneHasHead).length
            // A head that ends in its own tab strip (split panes, each with its own head and tabs) is a sub-head taller than the row: no
            // shared row line can cross it, so every head of the grid then stands alone on its own line.
            const tabbed = leaves.some((pane) => paneHasHead(pane) && pane.querySelector(".starci-core-pane-stack > .starci-core-pane-section:first-child > .starci-core-tabs-frame") !== null)
            const stacked = stackedPanes(leaves)
            for (const pane of leaves) {
                if (stacked.has(pane)) pane.setAttribute("data-grammar-pane-head-size", "own")
                else pane.removeAttribute("data-grammar-pane-head-size")
            }
            const mode: PaneHeadRowMode = heads === 0 ? "none" : heads === leaves.length && !tabbed && stacked.size === 0 ? "row" : "lone"
            if (tracks.getAttribute("data-grammar-head-row") !== mode) tracks.setAttribute("data-grammar-head-row", mode)
            setHeadRowMode((previous) => (previous === mode ? previous : mode))
            // A row that holds a tab-strip head (note tabs, a side panel) is the strips' height, the touch size (0.64.55): every head of it, a PaneHeader too, is 44.
            const size = mode === "row" && leaves.some(paneHasTabStripHead) ? "tab" : null
            if (size === null) tracks.removeAttribute("data-grammar-head-row-size")
            else if (tracks.getAttribute("data-grammar-head-row-size") !== size) tracks.setAttribute("data-grammar-head-row-size", size)
            const inWorkspace = tracks.getAttribute("data-grammar-in-workspace-page") === "true"
            for (const pane of leaves) {
                const stack = pane.querySelector(".starci-core-pane-stack")
                if (stack === null || stack.closest(".starci-core-pane-footer") !== null) continue
                const spacer = inWorkspace && mode === "row" && !paneHasHead(pane)
                if (spacer) stack.setAttribute("data-grammar-head-spacer", "true")
                else stack.removeAttribute("data-grammar-head-spacer")
            }
        }
        /*
         * The head height grows with a head that wraps (0.64.66). Every head is `--_pane-head-size` tall and the grid's one divider stands at that
         * height, so a PaneHeader whose description wraps (a phone) crossed the line. A head is measured by its PaneHeader's own box, which stays natural
         * inside the fixed band: its height beyond the touch minimum is what the band lacks, and the tallest head sets one size for the whole row, so
         * the heads and the divider stay level. A head in a stack is out of it: it takes its own height and lends none. Written on the tracks (nested grids inherit it); removed again when nothing wraps.
         */
        const GROW = "--_pane-head-size"
        const grow = () => {
            let tallest: { readonly band: HTMLElement; readonly extra: number } | null = null
            // A chat frame's header is as tall as what it holds: it never lends that height to the heads beside it unless its PaneHeader is all it holds.
            for (const header of tracks.querySelectorAll<HTMLElement>(".starci-core-pane-header")) {
                const band = header.parentElement
                // only a head: the first band of a pane's stack, holding the PaneHeader as its first element
                if (band === null || band.parentElement?.firstElementChild !== band || band.firstElementChild !== header || (band.classList.contains("starci-core-pane-section") && header.nextElementSibling !== null)) continue
                const isChat = band.classList.contains("starci-core-chat-frame-header")
                if (isChat ? header.nextElementSibling !== null : !band.classList.contains("starci-core-pane-section")) continue
                if (band.closest('[data-grammar-pane-head-size="own"]') !== null) continue
                // a pane squeezed to nothing breaks its head at every word and shows none of it
                if (header.offsetWidth === 0) continue
                const floor = Number.parseFloat(getComputedStyle(header).minHeight) || 0
                // without the touch minimum the head is no bar (Core's read pane): its band is as tall as its words and lends nothing
                if (floor === 0) continue
                const extra = header.offsetHeight - floor
                if (extra > 0.5 && (tallest === null || extra > tallest.extra)) tallest = { band, extra }
            }
            if (tallest === null) {
                tracks.style.removeProperty(GROW)
                return
            }
            // the base size is read with the override lifted, so the size never compounds on its own growth
            tracks.style.removeProperty(GROW)
            const baseSize = tallest.band.getBoundingClientRect().height
            // a chat header has grown by itself already; a pane's head is held at the one size and lacks the extra
            const lacking = tallest.band.classList.contains("starci-core-chat-frame-header") ? 0 : tallest.extra
            if (baseSize > 0) tracks.style.setProperty(GROW, `${Math.ceil(baseSize + lacking)}px`)
        }
        // The arrangement changes with the grid's width, so a new size asks again which panes are stacked before it measures the heads.
        const resizes = new ResizeObserver(() => {
            decide()
            grow()
        })
        const observeHeaders = () => {
            resizes.disconnect()
            resizes.observe(tracks)
            for (const header of tracks.querySelectorAll(".starci-core-pane-header")) resizes.observe(header)
        }
        const refresh = () => {
            decide()
            observeHeaders()
            grow()
        }
        refresh()
        const observer = new MutationObserver(refresh)
        observer.observe(tracks, { childList: true, subtree: true })
        return () => {
            observer.disconnect()
            resizes.disconnect()
        }
    }, [])
    return [ref, headRowMode] as const
}

/** The grid's own width under which its panes stack (the compact boundary, 48rem of 16px). */
const STACKED_UNDER_PX = 768
/** The grid's own width from which the `wide` arrangement holds (70rem of 16px); under it a multi-row arrangement grows with its content. */
const WIDE_FROM_PX = 1120
/** The areas whose pane is a surface of its own; every other pane stands on the page ground. */
const SURFACE_AREAS: ReadonlySet<string> = new Set(["main", "room", "thread", "chat"])

const areaOf = (pane: Element) => pane.getAttribute("data-grammar-pane-area") ?? ""

/** The pane is a surface itself: a declared well of cards and a pane that only holds a grid of its own are not. */
const isSurface = (pane: Element) => SURFACE_AREAS.has(areaOf(pane))
    && !(pane.getAttribute("data-grammar-pane-content") === "cards" && pane.hasAttribute("data-grammar-pane-content-explicit"))
    && pane.querySelector(".starci-core-pane-grid") === null

/** The pane shows a surface: it is one, or a pane of the grid it holds is one. */
const showsSurface = (pane: Element) => isSurface(pane) || [...pane.querySelectorAll(".starci-core-pane")].some(isSurface)

/**
 * PANE-GRID-STACKED (0.37.14): CSS container queries pick the arrangement, but they cannot restyle the grid's own box, so the grid writes `data-grammar-pane-stacked="grow"`
 * on itself while it is narrower than the stacking breakpoint and holds no chat frame, nor a footer of a pane that stands alone; the stylesheet then lets the grid, its tracks and its panes grow with their content (the page scrolls once).
 */
const useStackedMode = () => {
    const ref = useRef<HTMLElement>(null)
    useLayoutEffect(() => {
        const grid = ref.current
        if (grid === null) return undefined
        const decide = () => {
            // A grid with a chat frame or a scrolling band keeps its bounded height: only those scroll inside their pane. A `Pane scroll` is no such band: stacked, it grows too and the page scrolls once.
            const hasBounded = grid.querySelector('.starci-core-pane-section[data-grammar-pane-section-scroll="true"], .starci-core-chat-frame') !== null
            const hasFooter = grid.querySelector('.starci-core-pane[data-grammar-pane-footer="true"]') !== null
            // Between the stacking step and the wide step (768 to 1120) an arrangement that stacks panes in more than one row shared the
            // bounded height in equal shares (two panes at half height, a third row clipped): stacked panes take their natural height there too.
            const width = grid.getBoundingClientRect().width
            const tracks = grid.querySelector<HTMLElement>(":scope > .starci-core-pane-grid-tracks")
            // The arrangement shown is read from its areas (one quoted string per row), which the grow rule never changes, so the answer cannot flip-flop.
            const areaRows = tracks === null ? [] : getComputedStyle(tracks).gridTemplateAreas.match(/"[^"]*"/g) ?? []
            const rowCount = tracks === null ? 1 : areaRows.length
            const stacksRows = width < WIDE_FROM_PX && rowCount > 1
            // So does a pane with a footer that stands alone. With another pane under it the foot would stand in the middle of the screen, so they grow and the foot sticks to the end of the screen.
            const isGrowing = (width < STACKED_UNDER_PX || stacksRows) && !hasBounded && !(hasFooter && rowCount < 2)
            if (isGrowing) grid.setAttribute("data-grammar-pane-stacked", "grow")
            else grid.removeAttribute("data-grammar-pane-stacked")
            if (tracks === null) return
            // Stacked, the last row takes the height the page has left (never the first ones), and its panes say they stand at the grid's foot, so the bar under them knows their ground (`host`: the pane holds a grid of its own, whose foot panes say it).
            tracks.style.setProperty("--_pane-stacked-rows", `${"auto ".repeat(Math.max(0, rowCount - 1))}minmax(auto, 1fr)`)
            const footAreas = (areaRows.at(-1) ?? "").slice(1, -1).split(" ")
            // A pane without a surface stands on the page ground, so its lists stand as a page's do, at every width; only in an arrangement that shows a pane with a surface, beside it or under it, are they bare.
            const shownRows = areaRows.map((row) => new Set(row.slice(1, -1).split(" ")))
            const surfaceAreas = new Set([...tracks.children].filter(showsSurface).map(areaOf))
            for (const pane of tracks.children) {
                const area = areaOf(pane)
                const ownRows = shownRows.filter((row) => row.has(area))
                const isBesideSurface = shownRows.some((row) => [...row].some((other) => other !== area && surfaceAreas.has(other)))
                if (ownRows.length > 0 && !isSurface(pane) && !isBesideSurface) pane.setAttribute("data-grammar-pane-ground", "page")
                else pane.removeAttribute("data-grammar-pane-ground")
                if (footAreas.includes(area)) pane.setAttribute("data-grammar-pane-foot", pane.querySelector(".starci-core-pane-grid") === null ? "true" : "host")
                else pane.removeAttribute("data-grammar-pane-foot")
            }
        }
        decide()
        const mutations = new MutationObserver(decide)
        mutations.observe(grid, { childList: true, subtree: true })
        if (typeof ResizeObserver === "undefined") return () => mutations.disconnect()
        const observer = new ResizeObserver(decide)
        observer.observe(grid)
        return () => { observer.disconnect(); mutations.disconnect() }
    }, [])
    return ref
}

/** The least height a chat grid is given in a scrolling page: a head, a few lines of thread and a composer (24rem). */
const CHAT_MIN_PX = 384

/**
 * A chat in a scrolling page. A `report` page gives no height, so a grid holding a chat grew with the thread and the composer
 * went below the screen. The outermost such grid is bounded to the room between its own top (the page unscrolled) and the foot of the scroll port, never under
 * `CHAT_MIN_PX` nor over the port: the thread then scrolls and the head and composer stay whole. A workspace page already gives a height and is left alone.
 */
const useChatRoom = (ref: { readonly current: HTMLElement | null }) => {
    useLayoutEffect(() => {
        const grid = ref.current
        const page = grid?.closest(".starci-core-page[data-grammar-page-layout='report']")
        if (grid === null || grid === undefined || page === null || page === undefined || grid.parentElement?.closest(".starci-core-pane-grid") != null) return undefined
        const bound = () => {
            if (grid.querySelector(".starci-core-chat-frame") === null) {
                grid.style.removeProperty("max-block-size")
                return
            }
            const { height, offset } = roomInPort(grid)
            const next = `${String(Math.round(Math.min(height, Math.max(CHAT_MIN_PX, height - offset))))}px`
            if (height > 0 && grid.style.maxBlockSize !== next) grid.style.maxBlockSize = next
        }
        bound()
        const mutations = new MutationObserver(bound)
        mutations.observe(grid, { childList: true, subtree: true })
        window.addEventListener("resize", bound)
        const resizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(bound)
        resizes?.observe(page)
        // The port too: a phone's bottom bar that is hidden or shown changes the port and not the page.
        resizes?.observe(scrollPortOf(grid))
        return () => { resizes?.disconnect(); mutations.disconnect(); window.removeEventListener("resize", bound) }
    }, [ref])
}

/**
 * Use when parts touch, fill the height and scroll each on its own; not when the page scrolls once: `Grid kind="main-rail"` or `DocsFrame`.
 *
 * Generic bounded pane grid: named areas laid out flush, each pane optionally its own scroll owner.
 *
 * The host supplies a height; the grid fills it and owns the height chain below. Panes sit with no gap, and a change of ground separates
 * neighbours; only rows draw a line between them.
 * The arrangement is chosen per breakpoint by CSS container queries on the
 * grid's own width, so there is no layout shift. A pane with `collapse="drawer"` becomes a Drawer opened from a
 * trigger above the grid wherever its area is not arranged. Grammar supplies layout only and no business meaning:
 * the app composes its own pieces into the panes. While a drawer is open its pane renders a second time inside it.
 */
export const PaneGrid = (props: PaneGridProps) => {
    const { label, areas, columns, rows, children, ...sectionProps } = props
    const flat = Children.toArray(children)
    const parent = usePaneContext()
    useEffect(() => parent?.register(), [parent])
    const isInSection = useContext(InPaneSectionContext)
    useEffect(() => {
        if (isDevelopment && isInSection) console.error(`PANE_GRID_IN_SECTION: ${label}: a PaneGrid stands in a Pane, never inside a PaneSection`)
    }, [isInSection, label])
    // A child that is not a Pane is refused in production too: dropping it would draw an empty grid with no sign of why.
    const stray = flat.find((child) => !isPane(child))
    if (stray !== undefined) throw new Error(`PANE_GRID_CHILD_NOT_PANE: ${childTypeName(stray)}`)
    const panes = flat.filter(isPane)
    const [tracksRef, ownHeadRowMode] = useHeadRowMode()
    const inheritedHeadRow = usePaneHeadRow()
    const headRowMode = parent === undefined ? ownHeadRowMode : inheritedHeadRow ?? ownHeadRowMode
    const gridRef = useStackedMode()
    useChatRoom(gridRef)
    const drawers = panes.filter((pane) => pane.props.collapse === "drawer")
    const hasBar = (pane: ReactElement<PaneProps>) => pane.props.trigger === undefined || pane.props.trigger === "bar"
    const [openHeads, setOpenHeads] = useState<ReadonlySet<string>>(() => new Set())
    const collapsedKey = drawers.map((pane) => pane.props.area).join(" ")
    const models = useMemo(
        () => buildResponsivePaneGridModels(
            areas,
            columns,
            rows,
            new Set(collapsedKey === "" ? [] : collapsedKey.split(" ")),
        ),
        [areas, columns, rows, collapsedKey],
    )
    const style: CustomProperties = gridVars(models, (breakpoint) =>
        drawers.some((pane) => hasBar(pane) && models[breakpoint].edges[pane.props.area] === undefined))

    const headAreas = drawers.filter((pane) => pane.props.trigger === "head").map((pane) => pane.props.area).join(" ")
    const opener = useMemo<PaneOpenerValue>(() => ({
        has: (area) => headAreas.split(" ").includes(area),
        open: (area) => setOpenHeads((current) => new Set(current).add(area)),
        displays: (area) => ({
            base: models.base.edges[area] === undefined ? "inline-flex" : "none",
            medium: models.medium.edges[area] === undefined ? "inline-flex" : "none",
            wide: models.wide.edges[area] === undefined ? "inline-flex" : "none",
        }),
    }), [headAreas, models])
    // A head-opened drawer pane gets the grid's own open state; PaneDrawer then treats it like a pane the app controls.
    const drawerFor = (pane: ReactElement<PaneProps>): ReactElement<PaneProps> => pane.props.trigger === "head"
        ? cloneElement(pane, {
            trigger: "none",
            isOpen: openHeads.has(pane.props.area),
            onOpenChange: (isOpen: boolean) => setOpenHeads((current) => {
                const next = new Set(current)
                if (isOpen) next.add(pane.props.area)
                else next.delete(pane.props.area)
                return next
            }),
        } as Partial<PaneProps>)
        : pane

    const pageChrome = usePageChrome()
    return (
        <section
            {...sectionProps}
            ref={gridRef}
            aria-label={label}
            className={"starci-core-pane-grid"}
            data-component="PaneGrid"
            data-tier="frame"
            data-grammar-pane-grid="true"
        >
            {drawers.length === 0 ? null : (
                <div className="starci-core-pane-grid-triggers" data-grammar-triggers={drawers.some(hasBar) ? "bar" : "none"} style={style}>
                    {drawers.map((pane) => (
                        <PaneDrawer
                            key={pane.props.area}
                            pane={drawerFor(pane)}
                            placement={isStartColumn(models, pane.props.area) ? "left" : "right"}
                            models={models}
                        />
                    ))}
                </div>
            )}
            <PaneModelsContext.Provider value={models}>
                <PaneOpenerContext.Provider value={opener}>
                    <PaneHeadRowContext.Provider value={headRowMode}>
                        <div ref={tracksRef} className="starci-core-pane-grid-tracks" {...(pageChrome?.layout === "workspace" ? { "data-grammar-in-workspace-page": "true" } : {})} style={style}>
                            {panes}
                        </div>
                    </PaneHeadRowContext.Provider>
                </PaneOpenerContext.Provider>
            </PaneModelsContext.Provider>
        </section>
    )
}

/** The drawer's pane context: the content inset with the block end on the outer edge; nothing to register against. */
const drawerRegister = () => () => {}

const PaneDrawer = ({ pane, placement, models }: {
    readonly pane: ReactElement<PaneProps>
    readonly placement: "left" | "right"
    readonly models: Models
}) => {
    const { props } = pane
    const drawerPane = useMemo<PaneContextValue>(
        () => ({ area: props.area, inset: "content", register: drawerRegister }),
        [props.area],
    )
    // The drawer portals into the nearest Grammar root, never the body: outside it no family selector, token or spacing rule applies.
    const { anchor, container } = useOverlayContainer("Drawer")
    if (props.collapse !== "drawer") return null
    const drawerVars: CustomProperties = { "--_pane-be": "var(--grammar-pane-inset-block-end-outer)" }
    const drawerHeaderStyle: CSSProperties = { paddingInline: "var(--grammar-pane-inset-inline)" }
    const triggerStyle: CustomProperties = {}
    const vars: Record<string, string> = {}
    for (const breakpoint of paneBreakpoints) {
        vars[`--starci-core-pane-trigger-${breakpoint}`] = models[breakpoint].edges[props.area] === undefined ? "inline-flex" : "none"
    }
    Object.assign(triggerStyle, vars)
    return (
        <Drawer {...(props.isOpen === undefined ? {} : { isOpen: props.isOpen })} {...(props.onOpenChange === undefined ? {} : { onOpenChange: props.onOpenChange })}>
            {props.trigger === "none" || props.trigger === "head" ? null : (
                <Drawer.Trigger className="starci-core-pane-trigger" style={triggerStyle}>
                    {props.openLabel}
                </Drawer.Trigger>
            )}
            {anchor}
            {container === null ? null : <Drawer.Backdrop UNSTABLE_portalContainer={container}>
                <Drawer.Content className="starci-core-pane-drawer-content" placement={placement}>
                    <Drawer.Dialog className="starci-core-pane-drawer-dialog" data-grammar-nesting="surface">
                        <SurfaceNesting host="overlay">
                            <Drawer.Header className="starci-core-pane-drawer-header" style={drawerHeaderStyle}>
                                <Drawer.Heading>{props.collapseLabel}</Drawer.Heading>
                            </Drawer.Header>
                            <Drawer.CloseTrigger
                                aria-label={props.closeLabel}
                                className="starci-core-pane-drawer-close"
                            >
                                <HeroXMark aria-hidden="true" data-slot="close-button-icon" />
                            </Drawer.CloseTrigger>
                            <Drawer.Body className="starci-core-pane-drawer-body">
                                <VerticalScrollRegionPart
                                    aria-label={props.collapseLabel}
                                    className="starci-core-pane-drawer-scroll"
                                    data-grammar-pane-area={props.area}
                                    data-grammar-pane-inset="content"
                                    isScrollable
                                    style={drawerVars}
                                >
                                    <PaneContext.Provider value={drawerPane}>
                                        <div className="starci-core-pane-stack" data-grammar-pane-stack="true">{props.children}</div>
                                    </PaneContext.Provider>
                                </VerticalScrollRegionPart>
                            </Drawer.Body>
                        </SurfaceNesting>
                    </Drawer.Dialog>
                </Drawer.Content>
            </Drawer.Backdrop>}
        </Drawer>
    )
}

// The marker Page reads (0.48.0): it survives where the identity check does not (a server component rendering the grid hands Page a client reference).
PaneGrid.displayName = "PaneGrid"
;(PaneGrid as typeof PaneGrid & { grammarFrame?: string }).grammarFrame = "PaneGrid"
