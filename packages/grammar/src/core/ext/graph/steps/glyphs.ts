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

/**
 * The kinds of trigger a workflow starts by (owner 2026-12-02, final), for the app's drawer behind a door pill: `event` (something happened), `schedule`
 * (a time), `webhook` (another system called), `roomCommand` (a command typed in a room), `agentTag` (an agent was tagged), `manual` (a person ran it).
 */
export type TriggerKind = "event" | "schedule" | "webhook" | "roomCommand" | "agentTag" | "manual"

/**
 * The glyph of each trigger kind, Tabler outline (@tabler/icons 3, MIT, Copyright (c) 2020-2024 Paweł Kuna), path for path, the Grammar's one icon set:
 * `bolt`, `calendar-time`, `webhook`, `terminal-2`, `at`, `hand-finger`. A door pill draws the bolt unless the app gives its own glyph.
 */
export const TRIGGER_KIND_ICONS: Readonly<Record<TriggerKind, IconSource>> = {
    event: glyph("M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11"),
    schedule: glyph("M11.795 21h-6.795a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v4", "M14 18a4 4 0 1 0 8 0a4 4 0 1 0 -8 0", "M15 3v4", "M7 3v4", "M3 11h16", "M18 16.496v1.504l1 1"),
    webhook: glyph("M4.876 13.61a4 4 0 1 0 6.124 3.39h6", "M15.066 20.502a4 4 0 1 0 1.934 -7.502c-.706 0 -1.424 .179 -2 .5l-3 -5.5", "M16 8a4 4 0 1 0 -8 0c0 1.506 .77 2.818 2 3.5l-3 5.5"),
    roomCommand: glyph("M8 9l3 3l-3 3", "M13 15l3 0", "M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2l0 -12"),
    agentTag: glyph("M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0", "M16 12v1.5a2.5 2.5 0 0 0 5 0v-1.5a9 9 0 1 0 -5.5 8.28"),
    manual: glyph(
        "M8 13v-8.5a1.5 1.5 0 0 1 3 0v7.5",
        "M11 11.5v-2a1.5 1.5 0 1 1 3 0v2.5",
        "M14 10.5a1.5 1.5 0 0 1 3 0v1.5",
        "M17 11.5a1.5 1.5 0 0 1 3 0v4.5a6 6 0 0 1 -6 6h-2h.208a6 6 0 0 1 -5.012 -2.7a69.74 69.74 0 0 1 -.196 -.3c-.312 -.479 -1.407 -2.388 -3.286 -5.728a1.5 1.5 0 0 1 .536 -2.022a1.867 1.867 0 0 1 2.28 .28l1.47 1.47",
    ),
}
