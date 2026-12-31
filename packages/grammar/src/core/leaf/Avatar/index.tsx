"use client"

import { withRegionLoading } from "../../regionScope.js"
import { Avatar as HeroAvatar } from "@heroui/react"
import { createElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react"
import { avatarDataUri } from "./initialsImage.js"
import { AVATAR_PALETTE, avatarHue, avatarInitials } from "./identity.js"
import { PlainPressable } from "../../PlainPressable.js"
import { navigationClassName } from "../../navigationClassNames.js"
import { Skeleton } from "../Skeleton/index.js"
import { StatusDotMark, type StatusDotTone } from "../StatusDot/index.js"
import type { IconSource } from "../Icon/index.js"
import type { NoChildren } from "../../tier.js"
import { isToneSlot, toneSlotStyle, type ToneSlot } from "../../toneSlot.js"
import { HeroChatBubbleLeftEllipsis } from "../Icon/heroicons.js"
import { CHANNEL_LOGOS } from "../../logos/channelLogos.js"
import { useAvatarGroupContext } from "../../avatarGroupContext.js"
import { useStanding } from "../../standingContext.js"

/**
 * The round-mark sizes:
 * `md` 40px, the common size (a header, a detail view, a list lead, the control height of a bar), and `sm` 24px, the icon size (inline beside text, in a table cell or
 * a chip, the agents on an account row, a fact of a page head). `xs` 16px is a MARK only, a `kind="logo"` or a glyph `mark`: it says which maker, beside the
 * words that lead, and it is what a logo given no size draws when it leads a row of a list or a list box. A person or an agent is never under 24 (`xs` draws `sm`). `lg` 56px (0.64.28) is the identity being EDITED alone: the picture beside a "name and picture"
 * setting, never a list, a group or a head. No 32 exists.
 */
export type AvatarSize = "xs" | "sm" | "md" | "lg"
/** The sizes an `AvatarGroup` takes: a group is never the edited identity, so it has no `lg`, and its members are people, so no `xs`. */
export type AvatarGroupSize = Exclude<AvatarSize, "lg" | "xs">
/**
 * `person` and `agent` are people; `logo` is a brand or channel logo image (Google, Facebook, Zalo…, the app's `src`): the FULL image in the avatar's size
 * box (`object-fit: contain`), no circle clip, plate, border or ring; with no image it falls back to the initials on the round plate. A logo row is an `AvatarGroup` of them, and a
 * lone logo is an `Avatar` of the same `size` (sized by the `size` prop only, never by hand).
 */
export type AvatarKind = "person" | "agent" | "logo"
export type AvatarShape = "circle" | "square" | "rounded"

/**
 * The channel a customer writes from, drawn as a small round badge on the avatar's corner (`Avatar channel`): the brand logos of `CHANNEL_LOGOS` (simple-icons:
 * Messenger, Instagram, Facebook, Zalo, WhatsApp, Telegram, TikTok, Gmail, LINE, Viber, WeChat, X, YouTube, Discord, Google Chat) and Grammar's own `email` envelope for a
 * mailbox no brand names.
 */
export type AvatarChannel = keyof typeof CHANNEL_LOGOS | "email"

/** Live status drawn as a dot badge at the avatar's top end corner; `label` describes the status in words. */
export type AvatarStatus = {
    readonly tone: StatusDotTone
    readonly label: string
}

/** The vendor size each step stands on; the sheet draws `sm` at 24px (`--grammar-avatar-sm-size`), `md` at 40px (`--grammar-avatar-md-size`) and `lg` at 56px (`--grammar-avatar-lg-size`). */
export const vendorAvatarSize = (size: AvatarSize): "sm" | "md" | "lg" => size === "xs" ? "sm" : size

export type AvatarProps = NoChildren & {
    /** Free-text person or entity name; agents follow the same initials rule. */
    readonly name: string
    /** A logo is the real one or none, never drawn, traced or generated; with none known, show the name in words (initials read as a person). */
    readonly src?: string
    /** Stable identity id that picks the plate colour; otherwise `name` does. The same seed or name always gets the same colour. */
    readonly seed?: string
    /**
     * `kind="logo"` only: the logo stands on a white rounded tile at the avatar's size, at seven tenths of it, in its own proportions. For a list on a ground where some makers
     * only have a file with a white ground of its own: then every logo of the list takes it.
     */
    readonly hasPlate?: boolean
    /** `agent` only names the avatar for assistive technology ("Name (AI)"); the avatar draws no badge. The visible "AI" is the Chip `AgentName` puts after the name. */
    readonly kind?: AvatarKind
    /** A MARK instead of initials: an icon on a brand-colour circle, for a provider or a channel. `name` still names it. */
    readonly mark?: AvatarMark
    /** Replaces the initials while an uploaded `src` loads or fails. */
    readonly fallback?: ReactNode
    /** `md` 40px (default), `sm` 24px, `lg` 56px (the identity being edited) or `xs` 16px (a logo or a glyph mark; the default of a logo leading a row); see `AvatarSize`. */
    readonly size?: AvatarSize
    /** Circle by default; square keeps an uploaded brand mark un-clipped and contained. */
    readonly shape?: AvatarShape
    readonly isDecorative?: boolean
    readonly isCurrent?: boolean
    /**
     * `accent`: the initials on the accent soft pair (a shop or workspace mark that belongs to the brand) instead of a generated colour
     * from the name. `solid` (0.46.0): the initials on the solid accent plate (`--accent` with `--accent-foreground`), the brand mark. `strong` (0.46.0): the initials on the
     * neutral strong plate (`--foreground` with `--background`), the signed-in person among the others. Default `default`: the generated colour that tells people apart.
     * `danger`: the default plate (or the mark) with a ring in the danger token, for a broken account; it is drawn in the avatar's own box, never as a wider hit area.
     * A `ToneSlot` (`{ soft, ink }`, 0.55.1): the initials on the app's own soft pair, for an identity palette the app owns (which colour a team or an agent wears).
     */
    readonly tone?: AvatarTone | ToneSlot
    /**
     * The channel this person writes from (0.60.0): a small round badge with the channel's logo on the avatar's bottom end corner, on a white plate
     * ringed in the surface so it reads on a photo and on initials alike. It is outside the avatar's round clip, never inside it. The badge is named by `channelLabel`
     * (the brand's own name when omitted) so the avatar and its channel are one image for assistive technology.
     */
    readonly channel?: AvatarChannel
    /** The channel's name in the app's language ("Email", "Tin nhắn Zalo"); the brand's name when omitted. Only with `channel`. */
    readonly channelLabel?: string
    /** Live status dot badge at the avatar's top end corner (mirrored in RTL) on a surface ring; `label` describes the avatar/control. */
    readonly status?: AvatarStatus
    /** When present, the avatar acts as an interactive pressable control (`PlainPressable` circle, pressed on the one control size; `name` labels the button). */
    readonly onPress?: () => void
    /** Disables the pressable control when `onPress` is provided. */
    readonly isDisabled?: boolean
    /** Unresolved identity: an unnamed Skeleton; the owner carries aria-busy. */
    readonly isLoading?: boolean
}

export { avatarInitials, avatarHue, avatarGroupTiles, avatarGroupSlots, avatarClusterCells, AVATAR_PALETTE, type AvatarTile, type AvatarClusterCell, type AvatarClusterSlot } from "./identity.js"
export { CHANNEL_LOGOS } from "../../logos/channelLogos.js"

/**
 * The generated avatar image (DiceBear Initials, drawn locally): two letters on a solid Grammar tone, the colour from `seed` (else the name). The same image
 * is exposed as a variable so a narrow group tile can letterbox it and keep its solid background.
 */
export const AvatarInitialsImage = ({ name, seed, text }: { readonly name: string; readonly seed?: string; readonly text?: string }) => {
    const imageSrc = useMemo(() => avatarDataUri(name, seed, text), [name, seed, text])
    const plate = AVATAR_PALETTE[avatarHue(seed ?? name)]?.token === "--foreground" ? "foreground" : undefined
    return <img alt="" aria-hidden="true" className="starci-core-avatar-initials" data-grammar-avatar-plate={plate} src={imageSrc} style={{ "--starci-avatar-initials-src": `url("${imageSrc}")` } as CSSProperties} />
}

/** What an avatar with no image draws: the generated image, or, on an explicit plate `tone` (a named plate or the app's `slot`), the letters in CSS. */
export const AvatarInitials = ({ name, seed, tone = "default" }: { readonly name: string; readonly seed?: string; readonly tone?: AvatarPlate }) => {
    const plate = plateOf(tone)
    return (
        <HeroAvatar.Fallback aria-hidden="true" data-grammar-avatar-fallback="true" {...(plate === "default" ? { "data-grammar-avatar-hue": avatarHue(seed ?? name) } : {})}>
            {plate === "default" ? <AvatarInitialsImage name={name} {...(seed === undefined ? {} : { seed })} /> : <span className="starci-core-avatar-letters">{avatarInitials(name)}</span>}
        </HeroAvatar.Fallback>
    )
}

/**
 * What a MARK draws: its icon, centred on a circle of one colour. The colour is a Grammar token by default (`--accent` with `--accent-foreground`; `tone` picks
 * `accent`, `strong`) or a brand colour the app passes in as `color` (content, like `ColorSwatch`'s), with `ink` for the icon on it.
 */
export const AvatarMarkPlate = ({ mark }: { readonly mark: AvatarMark }) => (
    <HeroAvatar.Fallback
        aria-hidden="true"
        data-grammar-avatar-fallback="true"
        data-grammar-avatar-mark={mark.color === undefined ? mark.tone ?? "solid" : "brand"}
        style={{
            ...(mark.color === undefined ? {} : { "--_avatar-mark-plate": mark.color }),
            ...(mark.ink === undefined ? {} : { "--_avatar-mark-ink": mark.ink }),
        } as CSSProperties}
    >
        <span className="starci-core-avatar-mark-icon" data-grammar-avatar-logo={mark.logo === undefined ? "generic" : "app"}>{markLogo(mark.logo)}</span>
    </HeroAvatar.Fallback>
)

/** The logo of a mark: the app's node, the app's icon source drawn as a decorative glyph, or (none passed) the generic channel glyph; never initials. */
const markLogo = (logo: AvatarMark["logo"]): ReactNode => {
    if (logo === undefined) return <HeroChatBubbleLeftEllipsis aria-hidden="true" focusable="false" />
    // An icon source is a component: a function, or a forwardRef or memo object (Heroicons), never an element.
    if (typeof logo === "function" || (typeof logo === "object" && logo !== null && !isValidElement(logo) && "$$typeof" in logo)) {
        return createElement(logo as unknown as ComponentType<{ "aria-hidden": boolean; focusable: "false" }>, { "aria-hidden": true, focusable: "false" })
    }
    return logo as ReactNode
}

/**
 * What makes two sources the same picture: the same origin and path. A presigned URL (S3, R2, GCS) carries a fresh signature in its query on every refetch while
 * the object stays put, so a query-only change is NOT a new image. A picture whose bytes change must therefore change its path (a new object key), never only
 * a `?v=` query. A source that does not parse (a data URI is fine) is compared whole.
 */
const avatarImageKey = (src: string): string => {
    try {
        const url = new URL(src, typeof window === "undefined" ? "http://localhost" : window.location.href)
        return `${url.origin}${url.pathname}`
    } catch {
        return src
    }
}

/**
 * The uploaded picture, steady across a new `src` (the avatar flashed to its initials on every refetch of a presigned URL). The vendor `Avatar.Image`
 * resets to "loading" on every `src` change, which removes the img and shows the Fallback until the new one loads. So the vendor image is only ever given a source
 * that has ALREADY loaded: a probe loads the incoming `src` off screen and, on load, swaps it in (the browser holds it decoded, so the vendor sees it complete in
 * the same layout pass and nothing paints between). Rules: the picture on screen stays until the new one has loaded; a failed new source keeps the picture on screen
 * (the fallback shows only when no source has ever loaded for this avatar); a new source with the same origin and path (`avatarImageKey`) is the same picture and
 * costs no request. The img element is never keyed by `src`, so it is not remounted.
 */
const AvatarPicture = ({ src }: { readonly src: string | undefined }) => {
    const [shown, setShown] = useState<string | undefined>(undefined)
    const shownRef = useRef<string | undefined>(undefined)
    useEffect(() => {
        if (src === undefined) {
            shownRef.current = undefined
            setShown(undefined)
            return undefined
        }
        if (shownRef.current !== undefined && avatarImageKey(shownRef.current) === avatarImageKey(src)) return undefined
        const probe = new window.Image()
        probe.onload = () => {
            shownRef.current = src
            setShown(src)
        }
        probe.src = src
        return () => {
            probe.onload = null
        }
    }, [src])
    return shown === undefined ? null : <HeroAvatar.Image alt="" src={shown} />
}

/** An uploaded image wins over the initials or the mark; those stay under it while it loads or fails. A custom `fallback` replaces them. */
export const avatarParts = (name: string, src: string | undefined, fallback: ReactNode | undefined, seed?: string, tone: AvatarPlate = "default", mark?: AvatarMark) => <>
    <AvatarPicture src={src} />
    {src !== undefined && fallback !== undefined
        ? <HeroAvatar.Fallback aria-hidden="true" data-grammar-avatar-fallback="true">{fallback}</HeroAvatar.Fallback>
        : mark !== undefined
            ? <AvatarMarkPlate mark={mark} />
            : <AvatarInitials name={name} tone={tone} {...(seed === undefined ? {} : { seed })} />}
</>

export const avatarAccessibleName = (name: string, kind: AvatarKind = "person"): string => kind === "agent" ? `${name} (AI)` : name

export const avatarA11yProps = (name: string, isDecorative: boolean, kind: AvatarKind = "person") => isDecorative
    ? { "aria-hidden": true as const }
    : { role: "img" as const, "aria-label": avatarAccessibleName(name, kind) }

/** The plate an avatar with no image puts its initials on (0.46.0 adds `solid` and `strong`); `danger` is the default plate with a danger ring. */
export type AvatarTone = "default" | "accent" | "solid" | "strong" | "danger"

/** What the avatar's `data-grammar-avatar-tone` says: a named tone, or `slot` for an app's `ToneSlot` (its pair rides on two variables). */
export type AvatarPlate = AvatarTone | "slot"

/** The attribute value of a tone prop and, for a slot, the variables that carry its pair. */
export const avatarToneProps = (tone: AvatarTone | ToneSlot): { readonly plate: AvatarPlate; readonly style?: CSSProperties } =>
    isToneSlot(tone) ? { plate: "slot", style: toneSlotStyle(tone) } : { plate: tone }

/** The plate of a tone: `danger` only adds the ring, the plate stays the generated one. */
const plateOf = (tone: AvatarPlate): Exclude<AvatarPlate, "danger"> => tone === "danger" ? "default" : tone

/**
 * A MARK (0.55.0): the round identity of a provider or a channel, its brand LOGO on a circle of one colour, shown beside people in the same `AvatarGroup`. It is
 * decorative (the avatar's `name` names it). A provider always shows its real brand logo, never initials ("ZA", "FA"): Grammar ships no brand logos, the app
 * passes its own through `logo` (overview-v2).
 */
export type AvatarMark = {
    /**
     * The app's brand logo (Zalo, Facebook, TikTok, Messenger, Google…), drawn at the avatar's own size share and centred: a node (an inline SVG, an image) or an
     * icon source. Omitted, the mark draws the generic channel glyph, never initials.
     */
    readonly logo?: ReactNode | IconSource
    /** A brand colour as the circle's fill, passed in as content (a CSS colour such as `#1877f2`); it wins over `tone`. Give `ink` for the icon on it. */
    readonly color?: string
    /** The icon's colour on a brand `color`; `--accent-foreground` when omitted. */
    readonly ink?: string
    /** A Grammar token plate when there is no brand `color`: `solid` (the default, `--accent`), `accent` (the soft pair) or `strong` (`--foreground`). */
    readonly tone?: Exclude<AvatarTone, "default" | "danger">
}

/** The badge: one logo on a round plate. The brand colour is a token of ramps.css chosen by the channel attribute; the envelope is Grammar's own outline mark. */
export const AvatarChannelBadge = ({ channel, label }: { readonly channel: AvatarChannel; readonly label?: string }) => {
    const brand = channel === "email" ? undefined : CHANNEL_LOGOS[channel]
    const name = label ?? brand?.label ?? "Email"
    return (
        <span
            role="img"
            aria-label={name}
            className="starci-core-avatar-channel"
            data-component="AvatarChannel"
            data-grammar-avatar-channel={channel}
        >
            {brand === undefined ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                    <rect x={3} y={5} width={18} height={14} rx={2.5} />
                    <path d="m3.5 7.5 8.5 6 8.5-6" />
                </svg>
            ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d={brand.path} /></svg>
            )}
        </span>
    )
}

