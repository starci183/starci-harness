"use client"

import { Panel, useReactFlow, type FitViewOptions } from "@xyflow/react"
import { createElement as h, type ReactElement } from "react"
import { IconButton } from "../../../index.js"
import { heroicon, HeroArrowPath, HeroArrowsPointingOut } from "../../../leaf/Icon/heroicons.js"

/** Heroicons `magnifying-glass-minus` and `magnifying-glass-plus`: see more of it, see it larger. */
const HeroMagnifyingGlassMinus = heroicon(["m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607ZM13.5 10.5h-6"])
const HeroMagnifyingGlassPlus = heroicon(["m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607ZM10.5 7.5v6m3-3h-6"])

/** The words of the zoom buttons, in the app's language. */
export interface ZoomWords {
    readonly zoomIn: string
    readonly zoomOut: string
    readonly fit: string
}

/** xyflow's own words for its controls, the ones an app overrides through `ariaLabelConfig`. */
export const zoomWords = (config: Readonly<Record<string, string>> | undefined): ZoomWords => ({
    zoomIn: config?.["controls.zoomIn.ariaLabel"] ?? "Zoom In",
    zoomOut: config?.["controls.zoomOut.ariaLabel"] ?? "Zoom Out",
    fit: config?.["controls.fitView.ariaLabel"] ?? "Fit View",
})

export interface ZoomButtonsProps {
    readonly words: ZoomWords
    readonly onZoomIn: () => void
    readonly onZoomOut: () => void
    readonly onFit: () => void
    /** A fourth button that puts every moved node back (an editable graph), with its words. */
    readonly reset?: { readonly label: string; readonly onPress: () => void }
}

/** The zoom of every graph mode: ghost icon buttons in one row, zoom out, zoom in, fit, and reset while editable. */
export const ZoomButtons = ({ words, onZoomIn, onZoomOut, onFit, reset }: ZoomButtonsProps): ReactElement =>
    h(
        "div",
        { className: "starci-graph-zoom", role: "group", "aria-label": words.fit },
        h(IconButton, { key: "out", source: HeroMagnifyingGlassMinus, label: words.zoomOut, variant: "link", onPress: onZoomOut }),
        h(IconButton, { key: "in", source: HeroMagnifyingGlassPlus, label: words.zoomIn, variant: "link", onPress: onZoomIn }),
        h(IconButton, { key: "fit", source: HeroArrowsPointingOut, label: words.fit, variant: "link", onPress: onFit }),
        reset === undefined ? null : h(IconButton, { key: "reset", source: HeroArrowPath, label: reset.label, variant: "link", onPress: reset.onPress }),
    )

/** The zoom buttons of an xyflow canvas, at its bottom right; `onFit` replaces xyflow's own fit (a graph that keeps clear of the buttons). */
export const FlowZoom = ({ words, onFit, fitOptions, reset }: { readonly words: ZoomWords; readonly onFit?: () => void; readonly fitOptions?: FitViewOptions; readonly reset?: ZoomButtonsProps["reset"] }): ReactElement => {
    const flow = useReactFlow()
    return h(
        Panel,
        { position: "bottom-right", className: "starci-graph-zoom-panel" },
        h(ZoomButtons, {
            words,
            onZoomIn: () => void flow.zoomIn(),
            onZoomOut: () => void flow.zoomOut(),
            onFit: onFit ?? (() => void flow.fitView(fitOptions)),
            ...(reset === undefined ? {} : { reset }),
        }),
    )
}
