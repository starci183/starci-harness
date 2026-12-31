"use client"

import { HiddenSkeleton, withRegionInert } from "../../regionScope.js"
import { useGroundContext } from "../../groundContext.js"
import { Button as HeroButton, Link as HeroLink, Spinner as HeroSpinner, buttonVariants, cn, skeletonVariants } from "@heroui/react"
import { Badge } from "../Badge/index.js"
import { Icon, type IconSource } from "../Icon/index.js"
import { OverlayCountContext } from "../../overlayCountContext.js"
import { glyphSource, type GlyphName } from "../Icon/glyphs.js"
import { HeroXMark } from "../Icon/heroicons.js"
import { BUTTON_VENDOR_VARIANT, type ButtonVariant } from "../Button/index.js"
import type { NoChildren } from "../../tier.js"
import { useStanding } from "../../standingContext.js"

/**
 * The plate an icon-only action wears is one of the Button's four looks (`link` 2026-12-02 "icon as link"), from `variant`:
 * `border` (the default) the outline plate, for an icon action that stands as a control (a close, a glyph action beside a card title, a toolbar);
 * `link` is the GHOST icon button (0.64.51; the vendor ghost, repainted): it paints nothing in any state (clear at rest, no ring, no hover ground, dimmed on hover, accent when `isActive`), only in a tight spot (a row's "...", an explorer head's upload, attach in a composer). There is no `ghost` value: the owner's rule "a row's more is a ghost icon button, never a bordered circle" is `variant="link"`, which `RowMore` and a `ListRow` or `Section kind="list"` row `menu` already use;
 * `primary` the solid accent plate (one per view); `danger` the destructive one. With neither `source` nor `glyph` it draws the close glyph.
 */
type IconButtonGlyph =
    | {
        /** The close glyph is drawn by the grammar when no other is given. */
        readonly source?: IconSource
        readonly glyph?: never
    }
    | {
        /** A glyph of Grammar's own closed vocabulary (`more`, `send`, `panel-end`, `pencil`, `close`), for an app with no icon registry. */
        readonly glyph: GlyphName
        readonly source?: never
    }

export type IconButtonProps = NoChildren & {
    /**
     * Required accessible name. Where a list repeats the command, it names the thing too ("Delete order DH0123"). No tooltip is drawn: wrap the button in a
     * `Tooltip` with the same words.
     */
    readonly label: string
    /** The look: `border` (default), `link`, `primary` or `danger`, as on `Button`. */
    readonly variant?: ButtonVariant
    /**
     * `md` (default) is the one control size, wherever the button stands (0.64.49); `lg` (48) is the landing
     * hero step.
     */
    readonly size?: "md" | "lg"
    /** Lifts the button with the overlay elevation, for an action floating over content (it owns no position). */
    readonly isFloating?: boolean
    readonly isActive?: boolean
    readonly isDisabled?: boolean
    readonly isLoading?: boolean
    /** The initiating action keeps its name and box while duplicate presses are blocked. */
    readonly isPending?: boolean
    readonly onPress?: () => void
    /** A real destination: renders an anchor wearing the icon-button appearance (R7: it takes the look of the command it stands for). */
    readonly href?: string
    /** Disclosure: the id of the region this button shows and hides (`aria-controls`). */
    readonly "aria-controls"?: string
    /** Disclosure: whether that region is open now (`aria-expanded`). */
    readonly "aria-expanded"?: boolean
    /** Largest number shown before it collapses to `n+`. Default 99. */
    readonly badgeMax?: number
    /**
     * Grammar's own parts built on the icon button (0.64.51): `row-more` is a row's "..." (`RowMore`, shown on the row's hover or focus, its glyph 16).
     * An app never passes it: it takes `RowMore` or a `ListRow` / `Section kind="list"` row `menu`. `field-action` (0.64.64) is an action inside a
     * field's end slot (an Input's reveal eye, its copy): the link look, the hit area on the field's own edge, muted at rest and the foreground on
     * hover or press, no ground in any state, only the keyboard focus ring. An app never passes it either: it sets `revealLabel` or `isCopyable` on `Input`.
     */
    readonly part?: "row-more" | "field-action"
} & IconButtonGlyph & (
    | {
        /**
         * A decorative count at the glyph's top end. `0` and empty draw nothing;
         * a number above `badgeMax` shows as `badgeMax+`. `badgeLabel` supplies the accessible count.
         */
        readonly badge: number | string
        /** Appended to the accessible name when a badge shows, e.g. "3 unread". */
        readonly badgeLabel: string
    }
    | { readonly badge?: never; readonly badgeLabel?: never }
)

/** What the badge plate prints: nothing for 0 / empty, the capped number, or the given text. */
export const iconButtonBadgeText = (badge: number | string | undefined, max = 99): string | null => {
    if (badge === undefined || badge === "" || badge === 0) return null
    if (typeof badge === "number") return badge > max ? `${max}+` : String(badge)
    return badge
}

