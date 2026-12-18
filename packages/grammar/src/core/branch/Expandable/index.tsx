"use client"

import { withRegionInert } from "../../regionScope.js"
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { NoChildren } from "../../tier.js"

export type ExpandableProps = NoChildren & {
    /** The prose content clamped while folded. The full text stays in the DOM. */
    readonly content: ReactNode
    /** How many lines show while folded (1–12). Default 3. */
    readonly lines?: number
    /** The trigger's words while folded (e.g. "Xem thêm"). Hidden automatically when the content fits within `lines`. */
    readonly moreLabel: string
    /** The trigger's words while open (e.g. "Thu gọn"). */
    readonly lessLabel: string
    /** Controlled expansion. Omit for uncontrolled use with `defaultExpanded`. */
    readonly isExpanded?: boolean
    readonly defaultExpanded?: boolean
    readonly onExpandedChange?: (isExpanded: boolean) => void
}

const clampLines = (lines: number) => Math.min(12, Math.max(1, Math.floor(Number.isFinite(lines) ? lines : 3)))

/*
 * The trigger is HeroUI's link as shipped (owner, 2026-11-21: "cái expandable làm link chứ ko phải làm nút", "link sao có cái border bọc như nút??"): its `link`
 * class (what HeroUI's `linkVariants().base()` returns) on a native button, so it reads as a text link (no border, no background, no padding box, underline on hover) and acts as a disclosure control
 * (`aria-expanded`, `aria-controls`). The packaged sheet only resets the button's own box (`.starci-core-expandable-trigger`).
 */
const TRIGGER_CLASS_NAME = "link starci-core-expandable-trigger"

const ExpandableInner = ({
    content,
    lines: rawLines = 3,
    moreLabel,
    lessLabel,
    isExpanded,
    defaultExpanded = false,
    onExpandedChange,
}: ExpandableProps) => {
    const [uncontrolled, setUncontrolled] = useState(defaultExpanded)
    const expanded = isExpanded ?? uncontrolled
    const contentId = useId()
    const clampRef = useRef<HTMLDivElement>(null)
    // Whether the folded content overflows its lines; a content that fits needs no trigger
    const [overflows, setOverflows] = useState(false)
    const lines = clampLines(rawLines)
    useLayoutEffect(() => {
        const element = clampRef.current
        if (element === null) return undefined
        const measure = () => {
            // measured folded: an open content is folded for the reading, then given back its state
            const open = element.dataset["grammarExpandableState"] === "open"
            if (open) element.dataset["grammarExpandableState"] = "closed"
            setOverflows(element.scrollHeight > element.clientHeight + 1)
            if (open) element.dataset["grammarExpandableState"] = "open"
        }
        measure()
        if (typeof ResizeObserver === "undefined") return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [lines, content])
    const toggle = () => {
        const next = !expanded
        if (isExpanded === undefined) setUncontrolled(next)
        onExpandedChange?.(next)
    }
    const trigger = (
        <button
            type="button"
            className={TRIGGER_CLASS_NAME}
            aria-expanded={expanded}
            aria-controls={contentId}
            data-contract="FOCUS-1"
            onClick={toggle}
        >
            {expanded ? lessLabel : moreLabel}
        </button>
    )
    return (
        <div
            className="starci-core-expandable"
            data-component="Expandable"
            data-tier="branch"
            data-contract="STATE-7"
            data-grammar-expandable-state={expanded ? "open" : "closed"}
        >
            <div
                ref={clampRef}
                id={contentId}
                className="starci-core-expandable-clamp"
                data-grammar-expandable-state={expanded ? "open" : "closed"}
                style={{ ["--starci-core-expandable-lines" as string]: String(lines) }}
            >
                {content}
            </div>
            {overflows || expanded ? trigger : null}
        </div>
    )
}

/**
 * Clamped prose folded behind a conditional text-link toggle: shows the first `lines` lines (default 3) and reveals the rest
 * on press ("Xem thêm" / "Thu gọn"), drawing no toggle when the text already fits. For hidden optional sections or technical
 * details, use `Disclosure kind="quiet"` instead. The trigger is HeroUI's link on a native button with `aria-expanded` and
 * `aria-controls`; nothing animates (no motion to reduce).
 * Contract: root STATE-7 (controlled expansion), trigger FOCUS-1.
 */
export const Expandable = withRegionInert(ExpandableInner)
