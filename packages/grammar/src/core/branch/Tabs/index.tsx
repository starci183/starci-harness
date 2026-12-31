"use client"

import { useIsLoading, withRegionInert } from "../../regionScope.js"
import { Badge } from "../../leaf/Badge/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { Tabs as HeroTabs } from "@heroui/react"
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type ReactNode, type SyntheticEvent } from "react"
import { PlainPressable } from "../../PlainPressable.js"
import { visibleOptionIndexes } from "../../fitIndexes.js"
import { lengthPx } from "../../lengthPx.js"
import { DropdownMenu } from "../DropdownMenu/index.js"
import { HorizontalScrollFrame } from "../../HorizontalScrollFrame.js"
import {
    tabContentClassName,
    tabLabelClassName,
    tabsClassName,
    tabsFrameClassName,
} from "./classNames.js"
import type { NoChildren } from "../../tier.js"
import { useRefuseInCardActions, useTabsLineDefault } from "../../zoneContext.js"
import { READ_PANES, usePaneContext, usePaneHost } from "../../paneContext.js"
import { BoardStageNameContext } from "../../boardStageNameContext.js"
import { Stand } from "../../standingContext.js"

/** One stable peer destination rendered by the Core tab object. */
export type TabItem = {
    readonly id: string
    readonly label: string
    readonly leading?: ReactNode
    /**
     * How many items the view holds, drawn as a 12px chip after the label (0.36.0), never as "· N" text in the label. Neutral (grey)
     * for an ordinary quantity. Page tabs (layers 1 and 2) hide the chip when it is `0`; filter tabs inside a table or list show a grey `0`. Leave it out while
     * the count is unknown.
     */
    readonly count?: number
    /**
     * The count is work waiting for the owner (to handle, to approve, an error): its chip is red (the danger soft pair). Only then; a plain quantity
     * ("All 5") stays neutral, selected or not (0.36.0).
     */
    readonly isAttention?: boolean
    /** Whether this tab is unavailable for selection or link navigation. */
    readonly isDisabled?: boolean
    /**
     * The route this tab opens. A tab with `href` is a link tab: it renders an anchor, navigates through the
     * `GrammarRoot` router (`navigate`, `useHref`) or the browser, and needs no `onSelect`, so a server page can pass
     * its page tabs as plain data. The selected link tab follows the current path unless `selectedKey` is given.
     */
    readonly href?: string
    /**
     * A progress line on this tab (0.64.65, h-grammar-mobile-2): how far the view the tab stands for has run, from `0` (nothing) to `1` (all),
     * for a strip of AUTO-ADVANCING views (a reel of demos, a story, a carousel of cases) where each tab plays and hands over to the next.
     * Give it on every tab of such a strip (a tab not yet played `0`, a played one `1` or `0` as the reel decides, the playing one its share):
     * each tab then draws a thin empty track under its label and fills it from the reading start in the strip's accent; the strip's own
     * selected underline gives way to it, since the line that fills IS the selection's mark. The app owns the clock (a player's time, a
     * timer) and passes the share as it changes; Grammar draws it, clamped to 0..1, and moves the fill smoothly between two values except
     * under reduced motion, where it steps. The line is decoration (`aria-hidden`); the view's own player carries its state for assistive
     * technology. Underline (secondary) tabs only; it works in a strip that scrolls (`HorizontalScrollRegion`'s fading edges and page
     * controls), where the selected tab is kept in view as it is anywhere.
     */
    readonly progress?: number
}

/**
 * Which component switches what: `Tabs` switch the views or periods of one block, or filter its list (the `filter` row of its
 * `Section`); `Select` or `RadioGroup` chooses a form value; a `Button` holds a command, never a selection state.
 * Two joined buttons or pills acting as tabs are banned (`fe-grouped-choice-control`, `no-button-view-switch`).
 *
 * Business-neutral peer tabs with the shared horizontal frame owning overflow, scroll shadows and the directional
 * controls. Controlled tabs pass `selectedKey` and `onSelect`; link tabs pass an `href` on every item and the selected
 * tab is the one whose `href` matches the current path (the exact path, else the longest `href` the path lies under).
 */
type TabsCommon = NoChildren & {
    readonly label: string
    /**
     * The selected tab. Required for controlled tabs; link tabs derive it from the current path when it is omitted.
     *
     * `null` is "no tab selected": the page stands OUTSIDE this tab set (a profile page whose header shows the section's tabs, a detail page under none of
     * them). Nothing draws as current: no underline, no selected ink, no `aria-selected` (every tab reads `false`) and no line-tab path match. The strip
     * stays a working strip: the first enabled tab remains the keyboard's tab stop, and choosing any tab, the first one too, navigates or calls
     * `onSelect` as usual. Give `null` on purpose (a link tab strip derives its selection from the path only when `selectedKey` is omitted); in the page
     * header it is `tabs.selectedKey: null`, row 1 only (a filter row narrows a view, so it always has one).
     */
    readonly selectedKey?: string | null
    readonly onSelect?: (key: string) => void
    /**
     * The panel each tab controls (`aria-controls`): a function from the tab key to the id of its panel, or one id when a single
     * panel is swapped by every tab (page tabs control the page body). A string crosses a server boundary; a function does not.
     */
    readonly panelId?: string | ((key: string) => string)
    /** Keep stable labels visible when icon-only navigation would make peer views ambiguous. A tab with no `leading` icon always shows its label (0.9.11): it has nothing else to show. */
    readonly labelVisibility?: "responsive" | "always"
    /** Accessible name of the previous-tabs scroll caret. HeroUI hardcodes English; pass the localized text. Defaults to "Scroll tabs left". */
    readonly scrollPreviousLabel?: string
    /** Accessible name of the next-tabs scroll caret. Defaults to "Scroll tabs right". */
    readonly scrollNextLabel?: string
}

/**
 * Automatic cycling across the strip's enabled tabs (for a reel of demos, a story, or a carousel of cases).
 * `every` is the dwell duration in milliseconds per tab. While active, the strip automatically draws the
 * filling progress track under the active tab and hands over to the next enabled tab when the interval
 * completes, wrapping around to the first enabled tab.
 *
 * Advancing pauses on pointer hover, on keyboard focus inside the strip, when the document is hidden,
 * when `isPaused` is true, and under `prefers-reduced-motion: reduce`.
 */
