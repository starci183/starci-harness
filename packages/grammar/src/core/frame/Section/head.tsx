import { createElement, type ReactElement, type ReactNode } from "react"
import { avatarInitials } from "../../leaf/Avatar/index.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"

/** The outline rank of a section title: a section sits under the page's `h1`, so the first rank it takes is `2`. */
export type SectionHeadingLevel = 2 | 3 | 4 | 5 | 6

/**
 * The head every `Section` draws (0.36.0): ONE row. At the start the label (14, weight 500) and an optional count (12, muted words); at the end at most ONE
 * thing: a navigation `Link variant="head"` (label then an arrow that slides on hover), an info `IconButton`, or a neutral small text `Button` (0.37.25). A `description` is the muted 12 line
 * right under the label.
 */
export type SectionHeadProps = {
    /** Short kicker or category line drawn directly above the section title (Q04=B). */
    readonly eyebrow?: string
    /** The section's name. It is the heading of the region, and the region's accessible name. */
    readonly title: string
    /**
     * One muted 12 line right under the title: what to do here, or what the section holds. A note on what was just read (its source, its period) is the `caption`, under the body.
     */
    readonly description?: string
    /**
     * How many items the section holds, drawn after the title as muted 12 words with no chip (a count is a trait, chip.choose.repeat), e.g. "Installations 3" (a 0 is drawn too, 0.37.8: only PAGE tabs hide 0)
     * "2". It is part of the heading's accessible name.
     */
    readonly count?: number
    /** The count is work waiting for the owner (to handle, to approve, an error): it is then a chip in the danger soft pair. */
    readonly isAttention?: boolean
    /**
     * One short fact on the title line, right after it, drawn as the same muted 12 words as `count` (0.36.2; it was "Label \u00b7 fact" text, which is banned);
     * part of the heading's accessible name and, like `count`, not drawn while the section loads. Use `count` for a number.
     */
    readonly fact?: string
    /** Where and when the section's facts come from (a source time, "Inventoried at 10:00"). Muted, at the end of the head row, before `action`. */
    readonly meta?: string
    /**
     * The head's one end-of-row thing: a navigation `Link variant="head"` ("Open the board" then the arrow), an info `IconButton`, or a text
     * `<Button variant="border">` ("Add provider", 0.37.25; no icon, never the commit). Any other Button and more than one element are errors (lint
     * `section-head-action`). It hugs its label at the end of the head row, on the label's line.
     */
    readonly action?: ReactNode
    /**
     * Two ends and whether the way from one to the other is open (which system calls which): two small marks after the title joined by a line, whole when open, dashed when not.
     * `label` says the same in words and is part of the heading's name.
     */
    readonly connection?: SectionConnection
    /** Outline rank of the title. Default `2`; pick the rank that follows the heading above it. */
    readonly headingLevel?: SectionHeadingLevel
    /** The in-page anchor a link targets. */
    readonly id?: string
}

/** One end of a `connection`: its logo, or the initials of its name. */
export type SectionConnectionEnd = { readonly name: string; readonly logo?: ReactElement }

export type SectionConnection = {
    readonly from: SectionConnectionEnd
    readonly to: SectionConnectionEnd
    readonly isOpen: boolean
    /** The state in words, for a reader who does not see the line ("Not connected"). */
    readonly label: string
}

const ConnectionEnd = ({ name, logo }: SectionConnectionEnd) => <span className="starci-core-section-connection-end" data-grammar-connection-logo={logo === undefined ? undefined : "true"}>{logo ?? avatarInitials(name)}</span>

type HeadDrawing = {
    readonly description: string | undefined
    readonly connection: SectionConnection | undefined
    readonly eyebrow: string | undefined
    readonly title: string
    readonly count: number | undefined
    readonly isAttention: boolean | undefined
    readonly fact: string | undefined
    readonly meta: string | undefined
    readonly action: ReactNode
    readonly isLoading: boolean
    readonly headingId: string
    readonly level: SectionHeadingLevel
}

const hidden = (isLoading: boolean) => (isLoading ? { "aria-hidden": true } as const : {})

/**
 * The head of a section: a plain `div`, never `<header>` (outside a sectioning element a `<header>` is the page banner,
 * and the banner belongs to the application bar). The row is inline, the title and its line are identity.
 */
export const SectionHead = ({ eyebrow, title, description, connection, count, isAttention, fact, meta, action, isLoading, headingId, level }: HeadDrawing) => {
    const countPart = count === undefined || isLoading ? null : (
        <span key="count" className="starci-core-section-count" data-grammar-section-count={count} {...(isAttention === true ? { "data-grammar-attention": "true" } : {})}>{count}</span>
    )
    const factPart = fact === undefined || isLoading ? null : (
        <span key="fact" className="starci-core-section-count" data-grammar-section-count={fact} data-grammar-section-fact="true">{fact}</span>
    )
    const connectionPart = connection === undefined || isLoading ? null : (
        <span key="connection" role="img" aria-label={connection.label} className="starci-core-section-connection" data-grammar-connection-open={connection.isOpen ? "true" : "false"}>
            <ConnectionEnd {...connection.from} />
            <span className="starci-core-section-connection-line" />
            <ConnectionEnd {...connection.to} />
        </span>
    )
    return (
        <div
            className="starci-core-section-header"
            data-grammar-section-header="true"
            data-grammar-section-has-eyebrow={eyebrow === undefined ? undefined : "true"}
        >
            <div className="starci-core-section-header-copy">
                {eyebrow === undefined ? null : (
                    <span className="starci-core-section-eyebrow" {...hidden(isLoading)}>
                        {isLoading ? <SkeletonPlaceholder>{eyebrow}</SkeletonPlaceholder> : eyebrow}
                    </span>
                )}
                {createElement(
                    `h${level}`,
                    { className: "starci-core-section-title", id: headingId },
                    <span key="text" className="starci-core-section-title-text">{title}</span>,
                    countPart,
                    factPart,
                    connectionPart,
                )}
                {description === undefined ? null : (
                    <p className="starci-core-section-description" {...hidden(isLoading)}>
                        {isLoading ? <SkeletonPlaceholder>{description}</SkeletonPlaceholder> : description}
                    </p>
                )}
            </div>
            {meta === undefined ? null : (
                <div className="starci-core-section-meta" {...hidden(isLoading)}>
                    {isLoading ? <SkeletonPlaceholder>{meta}</SkeletonPlaceholder> : meta}
                </div>
            )}
            {action === undefined ? null : (
                <div className="starci-core-section-action" {...hidden(isLoading)}>
                    {isLoading ? <SkeletonPlaceholder shape="block">{action}</SkeletonPlaceholder> : action}
                </div>
            )}
        </div>
    )
}

/** The caption under a section's body (0.36.0): one muted 12 line, a row step below the card or list. */
export const SectionCaption = ({ line, isLoading }: { readonly line: string | undefined; readonly isLoading: boolean }) => line === undefined ? null : (
    <p className="starci-core-section-caption" {...hidden(isLoading)}>
        {isLoading ? <SkeletonPlaceholder>{line}</SkeletonPlaceholder> : line}
    </p>
)
