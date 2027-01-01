"use client"

import { Separator } from "@heroui/react"
import { useBetweenSignInWays } from "../../hostContexts.js"
import { useRefuseInCardActions } from "../../zoneContext.js"
import { Text } from "../Text/index.js"
import type { NoChildren } from "../../tier.js"

/**
 * How an unlabelled hairline is exposed. `separator` is a thematic break a screen reader announces
 * (`role="separator"`, horizontal); `presentation` is a purely visual seam between faces whose own
 * headings already structure the content, so it is hidden from the accessibility tree.
 */
export type DividerSemantics = "separator" | "presentation"

/** The direction of an unlabelled hairline. */
export type DividerOrientation = "horizontal" | "vertical"

type LabelledDivider = {
    /** Visible, localized word naming the alternative boundary. */
    readonly label: string
    readonly semantics?: undefined
}

type UnlabelledDivider = {
    readonly label?: undefined
    /** Default `separator`. */
    readonly semantics?: DividerSemantics
    /**
     * The hairline's direction (HeroUI `Separator orientation`). `horizontal` (default) divides stacked bands; `vertical` divides
     * touching columns of one joined surface (a messenger's list, thread and info panel) and fills the row's height.
     */
    readonly orientation?: DividerOrientation
}

export type DividerProps = NoChildren & (LabelledDivider | UnlabelledDivider)

/**
 * A labelled alternative boundary ("or") with intrinsic separator semantics, or - without a label - the
 * one-pixel hairline between touching bands (joined faces of one surface, stacked bands).
 * The unlabelled rule is a hairline on `--separator`, full width of its container.
 * Use when a line parts two bands or two ways ("or"); not between the rows or round the box of a component that draws its own lines.
 */
export const Divider = (props: DividerProps) => {
    useRefuseInCardActions("Divider")
    const isBetweenWays = useBetweenSignInWays()
    if (props.label === undefined) {
        const semantics = props.semantics ?? "separator"
        const orientation = props.orientation ?? "horizontal"
        return (
            <Separator
                orientation={orientation}
                data-grammar-divider-orientation={orientation}
                data-tier="leaf"
                data-component="Divider"
                data-grammar-divider="bare"
                data-grammar-divider-semantics={semantics}
                className="starci-core-divider-bare"
                {...(semantics === "presentation" ? { "aria-hidden": true } : {})}
            />
        )
    }
    return (
        <div
            data-tier="leaf"
            data-component="Divider"
            data-grammar-divider="labelled"
            className="starci-core-divider"
        >
            <Separator aria-label={props.label} className="starci-core-divider-rule" />
            <span aria-hidden="true"><Text as="span" role={isBetweenWays ? "body" : "caption"} tone="muted">{props.label}</Text></span>
            <Separator aria-hidden="true" className="starci-core-divider-rule" />
        </div>
    )
}
