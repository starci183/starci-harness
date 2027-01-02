"use client"

import { useId } from "react"
import { CORE_LOGOS } from "../../logos/coreLogos.js"
import type { Logo, LogoSource } from "../../logos/logo.js"
import type { NoChildren } from "../../tier.js"

export type { CoreLogoName, Logo, LogoName, LogoSource } from "../../logos/logo.js"

/** The identity providers a `Button startBrand` may name (the ones a deployment signs in with). */
export type BrandMarkName = "google" | "github"

export type BrandMarkProps = NoChildren & {
    /** Which logo of the Grammar's one registry (`src/core/logos`): a core one by its name, any other by its constant (`redisLogo`). */
    readonly name: LogoSource
}

/**
 * `BrandMark`: a logo of the Grammar's one registry (identity providers, AI vendors, channels, technologies), drawn at the control icon size (16,
 * `--grammar-icon-control`) or at the size its host gives, Grammar's own SVG with no network fetch.
 * A brand mark is a LOGO, not a UI icon: the outline-only rule governs icons, and a logo keeps the shape and the colours its owner drew. A mark
 * whose brand colour is black (GitHub, OpenAI, X) follows the foreground (`currentColor`), so it reads in light and dark. The mark is decorative: the words beside
 * it name it. `Button` draws it through `startBrand`, `RadioGroup` and `Select` through an option's `logo`; it is never placed by hand. The marks belong to
 * their owners and are drawn only to name them.
 * Use when a Grammar part takes a logo as data (`startBrand`, an option's `logo`, a mark); not to place a logo yourself: `Avatar kind="logo"` instead.
 */
export const BrandMark = ({ name }: BrandMarkProps) => {
    const logo = typeof name === "string" ? CORE_LOGOS[name] : name
    const { viewBox = "0 0 24 24", path, color, hex, isBlack = false, more = [], fade, glows }: Logo = logo
    const id = useId()
    const fill = fade !== undefined ? `url(#${id}fade)` : color ?? (hex === undefined || isBlack ? undefined : `#${hex}`)
    return (
        <svg className="starci-core-brand-mark" data-component="BrandMark" data-grammar-brand-mark={logo.name} data-tier="leaf" viewBox={viewBox} fill="currentColor" aria-hidden="true" focusable="false">
            <path d={path} {...(fill === undefined ? {} : { style: { fill } })} />
            {fade === undefined ? null : (
                <linearGradient id={`${id}fade`} x1="0" y1="0" x2="0" y2="1">{fade.map((stop) => <stop key={stop.at} offset={stop.at} stopColor={`#${stop.hex}`} />)}</linearGradient>
            )}
            {glows === undefined ? null : (
                <>
                    <clipPath id={`${id}cut`}><path d={path} /></clipPath>
                    <g clipPath={`url(#${id}cut)`}>
                        {glows.map((glow, index) => (
                            <g key={glow.path}>
                                <filter id={`${id}glow${index}`} x="-100%" y="-100%" width="300%" height="300%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={glow.blur} /></filter>
                                <path d={glow.path} style={{ fill: `#${glow.hex}` }} filter={`url(#${id}glow${index})`} />
                            </g>
                        ))}
                    </g>
                </>
            )}
            {more.map((part) => <path key={part.path} d={part.path} style={{ fill: part.color }} />)}
        </svg>
    )
}
