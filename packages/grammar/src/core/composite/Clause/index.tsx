"use client"

import type { ReactNode } from "react"
import { Skeleton } from "../../leaf/Skeleton/index.js"
import { withRegionLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

/**
 * What kind of numbered clause this is:
 * - `paragraph` (default): a numbered legal or document paragraph (`1.1 ...`) whose identifier runs into the prose.
 * - `entry`: a standalone numbered passage (`01`) in a reading column, pairing its margin number beside the body over a hairline.
 */
export type ClauseKind = "paragraph" | "entry"

export type ClauseProps = NoChildren & {
    /** The clause identifier in the document's numbering scheme (e.g. `"1.1"`, `"01"`, `"3.2"`), drawn in tabular numerals. */
    readonly number: string
    /** The prose of the clause (plain text or inline links/code). */
    readonly body: ReactNode
    /** Optional short heading when the clause names itself. */
    readonly heading?: string
    /** Optional anchor id for deep-linking from a `TableOfContents`. */
    readonly id?: string
    /** `paragraph` (default) for an inline-numbered legal clause; `entry` for a standalone numbered passage in a reading column. */
    readonly kind?: ClauseKind
    /** Skeleton parity: draws inert placeholder lines inside the clause container while the document loads. */
    readonly isLoading?: boolean
}

/**
 * COMPOSITE - `Clause`: a numbered clause or passage of an editorial or legal document, pairing its identifier with its body.
 * Contract: HIERARCHY-3 (structured document prose), STATE-8 (loading skeleton parity).
 */
const ClauseInner = ({ number, body, heading, id, kind = "paragraph", isLoading = false }: ClauseProps) => {
    if (isLoading) {
        return (
            <div
                id={id}
                aria-hidden="true"
                className="starci-core-clause"
                data-component="Clause"
                data-tier="composite"
                data-contract="HIERARCHY-3 STATE-8"
                data-grammar-clause-kind={kind}
                data-grammar-skeleton="true"
            >
                <Skeleton shape="text" lines={2} />
            </div>
        )
    }

    if (kind === "entry") {
        return (
            <div
                id={id}
                className="starci-core-clause"
                data-component="Clause"
                data-tier="composite"
                data-contract="HIERARCHY-3 STATE-8"
                data-grammar-clause-kind="entry"
            >
                <span className="starci-core-clause-number">{number}</span>
                <div className="starci-core-clause-body">
                    {heading === undefined ? null : <span className="starci-core-clause-heading">{heading}</span>}
                    <div className="starci-core-clause-prose">{body}</div>
                </div>
            </div>
        )
    }

    return (
        <p
            id={id}
            className="starci-core-clause"
            data-component="Clause"
            data-tier="composite"
            data-contract="HIERARCHY-3 STATE-8"
            data-grammar-clause-kind="paragraph"
        >
            <span className="starci-core-clause-number">{number}</span>
            <span className="starci-core-clause-body">
                {heading === undefined ? null : <strong className="starci-core-clause-heading">{heading} </strong>}
                {body}
            </span>
        </p>
    )
}

/**
 * COMPOSITE - `Clause`: a numbered clause or passage of an editorial or legal document, pairing its identifier with its body.
 * Contract: HIERARCHY-3 (structured document prose), STATE-8 (loading skeleton parity).
 */
export const Clause = withRegionLoading(ClauseInner)
