"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react"
import { withRegionInert } from "../../regionScope.js"
import { Icon } from "../../leaf/Icon/index.js"
import { glyphSource } from "../../leaf/Icon/glyphs.js"
import { usePaneHost } from "../../paneContext.js"
import type { NoChildren } from "../../tier.js"

/** One section of the page the outline lists. */
export type TableOfContentsItem = {
    /** The `id` of the section's element on the page. */
    readonly id: string
    readonly label: string
    /** A short lead before the label (a time in the story, `23:58`), in tabular figures; absent when the section has none. */
    readonly meta?: string
    /** Optional item count for the section (e.g. number of FAQ questions in a group), drawn in tabular figures at the end. */
    readonly count?: number
}

/** One named group of anchor links inside a grouped `TableOfContents`. */
export type TableOfContentsGroup = {
    readonly label: string
    readonly items: readonly TableOfContentsItem[]
}

type TableOfContentsEntries =
    | { readonly items: readonly TableOfContentsItem[]; readonly groups?: never }
    | { readonly groups: readonly TableOfContentsGroup[]; readonly items?: never }

export type TableOfContentsProps = NoChildren & TableOfContentsEntries & {
    /** The outline's heading ("In this part"); also its landmark name. */
    readonly title: string
    /**
     * The height (px) of what stays pinned over the page's top (a sticky bar): the outline sticks under it, a section counts as reached
     * when its top passes it, and a jump lands its heading just under it. Default 0.
     */
    readonly offset?: number
    /** The section in view, controlled; omit and the outline follows the scroll itself. */
    readonly activeId?: string
    readonly onActiveChange?: (id: string) => void
    /**
     * `rail` (default): the outline on a quiet rail beside the page. `bar` (0.58.0, a phone): one sticky selector at the top of the page
     * that names the section in view and opens the whole list; a pick jumps to it and closes the list.
     * A `rail` outline standing in the rail of a `Grid kind="main-rail"` (PrimaryRailLayout) is responsive (0.64.112): once that layout
     * collapses to one column it draws as the bar itself, leading the column and sticking under the site header for the whole length of
     * the layout, so an app passes `bar` only where the outline is a bar at every width.
     */
    readonly kind?: "rail" | "bar"
    /** One quiet line under the list (a count such as "Self-check: 1/6 right"). */
    readonly note?: string
    /** The place in the bar's line over the section in view, after the title, given the place and the count ("Chapter 2/9"). Default "2/9". */
    readonly position?: (index: number, total: number) => string
    /** Optional footer slot under the outline (such as an article share row). */
    readonly footer?: ReactNode
}

/** The default place in the bar's line over the section in view. */
const POSITION = (index: number, total: number): string => `${String(index)}/${String(total)}`

/** The section reached last: the last whose top has passed the line `offset` px under the top of the viewport, else the first. */
const reachedSection = (items: readonly TableOfContentsItem[], offset: number): string | undefined => {
    let reached = items[0]?.id
    for (const item of items) {
        const element = document.getElementById(item.id)
        if (element !== null && element.getBoundingClientRect().top <= offset + 8) reached = item.id
    }
    return reached
}

/**
 * COMPOSITE - `TableOfContents`: the sticky outline of a long page (a lesson's "why" part). Its sections are links on a
 * quiet rail (flat `items` or named `groups`); the one in view (scroll spy, whatever element scrolls) is marked on the rail in the foreground and `aria-current`. A press
 * jumps to the section (smoothly unless the reader asks for reduced motion), moves focus to it and updates the address hash. A section
 * may carry a short `meta` lead (a time) or a trailing `count` (questions in a group), and the outline may carry a `footer` slot (e.g. a share row). `kind="bar"` (0.58.0) is the same outline on a phone: one sticky selector naming the section in
 * view, which opens the list.
 */
