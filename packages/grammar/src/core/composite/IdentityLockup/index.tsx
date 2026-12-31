"use client"

import { withRegionGeometry } from "../../regionScope.js"
import { Avatar, type AvatarShape } from "../../leaf/Avatar/index.js"
import { Icon } from "../../leaf/Icon/index.js"
import { HeroChevronDown } from "../../leaf/Icon/heroicons.js"
import { useStanding } from "../../standingContext.js"
import { PlainPressable } from "../../PlainPressable.js"
import type { NoChildren } from "../../tier.js"

export type IdentityLockupProps = NoChildren & {
    /** `person`: the signed-in person, a round mark in the strong plate. Omitted, a workspace or a brand. */
    readonly kind?: "person"
    /** The name of the workspace, brand or person: the first line, and the mark's initials when there is no image. */
    readonly title: string
    /** The muted second line, e.g. the viewer's role. */
    readonly subtitle?: string
    /** Uploaded logo; without it or while it loads or fails, the mark uses the Grammar's own initials. */
    readonly logoSrc?: string
    /** `square` (default): a transparent box with no corner, the image contained so round, square and wide logos keep their own shape. `rounded` is an explicit opt-in. */
    readonly markShape?: Extract<AvatarShape, "square" | "rounded">
    /**
     * `accent`: the initials mark on the accent soft pair instead of a generated colour (a shop or workspace identity). `solid` (0.46.0): the brand mark, the solid accent
     * plate with the accent foreground letter. Default: the generated colour.
     */
    readonly markTone?: "default" | "accent" | "solid"
    /** Gives the existing PlainPressable the navbar's shared control height. */
    readonly size?: "control"
    readonly onPress?: () => void
    readonly isDisabled?: boolean
}

/**
 * An uploaded logo (transparent and contained by default) or the Grammar's own initials beside a title and a muted subtitle, with no button chrome. The whole lockup is a
 * PlainPressable: as the `trigger` of a `DropdownMenu` it draws the caret itself. In a `TopBar` a workspace fills the brand's place with the caret at its end, and a person among
 * the actions is the mark alone on a phone, still named by the words.
 */
const IdentityLockupInner = ({ kind, title, subtitle, logoSrc, markShape = "square", markTone = "default", size, onPress, isDisabled }: IdentityLockupProps) => {
    const { isMenuTrigger, bar } = useStanding()
    const mark = kind === "person" ? { shape: "circle", tone: "strong" } as const : { shape: markShape, tone: markTone } as const
    return (
        <PlainPressable
            {...(size === undefined ? {} : { size })}
            {...(onPress === undefined ? {} : { onPress })}
            {...(isDisabled === undefined ? {} : { isDisabled })}
        >
            <span className="starci-core-identity-lockup" data-tier="composite" data-component="IdentityLockup" data-grammar-lockup-bar={bar} data-grammar-lockup-kind={kind}>
                <Avatar name={title} isDecorative {...mark} size="md" {...(logoSrc === undefined ? {} : { src: logoSrc })} />
                <span className="starci-core-identity-lockup-copy">
                    <span className="starci-core-identity-lockup-title" data-grammar-lockup-line="title">{title}</span>
                    {subtitle === undefined ? null : <span className="starci-core-identity-lockup-subtitle" data-grammar-lockup-line="subtitle">{subtitle}</span>}
                </span>
                {isMenuTrigger === true ? <span className="starci-core-identity-lockup-caret"><Icon source={HeroChevronDown} usage="control" /></span> : null}
            </span>
        </PlainPressable>
    )
}

/**
 * Use when a workspace or brand is named by its mark, as a switcher; or when the signed-in person opens their menu (`kind="person"`); not when a person or provider is only shown: `Avatar`.
 *
 * An uploaded logo (transparent and contained by default) or the Grammar's own initials beside a title and a muted subtitle, with no button chrome. The whole lockup is a
 * PlainPressable: as the `trigger` of a `DropdownMenu` it draws the caret itself. In a `TopBar` a workspace fills the brand's place with the caret at its end, and a person among
 * the actions is the mark alone on a phone, still named by the words.
 */
export const IdentityLockup = withRegionGeometry(IdentityLockupInner)