/**
 * The pill corner is SHIPPED by `.starci-core-icon-button` in `src/common/styles.css`, for the
 * resolved action and its resting shimmer alike; only the shimmer itself comes from the vendor.
 */
const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base()

/** Circular glyph-only action with a mandatory accessible name. */
const IconButtonInner = (props: IconButtonProps) => (props.isLoading === true ? <HiddenSkeleton><IconButtonFace {...props} /></HiddenSkeleton> : <IconButtonFace {...props} />)

const IconButtonFace = ({
    source: givenSource,
    glyph: givenGlyph,
    label,
    variant: look = "border",
    size = "md",
    isFloating = false,
    isActive = false,
    isDisabled = false,
    isLoading = false,
    isPending = false,
    onPress,
    href,
    "aria-controls": controls,
    "aria-expanded": expanded,
    badge,
    badgeLabel,
    badgeMax = 99,
    part,
}: IconButtonProps) => {
    const partClass = part === "row-more" ? "starci-core-row-more" : part === "field-action" ? "starci-core-field-action" : undefined
    const hostGround = useGroundContext()
    const hostGroundAttr = hostGround?.kind === "band" ? { "data-grammar-host-ground": "band" } : {}
    const { isOnFill, isFillRefused } = useStanding()
    const standingAttrs = {
        ...(isOnFill === true && isFillRefused !== true ? { "data-grammar-on-fill": "true" } : {}),
        ...(hostGround?.kind === "alert" ? { "data-grammar-in-alert": "true" } : {}),
        ...(hostGround?.kind === "toast" ? { "data-grammar-in-toast": "true" } : {}),
    }
    const variant = BUTTON_VENDOR_VARIANT[look]
    const source = givenSource ?? (givenGlyph === undefined ? HeroXMark : glyphSource(givenGlyph))
    const badgeText = isLoading ? null : iconButtonBadgeText(badge, badgeMax)
    const unavailable = isDisabled || isPending || isLoading
    const glyph = isLoading ? null : isPending ? <HeroSpinner size="sm" color="current" aria-hidden="true" /> : <Icon source={source} usage="control" />
    if (href !== undefined) {
        return (
            <HeroLink
                data-tier="leaf"
                data-component="IconButton"
                data-active={isActive ? "true" : "false"}
                data-variant={look}
                {...hostGroundAttr}
                {...standingAttrs}
                data-size={size}
                data-floating={isFloating ? "true" : "false"}
                data-loading={isLoading ? "true" : "false"}
                data-action-pending={isPending ? "true" : "false"}
                aria-busy={isPending || undefined}
                aria-hidden={isLoading || undefined}
                data-element={unavailable ? "span" : "a"}
                data-grammar-icon-button-badge={badgeText === null ? "none" : "present"}
                isDisabled={unavailable}
                aria-label={badgeText !== null && badgeLabel !== undefined ? `${label}, ${badgeLabel}` : label}
                className={buttonVariants({ variant, size, isIconOnly: true, className: cn("starci-core-icon-button", partClass, isLoading ? SKELETON_CLASS_NAME : undefined) })}
                {...(unavailable ? {} : { href })}
            >
                {glyph}
                {badgeText === null ? null : <OverlayCountContext.Provider value="overlay"><span aria-hidden className="starci-core-icon-button-badge"><Badge kind="count" tone="accent">{badgeText}</Badge></span></OverlayCountContext.Provider>}
            </HeroLink>
        )
    }
    return (
    <HeroButton
        data-tier="leaf"
        data-component="IconButton"
        data-active={isActive ? "true" : "false"}
        data-variant={look}
        {...hostGroundAttr}
                {...standingAttrs}
        data-size={size}
        data-floating={isFloating ? "true" : "false"}
        data-loading={isLoading ? "true" : "false"}
        data-action-pending={isPending ? "true" : "false"}
        aria-busy={isPending || undefined}
        aria-hidden={isLoading || undefined}
        type="button"
        variant={variant}
        size={size}
        className={cn("starci-core-icon-button", partClass, isLoading ? SKELETON_CLASS_NAME : undefined) ?? "starci-core-icon-button"}
        isIconOnly
        isDisabled={unavailable}
        aria-label={badgeText !== null && badgeLabel !== undefined ? `${label}, ${badgeLabel}` : label}
        data-grammar-icon-button-badge={badgeText === null ? "none" : "present"}
        {...(controls === undefined ? {} : { "aria-controls": controls })}
        {...(expanded === undefined ? {} : { "aria-expanded": expanded })}
        {...(unavailable || onPress === undefined ? {} : { onPress })}
    >
        {glyph}
        {badgeText === null ? null : <OverlayCountContext.Provider value="overlay"><span aria-hidden className="starci-core-icon-button-badge"><Badge kind="count" tone="accent">{badgeText}</Badge></span></OverlayCountContext.Provider>}
    </HeroButton>
    )
}

/**
 * Circular glyph-only action with a mandatory accessible name.
 * Use when a side command has a glyph everyone knows; not for the main action or a glyph that needs explaining: `Button`.
 */
export const IconButton = withRegionInert(IconButtonInner)
