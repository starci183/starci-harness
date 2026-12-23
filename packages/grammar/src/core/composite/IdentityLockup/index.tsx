"use client"

import { withRegionGeometry } from "../../regionScope.js"
import { Avatar, type AvatarShape } from "../../leaf/Avatar/index.js"
import { PlainPressable } from "../../PlainPressable.js"
import type { NoChildren } from "../../tier.js"

export type IdentityLockupProps = NoChildren & {
    /** The workspace or brand name: the first line, and the mark's initials when there is no image. */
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
 * An uploaded logo (transparent and contained by default) or the Grammar's own initials beside a title and a muted subtitle, drawn with no caret and no button chrome. The whole lockup is a
 * PlainPressable, so it can trigger a menu or popover (the workspace switcher of a top bar). The name is the visible text.
 * Contract: A11Y-2 (the mark is decorative; the lines name the control).
 */
const IdentityLockupInner = ({ title, subtitle, logoSrc, markShape = "square", markTone = "default", size, onPress, isDisabled }: IdentityLockupProps) => (
    <PlainPressable
        {...(size === undefined ? {} : { size })}
        {...(onPress === undefined ? {} : { onPress })}
        {...(isDisabled === undefined ? {} : { isDisabled })}
    >
        <span className="starci-core-identity-lockup" data-tier="composite" data-component="IdentityLockup" data-contract="A11Y-2">
            <Avatar name={title} isDecorative shape={markShape} tone={markTone} size="md" {...(logoSrc === undefined ? {} : { src: logoSrc })} />
            <span className="starci-core-identity-lockup-copy">
                <span className="starci-core-identity-lockup-title" data-grammar-lockup-line="title">{title}</span>
                {subtitle === undefined ? null : <span className="starci-core-identity-lockup-subtitle" data-grammar-lockup-line="subtitle">{subtitle}</span>}
            </span>
        </span>
    </PlainPressable>
)

/**
 * An uploaded logo (transparent and contained by default) or the Grammar's own initials beside a title and a muted subtitle, drawn with no caret and no button chrome. The whole lockup is a
 * PlainPressable, so it can trigger a menu or popover (the workspace switcher of a top bar). The name is the visible text.
 * Contract: A11Y-2 (the mark is decorative; the lines name the control).
 */
export const IdentityLockup = withRegionGeometry(IdentityLockupInner)