export type TabsAdvance = {
    /** Dwell time per tab in milliseconds (must be finite and greater than zero). */
    readonly every: number
    /** External pause fact (for example, a dialog is open or the host reel is paused). */
    readonly isPaused?: boolean
}

/**
 * `secondary` (the default, HeroUI's secondary variant): the underline. `kind="views"` switches between views of a page, in the page
 * head. `kind="filter"` narrows one list that stays in place, in its `Section`'s `filter` row: drawn exactly as the page tabs (the same text
 * role, height, underline and count chip; a second tab row is never a smaller variant), each with its `count`; a strip wider than its row scrolls sideways (it never folds into a "+n" menu),
 * its edges fade where more tabs wait and the selected one is scrolled into view.
 * Exactly one line stands under the strip and the selected underline lies on it. A tablist is not a form field: choosing a value of a
 * form is a `Select` or `RadioGroup`.
 */
export type SecondaryTabsProps = TabsCommon & {
    readonly appearance?: "secondary"
    readonly kind?: "views" | "filter"
    /**
     * How a `kind="filter"` strip is drawn (0.46.2). `underline` (default) is the strip's own look. `pill` draws the same strip as pills on a track, the one pill look the
     * `appearance="primary"` switch already has (no second pill is drawn): for a short row of PRESETS that narrow a list ("All", "Mine", "Overdue"), where the choice reads as
     * picking a saved view rather than a tab of the page. It keeps what a filter strip has (a `count` chip per tab, `isAttention`, the sideways scroll with fading edges, the selected tab always
     * visible) and the pill strip's own: no line under it. Only with `kind="filter"`; a development error otherwise.
     */
    readonly shape?: "underline" | "pill"
    /** The accessible name of the menu that holds the folded tabs, e.g. `(count) => \`${count} more views\``. Views tabs only: a filter strip never folds (0.48.0), so it is ignored there. */
    readonly moreLabel?: (count: number) => string
    /**
     * The word the fold menu draws instead of "+n" (the app's own, e.g. "More"); the menu stays named by `moreLabel`, which
     * still says how many tabs it holds, so assistive technology hears the count the word does not show. On `views` tabs, giving it
     * makes the tabs that do not fit fold into that menu (the selected one stays visible) instead of scrolling.
     */
    readonly overflowLabel?: string
    readonly items: ReadonlyArray<TabItem>
    /** Page chrome owns whether the peer strip starts at the shared page inset. */
    readonly inset?: "page" | "none"
    /**
     * A command at the strip's end (a `Button`, a menu trigger): it stands inside the strip frame after the tab list and the
     * fold menu, vertically centred in the strip's height like a tab, so the strip's line (its own, or the host's) runs under it to the
     * column's end. An app never puts a Cluster beside the strip for this. Secondary tabs only.
     */
    readonly end?: ReactNode
    /**
     * Auto-advance across enabled tabs on a fixed interval (`every` in milliseconds). When set, the strip automatically
     * renders the filling progress track under the active tab and pauses on hover, focus inside the strip, hidden tab,
     * `isPaused`, and `prefers-reduced-motion: reduce`. Secondary (underline) tabs only.
     */
    readonly advance?: TabsAdvance
}

/** One option of a primary strip: a short label, no count, no destination. */
export type PrimaryTabItem = Omit<TabItem, "count" | "isAttention" | "href" | "progress"> & {
    readonly count?: never
    readonly isAttention?: never
    readonly href?: never
    /** A pill switch picks a mode of the same data; it never plays, so it draws no progress line. */
    readonly progress?: never
}

/** Two to four options. */
export type PrimaryTabItems =
    | readonly [PrimaryTabItem, PrimaryTabItem]
    | readonly [PrimaryTabItem, PrimaryTabItem, PrimaryTabItem]
    | readonly [PrimaryTabItem, PrimaryTabItem, PrimaryTabItem, PrimaryTabItem]

/**
 * `primary` (HeroUI's primary variant): a pill in a track, still `role="tab"`. It toggles a period or mode of the same data ("7 days /
 * 30 days", "Day / Week / Month") among 2 to 4 short, fixed options, and never navigates (whatever changes the route or
 * switches a block's views, "Board / Calendar / List", is the underline, secondary): no `count`, no
 * `href`, no more than four items (refused by the types, and by a development throw for what the types cannot see). It has no
 * line; it stands at the trailing edge of the head it switches (a `Section` `action`).
 */
export type PrimaryTabsProps = TabsCommon & {
    readonly appearance: "primary"
    readonly shape?: never
    readonly kind?: never
    readonly moreLabel?: never
    readonly overflowLabel?: never
    readonly inset?: never
    readonly end?: never
    readonly advance?: never
    readonly items: PrimaryTabItems
}

export type TabsProps = SecondaryTabsProps | PrimaryTabsProps

