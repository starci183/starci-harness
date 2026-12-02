"use client"

import { createElement as h, type ReactElement } from "react"
import { Icon, type IconSource } from "../../../index.js"

/**
 * The step graph's own glyphs, Heroicons 24 outline (MIT, Copyright (c) Tailwind Labs), path for path, stroke 1.5 in `currentColor` with round ends:
 * the return arrow of a jump and of the "N ways back" marker (`arrow-uturn-left`), and the plus of the insert button on a wire (`plus`). They are
 * kept here so the step parts never type a character for an icon.
 */
const glyph =
    (...paths: readonly string[]): IconSource =>
    (props) =>
        h(
            "svg",
            { ...props, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", focusable: "false" },
            ...paths.map((d, index) => h("path", { key: index, d })),
        )

/** The SVG path of Heroicons `arrow-uturn-left` (24 frame): a jump back to an earlier step, and the marker of the ways back into a step. */
export const RETURN_PATH = "M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3"
/** The SVG path of Heroicons `plus` (24 frame): the insert button on a wire. */
export const PLUS_PATH = "M12 4.5v15m7.5-7.5h-15"

/** The return glyph (`arrow-uturn-left`) as an `Icon` source. */
export const HeroArrowUturnLeft: IconSource = glyph(RETURN_PATH)

/**
 * The small marker of the ways back into a step (owner 2026-12-02, decision 4): the return glyph and the app's words ("2 lối quay về"), a caption chip
 * on the surface straddling the top edge at its end, so a reader who presses a jump pill sees where it lands. `StepCard`, `StepShape` and `LoopNode`
 * draw it from their `returns` prop; nothing when the words are empty.
 */
export const returnsMark = (returns: string | undefined): ReactElement | null =>
    returns === undefined || returns === ""
        ? null
        : h(
              "span",
              { className: "starci-step-returns starci-type-caption", title: returns },
              h("span", { className: "starci-step-returns-glyph", "aria-hidden": true }, h(Icon, { source: HeroArrowUturnLeft, usage: "text" })),
              returns,
          )
