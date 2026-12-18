import { createElement, type ReactElement, type SVGProps } from "react"
import type { HeroGlyph } from "../../leaf/Icon/heroicons.js"

/*
 * Media-control glyphs for VideoPlayer: Heroicons 24 outline, drawn from @heroicons/react 2.2.0
 * (MIT, Copyright (c) Tailwind Labs, https://github.com/tailwindlabs/heroicons). Stroke 1.5 in
 * currentColor, round caps and joins, matching leaf/Icon/heroicons.tsx.
 */
const heroicon = (paths: readonly string[]): HeroGlyph => {
    const Glyph = (props: SVGProps<SVGSVGElement>): ReactElement =>
        createElement(
            "svg",
            {
                ...props,
                xmlns: "http://www.w3.org/2000/svg",
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                strokeWidth: 1.5,
                strokeLinecap: "round",
                strokeLinejoin: "round",
                focusable: "false",
            },
            ...paths.map((d, index) => createElement("path", { key: index, d })),
        )
    return Glyph
}

export const HeroPlay = heroicon([
    "M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z",
])

export const HeroPause = heroicon([
    "M15.75 5.25v13.5m-7.5-13.5v13.5",
])

export const HeroSpeakerWave = heroicon([
    "M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z",
])

export const HeroSpeakerXMark = heroicon([
    "M17.25 9.75 19.5 12m0 0 2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6 4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z",
])

export const HeroCaptions = heroicon([
    "M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 0 1 .865-.501 48.172 48.172 0 0 0 3.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z",
])