/** The room a box's own padding and border take on its line, in px. */
const inlineEdges = (box: Element): number => {
    const style = getComputedStyle(box)
    return [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((sum, value) => sum + (Number.parseFloat(value) || 0), 0)
}

/** A tab's own width, its words and its padding: on a phone the tabs share the strip, so the drawn box may be wider than what the tab needs. */
const tabWidth = (tab: Element): number => {
    const words = tab.querySelector("[data-grammar-tab-id]")
    return Math.ceil(words === null ? tab.getBoundingClientRect().width : words.getBoundingClientRect().width + inlineEdges(tab))
}

/** A path without its trailing slash, the root kept as `/`. */
const trimPath = (path: string): string => (path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path)

/**
 * The link tab the current path selects: the item whose `href` path is the current path, else the one with the
 * longest `href` path the current path lies under, else none.
 */
const tabKeyFromPath = (items: ReadonlyArray<TabItem>, pathname: string, base: string): string | undefined => {
    const current = trimPath(pathname)
    let best: { readonly id: string; readonly length: number } | undefined
    for (const item of items) {
        if (item.href === undefined) continue
        const path = trimPath(new URL(item.href, base).pathname)
        if (path === current) return item.id
        const under = path === "/" ? current.startsWith("/") : current.startsWith(`${path}/`)
        if (under && (best === undefined || path.length > best.length)) best = { id: item.id, length: path.length }
    }
    return best?.id
}

/** The current location's path, read on the client and kept current across history moves. */
const useLocationPath = (enabled: boolean): readonly [string | undefined, (path: string) => void] => {
    // Read in a layout effect, before the first paint of the ready strip, so the vendor indicator is mounted under the route's tab and never under the first one.
    const [path, setPath] = useState<string | undefined>(undefined)
    useLayoutEffect(() => {
        if (!enabled) return
        const read = () => setPath(window.location.pathname)
        read()
        window.addEventListener("popstate", read)
        return () => window.removeEventListener("popstate", read)
    }, [enabled])
    return [path, setPath]
}

/** Whether the user prefers reduced motion; auto-advancing strips pause and show a static mark when true. */
const usePrefersReducedMotion = (enabled: boolean): boolean => {
    const [reduced, setReduced] = useState(false)
    useEffect(() => {
        if (!enabled || typeof window === "undefined" || typeof window.matchMedia !== "function") return
        const query = window.matchMedia("(prefers-reduced-motion: reduce)")
        const update = () => setReduced(query.matches)
        update()
        query.addEventListener("change", update)
        return () => query.removeEventListener("change", update)
    }, [enabled])
    return reduced
}

/** Whether the document is currently hidden (background browser tab); auto-advancing strips pause while hidden. */
const useDocumentHidden = (enabled: boolean): boolean => {
    const [hidden, setHidden] = useState(false)
    useEffect(() => {
        if (!enabled || typeof document === "undefined") return
        const update = () => setHidden(document.hidden)
        update()
        document.addEventListener("visibilitychange", update)
        return () => document.removeEventListener("visibilitychange", update)
    }, [enabled])
    return hidden
}

/** A share clamped to 0..1; a value that is not a number (NaN from a player not ready yet) counts as nothing played. */
const clampShare = (share: number): number => (Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0)

type CustomProperties = CSSProperties & { readonly [name: `--${string}`]: string | undefined }

/**
 * One tab's progress line (0.64.65): the empty track across the tab's label box and its fill, scaled from the reading start by the share
 * or animated over `--_tab-advance-duration` when driven by `Tabs advance`. Decoration only: `aria-hidden`.
 */
const TabProgress = ({ share, advanceDurationMs, isAdvancing }: {
    readonly share: number
    readonly advanceDurationMs?: number
    readonly isAdvancing?: boolean
}) => {
    const fillStyle: CustomProperties = isAdvancing === true && advanceDurationMs !== undefined
        ? { "--_tab-advance-duration": `${String(advanceDurationMs)}ms` }
        : { "--starci-core-tab-progress": String(clampShare(share)) }
    return (
        <span className="starci-core-tab-progress" data-grammar-tab-progress="true" aria-hidden="true">
            <span
                className="starci-core-tab-progress-fill"
                {...(isAdvancing === true ? { "data-grammar-tab-advancing": "true" } : {})}
                style={fillStyle}
            />
        </span>
    )
}

/** Render peer tabs through Core's selected, accessible and responsive treatment. */
const TabsInner = (props: TabsProps) => {
    const items: ReadonlyArray<TabItem> = props.items
    const isPill = props.appearance === "primary"
    const filterPill = props.appearance !== "primary" && props.kind === "filter" && props.shape === "pill"
    if (props.appearance !== "primary" && props.shape === "pill" && props.kind !== "filter" && process.env.NODE_ENV !== "production") {
        throw new Error("Tabs shape=\"pill\" is the look of a filter strip: it needs kind=\"filter\". A mode or period switch is appearance=\"primary\".")
    }
    // One pill look: the primary switch's and the filter strip's pill are the same drawing (HeroUI's primary variant, a pill on a track).
    const isPillLook = isPill || filterPill
    const [isClientReady, setIsClientReady] = useState(false)
    const frameRef = useRef<HTMLDivElement>(null)
    const endRef = useRef<HTMLDivElement>(null)
    useRefuseInCardActions("Tabs")
    // The line owner is the host's, never a prop: the page header band wraps its strip in `TabsLineHost` (draws no line of its own, the indicator overlaps the host's divider); a standalone strip draws `--separator` itself.
    const hostLine = useTabsLineDefault()
    const paneHost = usePaneHost()
    const tabsHost = paneHost === "section-filter" || paneHost === "pane-section" || paneHost === "pane-head-slot-filter" ? paneHost : undefined
    const line: string = isPillLook ? "none" : hostLine
    // A primary strip is for a mode or a period of the same data: a few short fixed options, never a destination and never counted.
    if (isPill && process.env.NODE_ENV !== "production" && (items.length < 2 || items.length > 4 || items.some((item) => item.count !== undefined || item.href !== undefined || item.isAttention !== undefined))) {
        throw new Error("Tabs appearance=\"primary\" holds two to four short, fixed options with no count, no href and no attention mark; views, filters and destinations are the secondary (underline) tabs.")
    }
    // A loading region keeps the labels real (static chrome) and draws each count as the geometry of its ready box; the region makes the tabs inert.
    const isLoading = useIsLoading(undefined)
    useEffect(() => setIsClientReady(true), [])
    const advance = props.appearance === "primary" ? undefined : props.advance
    const hasAdvance = !isPillLook && advance !== undefined && Number.isFinite(advance.every) && advance.every > 0
    const isLinkTabs = items.some((item) => item.href !== undefined)
    const isUncontrolledAdvance = hasAdvance && props.selectedKey === undefined && !isLinkTabs
    const firstEnabledKey = (items.find((item) => item.isDisabled !== true) ?? items[0])?.id
    const [uncontrolledKey, setUncontrolledKey] = useState<string | undefined>(firstEnabledKey)
    const [locationPath, setLocationPath] = useLocationPath(isLinkTabs && props.selectedKey === undefined)
    // A path no link tab owns falls back to the first tab, so link tabs stay controlled from their first render.
    // `null` (no tab selected): the vendor keeps the first enabled tab as its selection, so the strip has its tab stop and its roving focus, and the
    // DOM says otherwise below (nothing selected, nothing drawn as current).
    const none = props.selectedKey === null
    const vendorNoneKey = none ? firstEnabledKey : undefined
    const validUncontrolledKey = uncontrolledKey !== undefined && items.some((item) => item.id === uncontrolledKey) ? uncontrolledKey : firstEnabledKey
    const selectedKey = none
        ? vendorNoneKey
        : props.selectedKey ?? (isLinkTabs && locationPath !== undefined ? tabKeyFromPath(items, locationPath, window.location.href) ?? items[0]?.id : isUncontrolledAdvance ? validUncontrolledKey : undefined)
    // The tab the page is on: nothing when no tab is selected.
    const currentKey = none ? undefined : selectedKey
    // In a Board's filter row the strip says which tab it has chosen, so a lone column that tab already names draws no head of its own.
    const sayStage = useContext(BoardStageNameContext)
    const paneArea = usePaneContext()?.area
    const isInSidePane = paneArea !== undefined && !READ_PANES.has(paneArea)
    const stripId = useId()
    const saidItem = props.appearance !== "primary" && props.kind === "filter" ? items.find((item) => item.id === currentKey) : undefined
    const saidLabel = saidItem?.label
    const saidCount = saidItem?.count
    useLayoutEffect(() => {
        if (sayStage === null || saidLabel === undefined) return
        sayStage(stripId, { label: saidLabel, count: saidCount })
        return () => sayStage(stripId, null)
    }, [sayStage, stripId, saidLabel, saidCount])
    const [isHovered, setIsHovered] = useState(false)
    const [isFocused, setIsFocused] = useState(false)
    const prefersReducedMotion = usePrefersReducedMotion(hasAdvance)
    const isDocumentHidden = useDocumentHidden(hasAdvance)
    const enabledIds = items.filter((item) => item.isDisabled !== true).map((item) => item.id)
    const enabledIdsKey = enabledIds.join("\u0000")
    const canCycle = hasAdvance && !none && currentKey !== undefined && enabledIds.length >= 2
    const isAdvancePaused = !canCycle || isLoading || isHovered || isFocused || isDocumentHidden || prefersReducedMotion || advance?.isPaused === true
    const elapsedRef = useRef(0)
    const startedAtRef = useRef<number | null>(null)
    const activeForTimerRef = useRef<string | undefined>(undefined)
    const onSelectRef = useRef(props.onSelect)
    onSelectRef.current = props.onSelect
    const advanceEvery = advance?.every
    useEffect(() => {
        if (!canCycle || advanceEvery === undefined || currentKey === undefined) return
        if (activeForTimerRef.current !== currentKey) {
            activeForTimerRef.current = currentKey
            elapsedRef.current = 0
            startedAtRef.current = null
        }
        if (isAdvancePaused) {
            if (startedAtRef.current !== null) {
                elapsedRef.current = Math.min(advanceEvery, elapsedRef.current + (performance.now() - startedAtRef.current))
                startedAtRef.current = null
            }
            return
        }
        const remaining = Math.max(0, advanceEvery - elapsedRef.current)
        startedAtRef.current = performance.now()
        const timer = window.setTimeout(() => {
            elapsedRef.current = 0
            startedAtRef.current = null
            const index = enabledIds.indexOf(currentKey)
            const nextId = enabledIds[(index + 1) % enabledIds.length]
            if (nextId === undefined) return
            if (isUncontrolledAdvance) setUncontrolledKey(nextId)
            onSelectRef.current?.(nextId)
        }, remaining)
        return () => {
            window.clearTimeout(timer)
            if (startedAtRef.current !== null) {
                elapsedRef.current = Math.min(advanceEvery, elapsedRef.current + (performance.now() - startedAtRef.current))
                startedAtRef.current = null
            }
        }
    }, [canCycle, isAdvancePaused, currentKey, advanceEvery, enabledIdsKey, isUncontrolledAdvance])
    // A press travels the underline (the vendor animates it from the old tab); any other change of the selected key (a route, data arriving, a reset) puts it under the tab at once.
    const pressedUntil = useRef(0)
    const select = (key: string) => {
        pressedUntil.current = performance.now() + 600
        if (isUncontrolledAdvance) setUncontrolledKey(key)
        const href = items.find((item) => item.id === key)?.href
        // A link tab navigates on its own; selecting it ahead of the route change keeps the indicator on the press.
        if (href !== undefined && props.selectedKey === undefined) setLocationPath(new URL(href, window.location.href).pathname)
        props.onSelect?.(key)
    }
    useLayoutEffect(() => {
        const frame = frameRef.current
        const panelId = props.panelId
        if (!isClientReady || frame === null || panelId === undefined) return

        // HeroUI's collection may mount or update after this layout effect. Observe
        // only the owned relationship, preserving the actual vendor value for cleanup.
        const relationships = new Map<HTMLElement, { original: string | null; applied: string }>()
        const syncPanelIds = () => {
            frame.querySelectorAll<HTMLElement>("[data-grammar-tab-id]").forEach((identity) => {
                const itemId = identity.dataset.grammarTabId
                const tab = identity.closest<HTMLElement>("[role='tab']")
                if (itemId === undefined || tab === null) return
                const current = tab.getAttribute("aria-controls")
                const previous = relationships.get(tab)
                const expected = typeof panelId === "string" ? panelId : panelId(itemId)
                const original = previous !== undefined && current === previous.applied ? previous.original : current
                relationships.set(tab, { original, applied: expected })
                if (current !== expected) tab.setAttribute("aria-controls", expected)
            })
        }
        const observer = new MutationObserver(syncPanelIds)
        observer.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls", "data-grammar-tab-id"] })
        syncPanelIds()
        return () => {
            observer.disconnect()
            relationships.forEach(({ original, applied }, tab) => {
                if (tab.getAttribute("aria-controls") !== applied) return
                if (original === null) tab.removeAttribute("aria-controls")
                else tab.setAttribute("aria-controls", original)
            })
        }
    }, [isClientReady, items, props.panelId, selectedKey])

    // No tab selected (`selectedKey: null`): the vendor still holds its first enabled tab as selected, so the DOM is made to say what the page says: every
    // tab `aria-selected="false"` and without the vendor's `data-selected` (which every selected look of the stylesheet reads). The vendor writes those
    // attributes only when its own value changes, so a mutation watch keeps them off. Leaving `null` writes the truth back from the selected key once
    // (a layout effect runs after the vendor's own commit), since the vendor may think the tab is selected already and write nothing.
    const wasNone = useRef(false)
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (!isClientReady || frame === null) return
        const tabsOf = () => Array.from(frame.querySelectorAll<HTMLElement>("[role='tab']"))
        if (!none) {
            if (wasNone.current) {
                for (const tab of tabsOf()) {
                    const chosen = tab.querySelector<HTMLElement>("[data-grammar-tab-id]")?.dataset.grammarTabId === selectedKey
                    tab.setAttribute("aria-selected", chosen ? "true" : "false")
                    if (chosen) tab.setAttribute("data-selected", "true")
                    else tab.removeAttribute("data-selected")
                }
            }
            wasNone.current = false
            return
        }
        wasNone.current = true
        const unselect = () => {
            for (const tab of tabsOf()) {
                if (tab.getAttribute("aria-selected") !== "false") tab.setAttribute("aria-selected", "false")
                if (tab.hasAttribute("data-selected")) tab.removeAttribute("data-selected")
                // The vendor points its selected tab at a panel of its own, which a page body is not: with no panel named, nothing is controlled.
                if (props.panelId === undefined && tab.hasAttribute("aria-controls")) tab.removeAttribute("aria-controls")
            }
        }
        const observer = new MutationObserver(unselect)
        observer.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected", "data-selected"] })
        unselect()
        return () => observer.disconnect()
    }, [isClientReady, none, selectedKey, items, props.panelId])
    // The vendor selection is the first tab when nothing is selected, and a press on a tab that is already selected is no change for it: the press of
    // that one tab is read here (capture, before the vendor stops the event), pointer and keyboard, so the strip answers it like any other.
    const activateVendorNone = (event: SyntheticEvent<HTMLElement>) => {
        if (!none || vendorNoneKey === undefined) return
        if (event.type === "keydown") {
            const key = (event as KeyboardEvent<HTMLElement>).key
            if (key !== "Enter" && key !== " ") return
        }
        const tab = (event.target as HTMLElement).closest<HTMLElement>("[role='tab']")
        if (tab === null || tab.querySelector<HTMLElement>("[data-grammar-tab-id]")?.dataset.grammarTabId !== vendorNoneKey) return
        // A link tab's own anchor opens its route on a click and on Enter; the keyboard path of a plain tab is read here.
        if (event.type === "keydown" && tab.tagName === "A") return
        if (event.type === "keydown") event.preventDefault()
        select(vendorNoneKey)
    }

    // The vendor indicator fills its tab and animates width. A label edit resizes the selected tab, so the
    // indicator follows at once: the frame disables that width transition for the commit that changed a label.
    const labelSignature = items.map((item) => `${item.id}|${item.label}`).join(", ")
    const previousSignature = useRef(labelSignature)
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (previousSignature.current === labelSignature) return
        previousSignature.current = labelSignature
        if (frame === null) return
        frame.dataset.grammarTabsMeasuring = "true"
        const first = requestAnimationFrame(() => {
            requestAnimationFrame(() => { delete frame.dataset.grammarTabsMeasuring })
        })
        return () => { cancelAnimationFrame(first); delete frame.dataset.grammarTabsMeasuring }
    }, [labelSignature, isClientReady])

    const scrollPreviousLabel = props.scrollPreviousLabel ?? "Scroll tabs left"
    const scrollNextLabel = props.scrollNextLabel ?? "Scroll tabs right"

    const inset = props.inset ?? "none"
    const kind = props.kind ?? "views"
    const isFilter = kind === "filter"
    // Page (views) tabs fold only when the app names the fold menu (`overflowLabel`), else they scroll. Filter tabs never fold (0.48.0): a "+n" menu hid
    // the groups a reader filters by on a phone, so the strip scrolls sideways with the fading edges and the page controls, every group one swipe away.
    const folds = !isPill && !isFilter && props.overflowLabel !== undefined
    const hasEnd = !isPill && props.end !== undefined && props.end !== null && props.end !== false
    // A progress strip (0.64.65): `advance` or any underline tab carrying a `progress` share; the fill replaces the selected underline (the stylesheet hides the vendor indicator).
    const hasProgress = !isPillLook && (hasAdvance || items.some((item) => item.progress !== undefined))
    const frameData = { ...(hasEnd ? { "data-grammar-tabs-has-end": "true" } : {}), ...(tabsHost === undefined ? {} : { "data-grammar-tabs-host": tabsHost }), ...(isInSidePane ? { "data-grammar-tabs-pane": "side" } : {}), "data-component": "Tabs", "data-tier": "branch", "data-grammar-tabs": "true", "data-grammar-tabs-inset": inset, "data-grammar-tabs-variant": isPillLook ? "primary" : "secondary", ...(isPillLook ? { "data-grammar-tabs-names": String(items.length) } : {}), "data-grammar-tabs-kind": isPill ? "switch" : kind, ...(filterPill ? { "data-grammar-tabs-shape": "pill" } : {}), "data-grammar-tabs-line": line, "data-grammar-tabs-folds": folds ? "true" : "false", ...(hasProgress ? { "data-grammar-tabs-progress": "true" } : {}), ...(hasAdvance ? { "data-grammar-tabs-advance": "true", "data-grammar-tabs-advance-state": isAdvancePaused ? "paused" : "running" } : {}), ...(none ? { "data-grammar-tabs-none": "true" } : {}) } as const

    // `filter`: the tabs that do not fit fold into a "+n" menu. All tabs draw once to be measured (the widths are kept), then
    // the fit is recomputed from those widths whenever the frame resizes; the selected tab is always one of the shown.
    const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(new Set())
    const [fittedFor, setFittedFor] = useState("")
    const [, setMeasureTick] = useState(0)
    const widths = useRef<ReadonlyArray<number>>([])
    const gap = useRef(0)
    const fitSignature = folds ? items.map((item) => `${item.id}|${item.label}|${item.count ?? ""}`).join("\u0000") : ""
    const renderAll = folds && fittedFor !== fitSignature
    const selectedIndex = items.findIndex((item) => item.id === currentKey)
    // The fold trigger's width before it is first drawn; then its own measured width, the widest seen so a changing count never flips the fit back and forth.
    const moreWidth = useRef(64)
    const edges = useRef(0)
    const fit = () => {
        const frame = frameRef.current
        if (frame === null || widths.current.length !== items.length) return
        // The tabs on the line tell their true width: one read before the web font arrived is the fallback font's.
        const drawn = Array.from(frame.querySelectorAll<HTMLElement>("[role='tab']"))
        const drawnAt = items.flatMap((item, index) => hiddenIds.has(item.id) ? [] : [index])
        if (drawn.length === drawnAt.length) widths.current = widths.current.map((width, index) => drawnAt.includes(index) ? (drawn[drawnAt.indexOf(index)] === undefined ? width : tabWidth(drawn[drawnAt.indexOf(index)] as HTMLElement)) : width)
        const trigger = frame.querySelector(".starci-core-tabs-more")
        if (trigger !== null) moreWidth.current = Math.max(moreWidth.current, Math.ceil(trigger.getBoundingClientRect().width))
        const room = Math.floor(frame.getBoundingClientRect().width - edges.current - (endRef.current?.getBoundingClientRect().width ?? 0))
        const shown = visibleOptionIndexes(widths.current, selectedIndex, room, moreWidth.current, gap.current)
        const next = new Set(items.filter((_, index) => !shown.includes(index)).map((item) => item.id))
        setHiddenIds((previous) => previous.size === next.size && [...next].every((id) => previous.has(id)) ? previous : next)
    }
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (!folds || !isClientReady || frame === null || !renderAll) return undefined
        const tabs = Array.from(frame.querySelectorAll<HTMLElement>("[role='tab']"))
        // The vendor collection mounts its tabs after the first commit: measure only once every tab is there.
        if (tabs.length !== items.length) {
            const observer = new MutationObserver(() => setMeasureTick((tick) => tick + 1))
            observer.observe(frame, { childList: true, subtree: true })
            return () => observer.disconnect()
        }
        // The tabs' own gap (the list's computed column gap) is what separates two of them: measure it, never assume one.
        const list = tabs[0]?.parentElement
        gap.current = list == null ? 0 : Number.parseFloat(getComputedStyle(list).columnGap) || 0
        widths.current = tabs.map(tabWidth)
        // The frame's and the list's own padding and border take room the tabs cannot have.
        edges.current = Math.ceil([frame, list].reduce((sum, box) => sum + (box == null ? 0 : inlineEdges(box)), 0))
        setFittedFor(fitSignature)
        fit()
        return undefined
    })
    useLayoutEffect(() => { if (folds && !renderAll) fit() }, [selectedIndex, fittedFor, hiddenIds])
    useEffect(() => {
        const frame = frameRef.current
        if (!folds || frame === null || typeof ResizeObserver === "undefined") return
        const observer = new ResizeObserver(() => { if (!renderAll) fit() })
        observer.observe(frame)
        for (const tab of frame.querySelectorAll("[role='tab']")) observer.observe(tab)
        if (endRef.current !== null) observer.observe(endRef.current)
        return () => observer.disconnect()
    })
    const shownItems = !folds || renderAll ? items : items.filter((item) => !hiddenIds.has(item.id))
    const foldedItems = !folds || renderAll ? [] : items.filter((item) => hiddenIds.has(item.id))
    // A page tab (views) with nothing in it draws no chip; a filter tab keeps its grey 0.
    const shownCount = (item: TabItem): number | undefined => item.count === undefined || (item.count === 0 && !isFilter && !isLoading) ? undefined : item.count
    const labelOf = (item: TabItem) => shownCount(item) === undefined || isLoading ? item.label : `${item.label} ${item.count}`

    // A link strip with no `selectedKey` waits for the current path before it draws its tabs: the vendor selects the first tab of an uncontrolled strip and animates its indicator from there.
    const awaitsPath = isLinkTabs && props.selectedKey === undefined && locationPath === undefined
    // The vendor indicator (a shared element) starts a change at the old tab's rect and releases it a frame later; a frame that never comes (a hidden or throttled page, a shot taken at once) would leave
    // the underline under the previous tab, and the vendor mounts its tabs after our commit, so no effect of ours sees them first. Watch the strip and clear the overrides unless a press is travelling.
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (!isClientReady || frame === null || typeof MutationObserver === "undefined") return
        const settle = () => {
            if (performance.now() < pressedUntil.current) return
            frame.querySelectorAll<HTMLElement>(".tabs__indicator").forEach((indicator) => {
                if (indicator.style.translate === "" && indicator.style.width === "" && indicator.style.height === "") return
                indicator.style.removeProperty("translate")
                indicator.style.removeProperty("width")
                indicator.style.removeProperty("height")
                // Flush the style so the removal is not read as a change to transition to, then drop what it started.
                void indicator.offsetWidth
                indicator.getAnimations().forEach((animation) => animation.cancel())
            })
        }
        const observer = new MutationObserver(settle)
        observer.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] })
        settle()
        return () => observer.disconnect()
    }, [isClientReady, awaitsPath])

    // The selected tab the reader scrolled away from, by hand or with a page control: the strip stays where they put it until the selection or the window changes.
    const leftByReader = useRef<string | null>(null)
    // The selected tab is always in view in a scrolling strip (a phone strip is wider than its box): after the first draw and whenever the selection, the list or the box changes.
    useLayoutEffect(() => {
        const frame = frameRef.current
        if (!isClientReady || frame === null || folds) return
        const resizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => { reveal() })
        let watched: HTMLElement | null = null
        // The room of the scroller no tab can be read in: what a shown page control really covers at either physical edge, measured, so it holds in either direction.
        const clearBox = (scroller: HTMLElement) => {
            const box = scroller.getBoundingClientRect()
            let { left, right } = box
            for (const control of scroller.parentElement?.querySelectorAll<HTMLElement>(":scope > .starci-horizontal-scroll-prev, :scope > .starci-horizontal-scroll-next") ?? []) {
                const over = control.getBoundingClientRect()
                if (over.width === 0 || over.right <= box.left || over.left >= box.right) continue
                if (over.left + over.right < box.left + box.right) left = Math.max(left, over.right)
                else right = Math.min(right, over.left)
            }
            return { left, right, width: Math.max(0, right - left) }
        }
        // The next tab, cut at its end, fades into the strip's edge, so the reader sees that more wait. A tab cut at its beginning, or down to a sliver of a word, is hidden whole, and no bare count stands at an edge.
        const trim = () => {
            const scroller = frame.querySelector<HTMLElement>(".tabs__list-container__scroller, .starci-core-tabs-pill-scroller")
            if (scroller === null) return
            const box = clearBox(scroller)
            const least = 2 * lengthPx(scroller, "--scroll-shadow-size")
            const isRtl = getComputedStyle(scroller).direction === "rtl"
            for (const tab of frame.querySelectorAll<HTMLElement>("[role='tab']")) {
                const words = tab.querySelector<HTMLElement>("[data-grammar-tab-id]")?.getBoundingClientRect()
                const count = tab.querySelector<HTMLElement>("[data-grammar-tab-count]")?.getBoundingClientRect()
                const isShown = words !== undefined && words.width > 0 && box.width > 0 && tab.getAttribute("aria-selected") !== "true"
                // The count follows the label: a label that is whole stays and only its cut count goes; a label cut at either side takes the whole tab.
                const labelEnd = count === undefined ? words?.right ?? 0 : count.left
                const isReadable = isShown && (isRtl ? words.right <= box.right + 1 && words.right - box.left >= least : words.left >= box.left - 1 && box.right - words.left >= least)
                const isCut = isShown && !isReadable && (words.left < box.left - 1 || labelEnd > box.right + 1)
                tab.toggleAttribute("data-grammar-tab-cut", isCut)
                tab.toggleAttribute("data-grammar-tab-count-cut", isShown && !isCut && words.right > box.right + 1)
            }
        }
        const reveal = () => { bring(); trim() }
        const bring = () => {
            const scroller = frame.querySelector<HTMLElement>(".tabs__list-container__scroller")
            const tab = frame.querySelector<HTMLElement>("[role='tab'][aria-selected='true']")
            if (scroller === null || tab === null) return
            // The scroller narrows when a page control's gutter opens beside it (the frame keeps its width): watch the scroller too, so the tab is revealed clear of the control.
            if (watched !== scroller) { if (watched !== null) resizes?.unobserve(watched); resizes?.observe(scroller); watched = scroller }
            // A page control's gutter opens because the reader scrolled: that resize is no reason to take them back.
            if (leftByReader.current === tab.id) return
            leftByReader.current = null
            // The clear box is the scroller less its fading edges: the vendor ScrollShadow masks its last `--scroll-shadow-size` px on a side where more tabs
            // wait, so a tab brought only to the scroller's bare edge lay under that fade, its label dissolving beside the next control (Next audit round 6, 390px:
            // "Khi có sự cố" faded out under the arrow). The fade shrinks to 0 as the scroll reaches its end, so a tab clear of a full fade stays clear; a tab wider
            // than the clear box is centred.
            const fade = lengthPx(scroller, "--scroll-shadow-size")
            const box = clearBox(scroller)
            const inset = Math.max(0, Math.min(fade, (box.width - tab.getBoundingClientRect().width) / 2))
            const start = box.left + inset
            const end = box.right - inset
            const at = tab.getBoundingClientRect()
            const first = frame.querySelector<HTMLElement>("[role='tab']") === tab
            const delta = at.left < start ? at.left - start : at.right > end ? at.right - end : 0
            // The first tab is shown from the very start of the strip, in either reading direction: a scroll of 1 px opens a "previous" control with nothing before it.
            if (first) {
                const nudged = Math.abs(at.left - scroller.getBoundingClientRect().left) <= 1
                if (scroller.scrollLeft !== 0 && (nudged || Math.abs(delta) >= 1)) scroller.scrollTo({ left: 0, behavior: "instant" })
                return
            }
            if (Math.abs(delta) < 1) return
            // A strip scrolled on stops at the start of a tab, so what is left of the one before is never a bare count at the edge.
            const starts = [...frame.querySelectorAll<HTMLElement>("[role='tab']")].map((other) => other.getBoundingClientRect().left - start)
            const whole = delta > 0 ? starts.find((from) => from >= delta && from <= at.left - start) : undefined
            scroller.scrollBy({ left: whole ?? delta, behavior: "instant" })
        }
        reveal()
        // A second pass a frame later: the selected tab's weight and the fit settle after the commit that selected it.
        const later = requestAnimationFrame(reveal)
        // A web font that arrives after the first draw widens every label without resizing the strip's box: reveal again once the fonts are in.
        let live = true
        // A document without the CSS Font Loading API (jsdom in the specs, an old engine) has no `fonts`: it skips this pass, never throws.
        const fonts = (document as Partial<Pick<Document, "fonts">>).fonts
        if (fonts !== undefined) void fonts.ready.then(() => { if (live) reveal() })
        // The vendor mounts its tabs after our commit and moves `aria-selected` itself: reveal when the strip is resized and when its tabs or their selection change.
        const mutations = new MutationObserver(reveal)
        mutations.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected", "data-left-scroll", "data-right-scroll", "data-left-right-scroll"] })
        resizes?.observe(frame)
        // A viewport that changes and settles back to the strip's old width reports no resize to the observer, yet clamped the scroll: the window event does.
        const refit = () => { leftByReader.current = null; reveal() }
        window.addEventListener("resize", refit)
        // `scroll` does not bubble: caught on the way down.
        frame.addEventListener("scroll", trim, { capture: true, passive: true })
        const leave = (event: Event) => {
            if (event.type === "click" && event.target instanceof Element && event.target.closest("[role='tab']") !== null) return
            leftByReader.current = frame.querySelector("[role='tab'][aria-selected='true']")?.id ?? null
        }
        const moves = ["wheel", "touchmove", "click"] as const
        for (const move of moves) frame.addEventListener(move, leave, { capture: true, passive: true })
        return () => { live = false; for (const move of moves) frame.removeEventListener(move, leave, { capture: true }); window.removeEventListener("resize", refit); frame.removeEventListener("scroll", trim, { capture: true }); cancelAnimationFrame(later); mutations.disconnect(); resizes?.disconnect() }
    }, [isClientReady, awaitsPath, selectedKey, labelSignature, folds])

    if (!isClientReady || awaitsPath) return <div aria-hidden="true" className={tabsFrameClassName} {...frameData} data-grammar-tabs-client="pending" />

    const tabs = shownItems.map((item) => (
        <HeroTabs.Tab
            key={item.id}
            id={item.id}
            isDisabled={item.isDisabled ?? false}
            {...(item.href === undefined ? {} : { href: item.href })}
            aria-label={labelOf(item)}
        >
            <span className={tabContentClassName} data-grammar-tab-id={item.id}>
                {item.leading}
                <span className={tabLabelClassName} style={props.labelVisibility === "always" || item.leading == null ? { display: "inline" } : undefined}>{item.label}</span>
                {shownCount(item) === undefined ? null : (
                    <span className="starci-core-tab-count" data-grammar-tab-count="true" {...(item.isAttention === true ? { "data-grammar-attention": "true" } : {})}>
                        {isLoading ? <SkeletonPlaceholder>{item.count}</SkeletonPlaceholder> : <Stand nav={{ kind: "tab", isCurrent: item.id === currentKey }}><Badge kind="count" tone={item.isAttention === true ? "danger" : "neutral"}>{String(item.count)}</Badge></Stand>}
                    </span>
                )}
            </span>
            {hasProgress && item.progress !== undefined
                ? <TabProgress share={item.progress} />
                : hasAdvance
                    ? (item.id === currentKey && advanceEvery !== undefined
                        ? <TabProgress key={`advance-${item.id}-${String(advanceEvery)}`} share={0} advanceDurationMs={advanceEvery} isAdvancing />
                        : <TabProgress share={0} />)
                    : null}
            <HeroTabs.Indicator />
        </HeroTabs.Tab>
    ))

    return <div ref={frameRef} className={tabsFrameClassName} {...frameData} data-grammar-tabs-client="ready" data-grammar-tab-labels={props.labelVisibility ?? "responsive"} {...(renderAll ? { "data-grammar-tabs-measuring-fit": "true" } : {})} {...(none ? { onClickCapture: activateVendorNone, onKeyDownCapture: activateVendorNone } : {})} {...(hasAdvance ? { onMouseEnter: () => setIsHovered(true), onMouseLeave: () => setIsHovered(false), onFocus: () => setIsFocused(true), onBlur: (event: FocusEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false) } } : {})}>
        <HeroTabs
            variant={isPillLook ? "primary" : "secondary"}
            {...(selectedKey === undefined ? {} : { selectedKey })}
            onSelectionChange={(key) => select(String(key))}
            className={tabsClassName ?? ""}
        >
            <HeroTabs.List aria-label={props.label} render={({ children, ref, ...listProps }) => filterPill ? (
                <HorizontalScrollFrame appearance="region" carets={false} hideScrollBar size={32} scrollPreviousLabel={scrollPreviousLabel} scrollNextLabel={scrollNextLabel} className="starci-core-tabs-pill-scroller">
                    <div className="tabs__list-container" data-grammar-tabs-track="true"><div {...listProps} ref={ref} style={listProps.style}>{children}</div></div>
                </HorizontalScrollFrame>
            ) : isPillLook ? (
                <div className="tabs__list-container" data-grammar-tabs-track="true"><div {...listProps} ref={ref} style={listProps.style}>{children}</div></div>
            ) : folds ? (
                <div {...listProps} ref={ref} style={listProps.style}>{children}</div>
            ) : (
                <HorizontalScrollFrame appearance="tabs" hideScrollBar size={64} scrollPreviousLabel={scrollPreviousLabel} scrollNextLabel={scrollNextLabel}>
                    <div {...listProps} ref={ref} style={listProps.style}>{children}</div>
                </HorizontalScrollFrame>
            )}>
                {tabs}
            </HeroTabs.List>
        </HeroTabs>
        {foldedItems.length === 0 ? null : (
            <span className="starci-core-tabs-more" {...(foldedItems.some((item) => item.id === currentKey) ? { "data-grammar-tabs-more-selected": "true" } : {})}>
                <DropdownMenu
                    placement="bottom end"
                    entries={[{ kind: "section", id: "folded-tabs", items: foldedItems.map((item) => ({ id: item.id, label: labelOf(item), onAction: () => select(item.id) })) }]}
                    trigger={<PlainPressable aria-label={(props.moreLabel ?? ((count: number) => isFilter ? `${count} more filters` : `${count} more tabs`))(foldedItems.length)}><span className="starci-core-tabs-more-label">{props.overflowLabel ?? `+${foldedItems.length}`}<svg aria-hidden="true" viewBox="0 0 16 16" className="starci-core-tabs-more-caret"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></span></PlainPressable>}
                />
            </span>
        )}
        {hasEnd ? <div ref={endRef} className="starci-core-tabs-end" data-grammar-tabs-end="true">{props.end}</div> : null}
    </div>
}

/**
 * Render peer tabs through Core's selected, accessible and responsive treatment.
 * Use to swap views, filter a list or show one thing another way; not to answer a question the app keeps: `RadioGroup` or `Select`.
 */
export const Tabs = withRegionInert(TabsInner)
