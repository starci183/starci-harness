"use client"

import type { ReactNode } from "react"
import { Badge, type BadgeTone } from "../../leaf/Badge/index.js"
import { Heading } from "../../leaf/Heading/index.js"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { Text } from "../../leaf/Text/index.js"
import { withRegionLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/** The category badge of a changelog entry (e.g. New, Improved, Fixed). */
export type ChangelogEntryCategory = {
    readonly label: string
    readonly tone?: BadgeTone
}

export type ChangelogEntryProps = NoChildren & {
    /** Optional anchor id for deep-linking to this release entry. */
    readonly id?: string
    /** Human-readable release date label (e.g. `"12 Thg 12, 2026"`). */
    readonly date: string
    /** Machine-readable ISO 8601 date string for `<time dateTime>`. */
    readonly dateTime: string
    /** The entry's title. */
    readonly title: string
    /** Heading level matching the surrounding outline (default `3`, under a week or month `h2`). */
    readonly headingLevel?: 2 | 3 | 4
    /** Optional short summary of the release under the heading. */
    readonly summary?: ReactNode
    /** Optional category badge drawn beside the date. */
    readonly category?: ChangelogEntryCategory
    /** Optional version identifier (e.g. `"v0.64.81"`), drawn in tabular monospace beside the date. */
    readonly version?: string
    /** Optional bullet list of individual changes in this entry. */
    readonly items?: ReadonlyArray<ReactNode>
    /** Skeleton parity: draws inert placeholder lines inside the entry while the feed loads. */
    readonly isLoading?: boolean
}

/**
 * COMPOSITE - `ChangelogEntry`: one dated release or product changelog entry with its category, heading, summary and change list.
 * Contract: HIERARCHY-3 (structured release article), STATE-8 (loading skeleton parity).
 */
const ChangelogEntryInner = ({
    id,
    date,
    dateTime,
    title,
    headingLevel = 3,
    summary,
    category,
    version,
    items,
    isLoading = false,
}: ChangelogEntryProps) => {
    if (isLoading) {
        return (
            <article
                id={id}
                aria-hidden="true"
                className="starci-core-changelog-entry"
                data-component="ChangelogEntry"
                data-tier="composite"
                data-contract="HIERARCHY-3 STATE-8"
                data-grammar-skeleton="true"
            >
                <Skeleton shape="text" lines={3} />
            </article>
        )
    }

    return (
        <article
            id={id}
            className="starci-core-changelog-entry"
            data-component="ChangelogEntry"
            data-tier="composite"
            data-contract="HIERARCHY-3 STATE-8"
        >
            <div className="starci-core-changelog-entry-meta">
                <time dateTime={dateTime} className="starci-core-changelog-entry-date">
                    {date}
                </time>
                {version === undefined ? null : (
                    <span className="starci-core-changelog-entry-version">{version}</span>
                )}
                {category === undefined ? null : (
                    <Badge {...(category.tone === undefined ? {} : { tone: category.tone })}>
                        {category.label}
                    </Badge>
                )}
            </div>
            <Heading level={headingLevel}>{title}</Heading>
            {summary === undefined ? null : (
                <div className="starci-core-changelog-entry-summary">
                    <Text tone="muted">{summary}</Text>
                </div>
            )}
            {items === undefined || items.length === 0 ? null : (
                <ul className="starci-core-changelog-entry-items">
                    {items.map((item, index) => (
                        <li key={index} className="starci-core-changelog-entry-item">
                            {item}
                        </li>
                    ))}
                </ul>
            )}
        </article>
    )
}

/**
 * COMPOSITE - `ChangelogEntry`: one dated release or product changelog entry with its category, heading, summary and change list.
 * Contract: HIERARCHY-3 (structured release article), STATE-8 (loading skeleton parity).
 */
export const ChangelogEntry = withRegionLoading(ChangelogEntryInner)
