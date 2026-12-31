"use client"

import { withRegionLoading } from "../../regionScope.js"
import { useEffect, useId, useRef } from "react"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import type { NoChildren } from "../../tier.js"

export type TerminalProps = NoChildren & {
    /** The log, oldest first. Each entry is one line. */
    readonly lines: ReadonlyArray<string>
    /** A caption above the log; it also names the log region. */
    readonly title?: string
    /** Names the log when there is no `title`. */
    readonly label?: string
    /**
     * Unresolved log: the same frame and title; each line (three when none arrived yet) is laid out
     * unseen under a shimmer bar, so the log keeps its ready box (skeleton parity). Nothing is announced; the root is `aria-busy`.
     */
    readonly isLoading?: boolean
}

const LOADING_LINES: ReadonlyArray<string> = ["", "", ""]

/** Within this many pixels of the end the log counts as followed, so rounding never loses the tail. */
const FOLLOW_THRESHOLD = 8

/**
 * BRANCH - `Terminal`: a dark monospace log tail. `role="log"` with `aria-live="polite"`, so new lines are announced
 * without interrupting. It follows the end as lines arrive, unless the reader has scrolled up; scrolling back to
 * the end follows again.
 */
const TerminalInner = ({ lines, title, label, isLoading = false }: TerminalProps) => {
    const titleId = useId()
    const logRef = useRef<HTMLDivElement>(null)
    const following = useRef(true)

    useEffect(() => {
        const log = logRef.current
        if (log !== null && following.current) log.scrollTop = log.scrollHeight
    }, [lines])

    return (
        <div data-tier="branch" data-component="Terminal" className="starci-core-terminal" {...(isLoading ? { "data-loading": "true", "aria-busy": true } : {})}>
            {title === undefined ? null : <div id={titleId} className="starci-core-terminal-title">{title}</div>}
            <div
                ref={logRef}
                role="log"
                aria-live={isLoading ? "off" : "polite"}
                {...(title === undefined ? { "aria-label": label ?? "Log" } : { "aria-labelledby": titleId })}
                tabIndex={0}
                className="starci-core-terminal-log"
                onScroll={(event) => {
                    const log = event.currentTarget
                    following.current = log.scrollHeight - log.scrollTop - log.clientHeight <= FOLLOW_THRESHOLD
                }}
            >
                {isLoading
                    ? (lines.length === 0 ? LOADING_LINES : lines).map((line, index) => (
                        <div key={index} className="starci-core-terminal-line" aria-hidden="true"><SkeletonPlaceholder>{line}</SkeletonPlaceholder></div>
                    ))
                    : lines.map((line, index) => <div key={index} className="starci-core-terminal-line">{line === "" ? " " : line}</div>)}
            </div>
        </div>
    )
}

/**
 * BRANCH - `Terminal`: a dark monospace log tail. `role="log"` with `aria-live="polite"`, so new lines are announced
 * without interrupting. It follows the end as lines arrive, unless the reader has scrolled up; scrolling back to
 * the end follows again.
 * Use to tail a live log; not for code: `CodeBlock`.
 */
export const Terminal = withRegionLoading(TerminalInner)
