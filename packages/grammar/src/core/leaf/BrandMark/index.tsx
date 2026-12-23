import { logoOf, type LogoName } from "../../logos/index.js"
import type { NoChildren } from "../../tier.js"

export { LOGO_NAMES, type LogoName } from "../../logos/index.js"

/** The identity providers a `Button startBrand` may name (the ones a deployment signs in with). */
export type BrandMarkName = "google" | "github"

export type BrandMarkProps = NoChildren & {
    /** Which logo, from the Grammar's one registry (`src/core/logos`). */
    readonly name: LogoName
}

/**
 * LEAF - `BrandMark`: a logo of the Grammar's one registry (identity providers, AI vendors, channels, technologies), drawn at the control icon size (16,
 * `--grammar-icon-control`) or at the size its host gives, Grammar's own SVG with no network fetch.
 * A brand mark is a LOGO, not a UI icon: the outline-only rule (ICONS-OUTLINE) governs icons, and a logo keeps the shape and the colours its owner drew. A mark
 * whose brand colour is black (GitHub, OpenAI, X) follows the foreground (`currentColor`), so it reads in light and dark. The mark is decorative: the words beside
 * it name it. `Button` draws it through `startBrand`, `RadioGroup` and `Select` through an option's `logo`; it is never placed by hand. The marks belong to
 * their owners and are drawn only to name them.
 * Contract: A11Y-2 (hidden from a screen reader).
 */
export const BrandMark = ({ name }: BrandMarkProps) => {
    const { viewBox, paths } = logoOf(name)
    return (
        <svg className="starci-core-brand-mark" data-component="BrandMark" data-grammar-brand-mark={name} data-tier="leaf" viewBox={viewBox} fill="currentColor" aria-hidden="true" focusable="false">
            {paths.map(({ d, color }) => <path key={d} d={d} {...(color === undefined ? {} : { style: { fill: color } })} />)}
        </svg>
    )
}
