import { createElement, type ReactElement, type SVGProps } from "react"

/*
 * THE RUN-STATE GLYPHS (0.64.19, owner 2026-11-30 on NIVO /agents: "sao có lỗi x nhỏ vậy? ... heroicons có sẵn mà"): Heroicons 24 outline,
 * drawn from @heroicons/react 2.2.0 (MIT, Copyright (c) Tailwind Labs, https://github.com/tailwindlabs/heroicons), vendored path for path like
 * `tabler.tsx`, for the status mark of a run state only (`InlineStatus`). Stroke 1.5 in `currentColor`, round caps and joins.
 */
/** A glyph component: any SVG props in, so a part can pass its own class and aria attributes. */
export type HeroGlyph = (props: SVGProps<SVGSVGElement>) => ReactElement

const heroicon = (paths: readonly string[]): HeroGlyph => {
    const Glyph = (props: SVGProps<SVGSVGElement>): ReactElement =>
        createElement(
            "svg",
            { ...props, xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", focusable: "false" },
            ...paths.map((d, index) => createElement("path", { key: index, d })),
        )
    return Glyph
}

export const HeroXCircle = heroicon(["m9.75 9.75 4.5 4.5m0-4.5-4.5 4.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"])
export const HeroCheckCircle = heroicon(["M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"])
export const HeroArrowPath = heroicon(["M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"])
export const HeroClock = heroicon(["M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"])
export const HeroPauseCircle = heroicon(["M14.25 9v6m-4.5 0V9M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"])
export const HeroNoSymbol = heroicon(["M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636"])
export const HeroStopCircle = heroicon([
    "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    "M9 9.563C9 9.252 9.252 9 9.563 9h4.874c.311 0 .563.252.563.563v4.874c0 .311-.252.563-.563.563H9.564A.562.562 0 0 1 9 14.437V9.564Z",
])
export const HeroQuestionMarkCircle = heroicon(["M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z"])
export const HeroMinusCircle = heroicon(["M15 12H9m12 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"])

/*
 * The marks a line of words carries (owner 2026-12-02: no typed arrow, check or triangle as a glyph anywhere in Grammar): Heroicons 24 outline `check`
 * (the case a run took, a boolean's yes), `arrow-up`, `arrow-down` and `minus` (a figure's trend). Same source and stroke as the run-state glyphs above.
 */
export const HeroCheck = heroicon(["m4.5 12.75 6 6 9-13.5"])
export const HeroArrowUp = heroicon(["M4.5 10.5 12 3m0 0 7.5 7.5M12 3v18"])
export const HeroArrowDown = heroicon(["M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3"])
export const HeroMinus = heroicon(["M5 12h14"])
