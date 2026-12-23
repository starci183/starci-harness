import type { IconSource } from "../../../index.js"
import { createElement as h } from "react"
import type { TriggerKind } from "./glyphs.js"

// The glyph of each kind of trigger: plain values, which a server component can read too.

/**
 * The step graph's own glyphs, path for path, stroke 1.5 in `currentColor` with round ends: the return arrow of a jump (Tabler `corner-up-left`, MIT,
 * Copyright (c) 2020-2024 Paweł Kuna) and the plus of the insert button on a wire (Heroicons `plus`, MIT, Copyright (c) Tailwind Labs). They are kept
 * here so the step parts never type a character for an icon.
 */
export const glyph =
    (...paths: readonly string[]): IconSource =>
    (props) =>
        h(
            "svg",
            { ...props, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", focusable: "false" },
            ...paths.map((d, index) => h("path", { key: index, d })),
        )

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
