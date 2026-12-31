import { skeletonVariants } from "@heroui/react"
import type { ComponentType, SVGProps } from "react"
import type { NoChildren } from "../../tier.js"

/**
 * THE ICON ROLES (the icon table of `src/common/ramps.css`): a glyph is sized by the ROLE of the place it stands in, never by
 * pixels. `text`: 1em of the text beside it, in that text's colour, centred on its line (a caret, a status mark inside a line, a badge glyph, an
 * icon written into a `Text`). `control`: 16 beside words (a button's label, a menu or select entry, a field, a navigation entry), 20 alone in an icon button.
 * `row`: 20, the glyph of the 40 tile that leads a list row (`IconTile` size `row`). `head`: 24, the glyph of the 48 tile that leads a page or
 * an empty state (`IconTile` size `head`). Every glyph is Heroicons 24 outline; its stroke is 1.5, buttons included.
 */
export type IconUsage = "text" | "control" | "row" | "head"
/**
 * Minimal structural contract passed to an app-owned SVG glyph.
 *
 * This deliberately does not expose React's SVGProps in the public declaration. File-linked
 * consumers can carry a different compatible @types/react installation, whose private ref symbol
 * must not become part of Grammar's package boundary.
 */
export type IconSourceProps = {
    readonly className?: string
    readonly focusable?: "false"
    readonly role?: "img"
    readonly "aria-hidden"?: boolean
    readonly "aria-label"?: string
    readonly "data-tier"?: string
    readonly "data-component"?: string
    readonly "data-usage"?: string
}

/** Function or class SVG glyph selected by the consuming app's icon registry. */
export type IconSource =
    | ((props: IconSourceProps) => unknown)
    | (new (props: IconSourceProps) => unknown)

export type IconProps = NoChildren & {
    /** App-owned glyph identity. Grammar owns only its usage geometry and accessibility. */
    readonly source: IconSource
    readonly usage?: IconUsage
    /** Omit for a decorative glyph; provide when the icon itself carries meaning. */
    readonly ariaLabel?: string
    readonly isLoading?: boolean
}

/*
 * Usage sizing is SHIPPED by `.starci-core-icon[data-usage]` in `src/common/styles.css`, and the
 * resting glyph by `.starci-core-icon-skeleton`. A glyph sized only by a Tailwind utility collapses
 * to the SVG default box in any consumer whose build does not scan this package.
 */
const ICON_CLASS_NAME = "starci-core-icon"

const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "starci-core-icon starci-core-icon-skeleton",
})

/**
 * Product-neutral icon carrier; semantic glyph names and libraries remain app authority.
 *
 * The app resolves the glyph and Common owns its usage box. It is named once when it
 * carries meaning, `aria-hidden` when it does not.
 * Use when a glyph supports words or carries a meaning; not to lead a row or a head: `IconTile`; to be pressed: `IconButton`. It marks only what the code fixes (a command, a place, a state), never chosen item by item for stored data.
 */
export const Icon = ({ source: Source, usage = "control", ariaLabel, isLoading = false }: IconProps) => {
    if (isLoading) {
        // Skeleton parity: the resting glyph takes the same usage box as the glyph (`.starci-core-icon[data-usage]`).
        return <span data-tier="leaf" data-component="Icon" data-usage={usage} data-loading="true" aria-hidden className={SKELETON_CLASS_NAME} />
    }

    // The private cast is the only React-type identity boundary. Consumers see the structural
    // IconSource contract above, while JSX still receives the local React component type.
    const SourceComponent = Source as ComponentType<SVGProps<SVGSVGElement>>
    return (
        <SourceComponent
            data-tier="leaf"
            data-component="Icon"
            data-usage={usage}
            focusable="false"
            className={ICON_CLASS_NAME}
            {...(ariaLabel === undefined
                ? { "aria-hidden": true as const }
                : { "aria-label": ariaLabel, role: "img" as const })}
        />
    )
}