const AvatarInner = ({ name, src, seed, kind = "person", mark, fallback, size: givenSize, shape = "circle", isDecorative = false, isCurrent = false, tone = "default", channel, channelLabel, status, onPress, isDisabled, isLoading = false, hasPlate = false }: AvatarProps) => {
    const statusId = useId()
    const avatarClassName = "starci-core-avatar"
    const group = useAvatarGroupContext()
    const { isRaised, isRowLead } = useStanding()
    const raisedAttr = isRaised === true ? { "data-grammar-on-raised": "true" } : {}
    // A logo leading a row is the small mark unless the call names a size; `xs` holds no person and no badge, so those take `sm`.
    const asked = givenSize ?? (kind === "logo" && isRowLead === true ? "xs" : "md")
    const isMarkOnly = (kind === "logo" || mark !== undefined) && channel === undefined && status === undefined && onPress === undefined
    const size: AvatarSize = asked === "xs" && !isMarkOnly ? "sm" : asked
    const { plate, style } = avatarToneProps(tone)
    if (isLoading) return (
        <span aria-hidden="true" className={"starci-core-avatar starci-core-avatar-skeleton"}
            data-component="Avatar" data-tier="leaf" data-grammar-avatar-size={size}
            data-grammar-avatar-shape={shape} data-grammar-current="false" data-grammar-skeleton="true"
            {...(group === undefined ? {} : { "data-grammar-in-avatar-group": group.layout })}
            {...(group?.layout === "grid" ? { "data-grammar-cluster-slot": group.slot } : {})} {...raisedAttr}>
            {size === "xs" ? <Skeleton shape="box" width="var(--grammar-avatar-xs-size)" height="var(--grammar-avatar-xs-size)" radius="full" /> : <Skeleton shape="circle" size={size === "lg" ? "md" : size} />}
        </span>
    )
    const isInteractive = onPress !== undefined
    const hasStatus = status !== undefined
    const avatar = (
        <HeroAvatar {...avatarA11yProps(name, isInteractive || isDecorative, kind)} className={avatarClassName}
            data-component="Avatar" data-tier="leaf" data-grammar-avatar-size={size}
            data-grammar-avatar-shape={shape} data-grammar-avatar-kind={kind} data-grammar-current={isCurrent ? "true" : "false"}
            data-grammar-avatar-tone={plate}
            {...(hasPlate && kind === "logo" ? { "data-grammar-logo-plate": "true" } : {})}
            {...(group === undefined ? {} : { "data-grammar-in-avatar-group": group.layout })}
            {...(group?.layout === "grid" ? { "data-grammar-cluster-slot": group.slot } : {})} {...raisedAttr}
            {...(style === undefined ? {} : { style })}
            size={vendorAvatarSize(size)}>
            {avatarParts(name, src, fallback, seed, plate, mark)}
        </HeroAvatar>
    )
    const core = isInteractive ? (
        <PlainPressable
            aria-label={avatarAccessibleName(name, kind)}
            shape="circle"
            size="control"
            {...(hasStatus ? { "aria-describedby": statusId } : {})}
            onPress={onPress}
            {...(isDisabled === undefined ? {} : { isDisabled })}
        >
            {avatar}
        </PlainPressable>
    ) : avatar
    if (channel === undefined && !hasStatus) return core
    return (
        <span className="starci-core-avatar-badged" data-grammar-avatar-size={size} data-grammar-avatar-badged="true">
            {core}
            {channel === undefined ? null : <AvatarChannelBadge channel={channel} {...(channelLabel === undefined ? {} : { label: channelLabel })} />}
            {hasStatus ? (
                <span className="starci-core-avatar-status" data-grammar-avatar-status="true">
                    <StatusDotMark tone={status.tone} />
                    <span id={statusId} className={navigationClassName("starci-core-nav-visually-hidden")}>{status.label}</span>
                </span>
            ) : null}
        </span>
    )
}

/**
 * An uploaded image, else two initials from DiceBear's Initials style on a colour the seed always gets (the rule and palette are in `identity.ts`), or a MARK (an
 * icon on a brand-colour circle). It carries no AI badge: an agent's "AI" is the Chip after its name (`AgentName`).
 * Use when a mark says who a person or agent is, or whose product one row is (`kind="logo"`); not for a kind of thing: `IconTile`; several together: `AvatarGroup`.
 */
export const Avatar = withRegionLoading(AvatarInner)
