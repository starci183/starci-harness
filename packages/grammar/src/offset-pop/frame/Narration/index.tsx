"use client"

import type { ReactNode } from "react"
import { withRegionLoading } from "../../../core/regionScope.js"
import { Skeleton } from "../../../core/leaf/Skeleton/index.js"

export type NarrationProps = {
    /** The long content: `Markdown`, `CodeBlock`, a list. */
    readonly children?: ReactNode
    readonly isLoading?: boolean
}

const NarrationInner = ({ children, isLoading = false }: NarrationProps) => (
    <div
        className="starci-offset-pop-narration"
        data-component="Narration"
        data-tier="frame"
        {...(isLoading ? { "data-grammar-skeleton": "true", "aria-hidden": true } : {})}
    >
        {isLoading ? <Skeleton shape="text" lines={4} /> : children}
    </div>
)

/**
 * FRAME - `Narration` (Offset Pop): what is too long or too structured for a bubble, standing on the ground at the full column width, unrotated and unboxed.
 * It follows the `SpeechBubble` that holds its first sentence (`splitSpeech`), under the speaker's `SpeakerTag`; the facts of a card message stand here
 * too. An assistant's steps are not narration: they are a `Journey`.
 */
export const Narration = withRegionLoading(NarrationInner)
