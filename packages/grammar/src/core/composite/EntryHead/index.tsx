"use client"

import type { ReactNode } from "react"
import { Heading } from "../../leaf/Heading/index.js"
import { Text } from "../../leaf/Text/index.js"
import { useIsLoading } from "../../regionScope.js"
import type { NoChildren } from "../../tier.js"

export type EntryHeadProps = NoChildren & {
    /**
     * The mark of the app or the workspace, held 40 high: the app's own logo (an `img` or an `svg`), or an `Avatar shape="rounded"` of the workspace's
     * name, which draws its uploaded logo or else two letters (`tone="strong"` for a plate in the ink). Decorative: the title names the page.
     */
    readonly identity?: ReactNode
    /** What this page does, in a word or two ("Sign in"): the page's h1, 24. */
    readonly title: string
    /** The one muted line under the title: whose door this is, or the one thing to know before filling the form. */
    readonly description?: string
    /** The words are not read yet: bones of the title and the description, as tall as the words. */
    readonly isLoading?: boolean
}

/**
 * Use when a page stands before the app: the head of the form of a centred `EntryFrame` (sign-in, sign-up, an invitation); not for a page inside the app: `PageHeader`.
 *
 * The mark over the title over one muted line, all centred: 16 from the mark to the title, 4 from the title to the line. It keeps 32 from what follows, by itself:
 * as a child of the centred form, of a `Stack` or of a `Form`, whose own gap is counted in. In any other container with a gap of its own that gap would be added.
 */
export const EntryHead = ({ identity, title, description, isLoading: isLoadingProp = false }: EntryHeadProps) => {
    const isLoading = useIsLoading(isLoadingProp)
    return (
        <div
            className="starci-core-entry-head"
            data-component="EntryHead"
            data-tier="composite"
            {...(isLoading ? { "data-loading": "true", "aria-busy": true } : {})}
        >
            {identity === undefined || identity === null ? null : <div className="starci-core-entry-head-mark" aria-hidden="true">{identity}</div>}
            <Heading level={1} scale="title" isLoading={isLoading}>{title}</Heading>
            {description === undefined ? null : <Text tone="muted" isLoading={isLoading}>{description}</Text>}
        </div>
    )
}
