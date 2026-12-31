import type { ReactNode } from "react"

export type MediaRowPosition = "start" | "end"

export type MediaRowProps = {
    /** The media element (`Video`, `Image`, `MediaFrame`) paired beside the copy. */
    readonly media: ReactNode
    /** The copy or controls standing beside the media. */
    readonly children: ReactNode
    /** Which side the media stands on when laid out side by side (`"start"` default, or `"end"`). Stacks media-first when narrow. */
    readonly mediaPosition?: MediaRowPosition
}

/**
 * Use when one picture stands beside its words in a card, pane or message; not for two parts of a page: `Grid kind="pair"`.
 *
 * FRAME - `MediaRow`: pairs a media item beside its supporting copy inside a card, pane or message frame.
 * Collapses to a vertical stack when its container narrows below its container-query threshold.
 */
export const MediaRow = ({ media, children, mediaPosition = "start" }: MediaRowProps) => (
    <div className="starci-core-media-row-container" data-component="MediaRow" data-tier="frame">
        <div className="starci-core-media-row" data-grammar-media-position={mediaPosition}>
            <div className="starci-core-media-row-media">{media}</div>
            <div className="starci-core-media-row-body">{children}</div>
        </div>
    </div>
)
