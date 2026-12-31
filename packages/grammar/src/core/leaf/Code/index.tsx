"use client"

import { useOutgoingBubble } from "../../outgoingBubbleContext.js"
import { SkeletonPlaceholder } from "../Skeleton/index.js"

export type CodeProps = {
    /** The literal: an identifier, a path, a command, a value. */
    readonly children: string
    /** Unresolved literal: the same plate, its text laid out unseen under a shimmer (skeleton parity). */
    readonly isLoading?: boolean
}

/**
 * LEAF - `Code`: inline code, a `<code>` in the monospace stack on a soft plate. A block of code is `CodeBlock`.
 * Use when a literal stands inside a sentence; not for a block: `CodeBlock`.
 */
export const Code = ({ children, isLoading = false }: CodeProps) => {
    const { onAccent } = useOutgoingBubble()
    const accentAttr = onAccent ? { "data-grammar-on-accent": "true" } : {}
    return isLoading ? (
        <code data-tier="leaf" data-component="Code" data-loading="true" aria-hidden="true" className="starci-core-code" {...accentAttr}><SkeletonPlaceholder>{children}</SkeletonPlaceholder></code>
    ) : (
        <code data-tier="leaf" data-component="Code" className="starci-core-code" {...accentAttr}>{children}</code>
    )
}
