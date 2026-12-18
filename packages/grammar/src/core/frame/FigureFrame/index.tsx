import type { ReactNode } from "react"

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
}

/**
 * FRAME - `FigureFrame`: a semantic `<figure>` frame pairing arbitrary content (a product window, diagram, table or media) with its `<figcaption>`.
 * Unlike `MediaFrame` (a leaf that crops bitmaps to an aspect viewport), `FigureFrame` wraps any Grammar frame or composition without clipping it.
 * Named `FigureFrame` to follow the frame tier convention (`ChatFrame`, `EntryFrame`, `VaultFrame`) and avoid colliding with the KPI `Figure` data type.
 * Contract: HIERARCHY-3 (captioned content), A11Y-2 (semantic `<figure>` + `<figcaption>`).
 */
export const FigureFrame = ({ children, caption, label, source, id }: FigureFrameProps) => (
    <figure
        id={id}
        className="starci-core-figure-frame"
        data-component="FigureFrame"
        data-tier="frame"
        data-contract="HIERARCHY-3 A11Y-2"
    >
        <div className="starci-core-figure-frame-content">{children}</div>
        <figcaption className="starci-core-figure-frame-caption">
            {label === undefined ? null : <span className="starci-core-figure-frame-label">{label}</span>}
            <span className="starci-core-figure-frame-caption-text">{caption}</span>
            {source === undefined ? null : <span className="starci-core-figure-frame-source">{source}</span>}
        </figcaption>
    </figure>
)
