"use client"

import { Typography, cn, skeletonVariants } from "@heroui/react"
import { usePaneHost } from "../../paneContext.js"
import { useBandInk } from "../../bandInkContext.js"

export type HeadingLevel = 1 | 2 | 3 | 4
export type HeadingScale = "standard" | "title" | "display"

export type HeadingProps = {
    readonly children: string
    /** Set by the position in the document, not by the wanted size; a fifth level would mean the page is nested too deep. */
    readonly level?: HeadingLevel
    /**
     * Display changes emphasis without changing the document outline. `title` is the middle step (24px, semibold, tight leading) for the
     * head of a first-run or lobby screen and a welcome card; `display` is the 36px hero.
     */
    readonly scale?: HeadingScale
    readonly isLoading?: boolean
    readonly isVisuallyHidden?: boolean
}
const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "select-none text-transparent",
})

/**
 * Semantic heading whose outline level never changes merely to obtain a visual size.
 * Use when words name what follows at their place in the outline; not when a frame draws the title itself (`Section`, `PageHeader`, a card's `label`).
 */
export const Heading = ({
    children,
    level = 2,
    scale = "standard",
    isLoading = false,
    isVisuallyHidden = false,
}: HeadingProps) => {
    const inPaneHeader = usePaneHost() === "pane-header"
    const band = useBandInk()
    return (
    <Typography.Heading
        data-tier="leaf"
        data-component="Heading"
        data-level={level}
        data-scale={scale}
        data-grammar-in-pane-header={inPaneHeader ? "" : undefined}
        data-grammar-on-band={band ?? undefined}
        data-loading={isLoading ? "true" : "false"}
        aria-hidden={isLoading || undefined}
        level={level}
        className={cn(
            isLoading ? SKELETON_CLASS_NAME : undefined,
            isVisuallyHidden ? "sr-only" : undefined,
        ) ?? ""}
    >
        {children}
    </Typography.Heading>
    )
}
