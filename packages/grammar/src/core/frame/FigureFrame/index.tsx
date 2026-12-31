import type { ReactNode } from "react"
import { SurfaceNesting } from "../../surfaceContext.js"

export type FigureFrameProps = {
    /** The figure's subject: a product window, diagram, table, code block, image or video. */
    readonly children: ReactNode
    /** The caption describing the figure, rendered inside `<figcaption>`. */
    readonly caption: ReactNode
    /** Optional reference prefix (e.g. `"Figure 1"`, `"Hình 2"`), drawn before the caption. */
    readonly label?: string
    /** Optional attribution or source note after the caption. */
    readonly source?: string
    /** Optional anchor id for cross-referencing from prose. */
    readonly id?: string
    /**
     * The subject is a sample of a screen (a preview of a brand, of a page being set up): it is shown in a box of its own and does nothing. Its buttons, tabs and fields take no press
     * and no focus and are hidden from a screen reader, which reads the caption instead: say in it what the sample shows.
     */
    readonly isSample?: boolean
}

/**
 * Use when a diagram, table, window or sample takes a caption and must not be cropped; not for a picture file: `Image`.
 *
 * FRAME - `FigureFrame`: a semantic `<figure>` frame pairing arbitrary content (a product window, diagram, table or media) with its `<figcaption>`.
 * Unlike `MediaFrame` (a leaf that crops bitmaps to an aspect viewport), `FigureFrame` wraps any Grammar frame or composition without clipping it.
 * Named `FigureFrame` to follow the frame tier convention (`ChatFrame`, `EntryFrame`, `VaultFrame`) and avoid colliding with the KPI `Figure` data type.
 */
export const FigureFrame = ({ children, caption, label, source, id, isSample = false }: FigureFrameProps) => (
    <figure
        id={id}
        className="starci-core-figure-frame"
        data-component="FigureFrame"
        data-tier="frame"
    >
        {isSample
            ? <div className="starci-core-figure-frame-content" data-grammar-figure-sample="true" inert aria-hidden="true"><SurfaceNesting host="chrome">{children}</SurfaceNesting></div>
            : <div className="starci-core-figure-frame-content">{children}</div>}
        <figcaption className="starci-core-figure-frame-caption">
            {label === undefined ? null : <span className="starci-core-figure-frame-label">{label}</span>}
            <span className="starci-core-figure-frame-caption-text">{caption}</span>
            {source === undefined ? null : <span className="starci-core-figure-frame-source">{source}</span>}
        </figcaption>
    </figure>
)
