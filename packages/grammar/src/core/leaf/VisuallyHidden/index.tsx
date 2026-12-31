export type VisuallyHiddenAs = "span" | "div"

export type VisuallyHiddenLive = "off" | "polite" | "assertive"

export type VisuallyHiddenProps = {
    /** The screen-reader-only text. Never visible on screen; exposed in the accessibility tree. */
    readonly children: string
    /** Semantic wrapper element (`span` inline by default, `div` for block contexts). */
    readonly as?: VisuallyHiddenAs
    /** Optional id so a control or landmark can reference this text via `aria-labelledby` or `aria-describedby`. */
    readonly id?: string
    /** Announce updates to assistive technology without showing visual text (`aria-live` + `aria-atomic="true"`). */
    readonly live?: VisuallyHiddenLive
}

/**
 * LEAF - `VisuallyHidden`: accessible screen-reader-only text, clipped to a 1px off-flow box in Common CSS
 * (`.starci-core-visually-hidden`) so assistive technology reads it while visual layout stays untouched.
 * Replaces direct use of `.starci-core-visually-hidden` in app code.
 * Use for words only a screen reader needs; not to hide a field's label: `isLabelHidden`.
 */
export const VisuallyHidden = ({ children, as = "span", id, live }: VisuallyHiddenProps) => {
    const liveProps = live === undefined ? {} : { "aria-live": live, ...(live === "off" ? {} : { "aria-atomic": "true" as const }) }
    const sharedProps = {
        ...(id === undefined ? {} : { id }),
        ...liveProps,
        className: "starci-core-visually-hidden",
        "data-component": "VisuallyHidden",
        "data-tier": "leaf",
    } as const
    return as === "div" ? <div {...sharedProps}>{children}</div> : <span {...sharedProps}>{children}</span>
}