const TableOfContentsInner = ({ title, items, groups, offset = 0, activeId, onActiveChange, kind = "rail", note, position = POSITION, footer }: TableOfContentsProps) => {
    const flatItems = useMemo(
        () => (groups !== undefined ? groups.flatMap((group) => group.items) : (items ?? [])),
        [groups, items],
    )
    const [ownActive, setOwnActive] = useState<string | undefined>(flatItems[0]?.id)
    const [isOpen, setOpen] = useState(false)
    const host = usePaneHost()
    const collapses = kind === "rail" && (host === "primary-rail" || host === "docs-aside")
    const listId = useId()
    const active = activeId ?? ownActive

    const last = useRef<string | undefined>(flatItems[0]?.id)
    const settle = useCallback((id: string | undefined) => {
        if (id === undefined || id === last.current) return
        last.current = id
        setOwnActive(id)
        onActiveChange?.(id)
    }, [onActiveChange])

    useEffect(() => {
        let frame = 0
        const update = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => settle(reachedSection(flatItems, offset)))
        }
        update()
        // Capture catches the scroll of any container, not only the window's.
        document.addEventListener("scroll", update, { capture: true, passive: true })
        window.addEventListener("resize", update, { passive: true })
        return () => {
            cancelAnimationFrame(frame)
            document.removeEventListener("scroll", update, { capture: true })
            window.removeEventListener("resize", update)
        }
    }, [flatItems, offset, settle])

    const jump = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
        const target = document.getElementById(id)
        if (target === null || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        setOpen(false)
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        target.style.scrollMarginTop = `${String(offset)}px`
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" })
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
        target.focus({ preventScroll: true })
        history.replaceState(null, "", `#${id}`)
        settle(id)
    }

    const renderItem = (item: TableOfContentsItem) => (
        <li key={item.id} className="starci-core-toc-item">
            <a
                className="starci-core-toc-link"
                href={`#${item.id}`}
                data-grammar-toc-active={active === item.id ? "true" : "false"}
                {...(active === item.id ? { "aria-current": "location" as const } : {})}
                onClick={(event) => jump(event, item.id)}
            >
                {item.meta === undefined || item.meta === "" ? null : <span className="starci-core-toc-meta">{item.meta}</span>}
                <span className="starci-core-toc-label">{item.label}</span>
                {item.count === undefined ? null : <span className="starci-core-toc-count">{item.count}</span>}
            </a>
        </li>
    )

    const list = groups !== undefined ? (
        <div className="starci-core-toc-groups" id={listId}>
            {groups.map((group) => (
                <div key={group.label} className="starci-core-toc-group">
                    <p className="starci-core-toc-group-label">{group.label}</p>
                    <ol className="starci-core-toc-list">
                        {group.items.map(renderItem)}
                    </ol>
                </div>
            ))}
        </div>
    ) : (
        <ol className="starci-core-toc-list" id={listId}>
            {flatItems.map(renderItem)}
        </ol>
    )
    const noteLine = note === undefined || note === "" ? null : <p className="starci-core-toc-note">{note}</p>
    const footerSlot = footer === undefined ? null : <div className="starci-core-toc-footer">{footer}</div>
    const shared = {
        className: "starci-core-toc",
        "data-component": "TableOfContents",
        "data-tier": "composite",
        "aria-label": title,
        style: { insetBlockStart: offset },
    } as const

    const index = Math.max(0, flatItems.findIndex((item) => item.id === active))
    const current = flatItems[index]
    // A lead that is only the section's own place ("1") is already said by the position ("1/14").
    const ownMeta = current?.meta === undefined || current.meta.trim().replace(/\.$/, "") === String(index + 1) ? "" : current.meta
    // The outline's own title leads: "2/9" alone reads as the second page of nine.
    const lead = [title, position(index + 1, flatItems.length), ownMeta].filter((part) => part !== "").join(" · ")
    const barButton = (
        <button type="button" className="starci-core-toc-bar" aria-expanded={isOpen} aria-controls={listId} onClick={() => setOpen((open) => !open)}>
            <span className="starci-core-toc-bar-words">
                <span className="starci-core-toc-bar-position">{lead}</span>
                <span className="starci-core-toc-bar-label">{current?.label ?? title}</span>
            </span>
            <span className="starci-core-toc-bar-caret" aria-hidden="true">
                <Icon source={glyphSource("chevron-down")} usage="text" />
            </span>
        </button>
    )

    if (kind === "bar") {
        return (
            <nav {...shared} data-grammar-toc-kind="bar" data-grammar-toc-open={isOpen ? "true" : "false"}>
                {barButton}
                <div className="starci-core-toc-bar-panel" hidden={!isOpen}>
                    {list}
                    {noteLine}
                    {footerSlot}
                </div>
            </nav>
        )
    }

    if (collapses) {
        // One outline, two forms: the rail beside the column, and the bar once the layout collapses (its container query, in this
        // component's own section). The list is drawn once; in the bar form it is the folded panel the bar opens.
        return (
            <nav {...shared} data-grammar-toc-kind="rail" data-grammar-toc-collapses="true" data-grammar-toc-open={isOpen ? "true" : "false"}>
                {barButton}
                <p className="starci-core-toc-title" aria-hidden="true">{title}</p>
                <div className="starci-core-toc-fold">
                    {list}
                    {noteLine}
                    {footerSlot}
                </div>
            </nav>
        )
    }

    return (
        <nav {...shared} data-grammar-toc-kind="rail">
            <p className="starci-core-toc-title" aria-hidden="true">{title}</p>
            {list}
            {noteLine}
            {footerSlot}
        </nav>
    )
}

/**
 * Use when several titled parts run past the screen, in the `rail` of `Grid kind="main-rail"` (it folds into a bar by itself, so add no second one); not when a press swaps the parts: `Tabs`.
 *
 * Inside a loading region the outline waits inert: its sections are not there yet.
 */
export const TableOfContents = withRegionInert(TableOfContentsInner)
