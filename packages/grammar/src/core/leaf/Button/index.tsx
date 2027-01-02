"use client"

import { HiddenSkeleton, withRegionInert } from "../../regionScope.js"
import { Button as HeroButton, Link as HeroLink, Spinner as HeroSpinner, Tooltip as HeroTooltip, buttonVariants, skeletonVariants } from "@heroui/react"
import { useId, type ReactNode } from "react"
import { useGroundContext } from "../../groundContext.js"
import { useOverlayContainer } from "../../overlayScope.js"
import { tooltipContentClassName } from "../../tooltipClassName.js"
import { BrandMark, type BrandMarkName, type LogoSource } from "../BrandMark/index.js"
import { Icon } from "../Icon/index.js"
import { glyphSource, type GlyphName } from "../Icon/glyphs.js"
import { useStanding } from "../../standingContext.js"

/**
 * THE FOUR LOOKS (there is no tertiary).
 * A Button is exactly one of:
 *
 *   - `primary`: solid, the ONE main action of a card or region (the CTA; at most one per region, law `DNA-COMMON-ONE-PRIMARY-PER-REGION`);
 *   - `border`: every secondary action, one thin line on the ground's look: clear on white, white on the grey (the default; a retry, a cancel, a row action, a head action).
 *     On the grey it may be grey instead, a step darker than the ground and without the line (`face="grey"`), where a white pill would ask for more than it is worth;
 *   - `danger`: a destructive action (delete, disconnect, stop for good);
 *   - `link`: paints nothing in any state (no background, border, shadow or hover tint): its content is clear at rest and dims to 0.6 on hover and press,
 *     the cursor is a pointer, keyboard focus keeps the focus ring, selected (`isActive`) is the accent ink, disabled is 0.3. ONLY for a button in a TIGHT
 *     spot: a per-row or per-cell action repeated down a list or table, an action in a narrow frame head (explorer head, side panel tab
 *     strip, pane head), an action inside another control (attach, mic in an input or the composer), one of several same-kind icon actions side by side.
 *     Page header actions, dialog and form footers, an empty state's call to action and a single row action a person must take now are `border` or
 *     `primary` (lint `starci-grammar/link-placement` warns). The same box as every control.
 *
 * Grammar maps them onto the vendor (HeroUI v3 `buttonVariants`) internally: primary is `primary`, border is `outline`, danger is `danger`, link is `ghost`
 * repainted by Grammar. There is no quiet, tertiary, secondary, solid-ink or soft-danger look, and one primary per view still holds. Text NAVIGATION is a
 * `Link`, never a Button.
 */
export type ButtonVariant = "primary" | "border" | "danger" | "link"
/**
 * ONE control size: `md` is the one
 * height, 40 on a desk and 44 on a phone, wherever the button stands (a page head, a toolbar, a card, a row, a drawer); `lg` (48) is the landing hero step.
 */
export type ButtonSize = "md" | "lg"
export type ButtonType = "button" | "submit" | "reset"
export type ButtonWidth = "content" | "fill" | "fill-narrow" | "wrap"
/** The colour a `primary` is filled with when it is not the accent: the action of a toned notice (an Alert's action wears its banner's tone). */
export type ButtonTone = "accent" | "info" | "success" | "warning"

/** The vendor variant each look draws with. */
export const BUTTON_VENDOR_VARIANT = Object.freeze({ primary: "primary", border: "outline", danger: "danger", link: "ghost" } as const satisfies Record<ButtonVariant, string>)

/** The look of a Button: `border` by default. `tone` colours a `primary` only; it is not a fourth look. */
export type ButtonLook =
    | {
        readonly variant: "primary"
        /**
         * The colour of the solid fill: `--<tone>` inked `--<tone>-foreground` (HeroUI ships
         * no success, warning or info variant, so Grammar paints its primary). Default: the accent. Not with `ground`.
         */
        readonly tone?: ButtonTone
        readonly face?: never
    }
    | {
        readonly variant?: "border"
        readonly tone?: never
        /**
         * A `border` button that stands on the grey of the page (the "add" over a bare list): filled in a grey a step darker than that ground, no line. Without it the
         * button is white with a line there. Never on a white pane, where the line is the look. Core paints it; Offset Pop keeps its outline. Not with `ground`.
         */
        readonly face?: "grey"
        readonly ground?: never
    }
    | {
        /** `border` (default): any secondary action. `danger`: the press destroys or cannot be undone, and is confirmed first. `link`: paints nothing, only in a tight spot (a repeated row action, a narrow head, inside a control). A computed look takes this branch, untoned. */
        readonly variant?: ButtonVariant
        readonly tone?: never
        readonly face?: never
    }

type ButtonBase = {
    /**
     * The visible action label, also the whole accessible name; it remains while the action is pending. A command repeated down rows cannot name its row here:
     * it goes into the row's menu, or is an `IconButton` whose `label` names the thing.
     */
    readonly children: string
    /** `md` (default) is the one control size; `lg` the landing hero step.. */
    readonly size?: ButtonSize
    /** Explanatory content after the label (a count, a shortcut). Never an arrow: an arrow is `endArrow` (lint `button-arrow`). */
    readonly endContent?: ReactNode
    readonly isDisabled?: boolean
    /**
     * The ground the button stands on when it is not the page's: `accent` a band in the brand colour (a site's burgundy call-to-action band), `inverse` a
     * dark band (`--foreground` as the ground). The looks keep their rank and take that ground's contrast: `primary` is the ground's foreground filled with the
     * ground's colour as ink, `border` and `danger` the ground's foreground as an outline and its ink, so the label never sinks into the band. An app writes no class.
     */
    readonly ground?: "accent" | "inverse"
    /**
     * Why the action is unavailable. A disabled Button carries these words as its accessible description and shows them in a Tooltip on
     * hover and keyboard focus; where no pointer can hover (a touch phone, `(hover: none)` or `(pointer: coarse)`) it draws them as a
     * muted helper line under the button instead, since a tooltip cannot be reached there. It has no effect while the Button is enabled.
     */
    readonly disabledReason?: string
    /**
     * Initial unresolved-content geometry. It is distinct from action-owned pending. Skeleton parity: the loading Button keeps
     * the ready box (control height, label and start/end content laid out as an unseen measured placeholder).
     */
    readonly isLoading?: boolean
    /** Pending belongs to the action that started the work and blocks duplicate presses. */
    readonly isPending?: boolean
    /**
     * How the action takes its inline space: to its own content, or filling its parent.
     *
     * `fill` forwards the vendor's own full-width variant and adds the part the vendor does not
     * own - a label that WRAPS onto a second line instead of overflowing, the box holding its size
     * step (md 40px) on one line and growing only with the wrapped label - from `.starci-core-button[data-width="fill"]` in the packaged
     * stylesheet. An app never has to reach through the boundary with a descendant width utility.
     *
     * `fill-narrow`: content width on a wide screen and `fill` below 30rem (a phone), for a primary submit that is a short
     * button on a desktop form and a full-width thumb target on a phone. The box keeps the size step on one line and grows only
     * with a wrapped label, as `fill` does.
     *
     * `wrap`: content width, capped at the container. A short label is exactly `content`; a label longer than its container (a
     * suggestion pill carrying an agent's sentence) wraps inside the pill, keeping its radius and inline padding, the text at the
     * reading edge, and the box grows from its size step, so it never spills out of its row.
     */
    readonly width?: ButtonWidth
}

/**
 * THE BUTTON-ICON RULE. The PRIMARY button (`variant="primary"`, the CTA) may show what it does at its start (`startGlyph`, or the app's own
 * `startContent`). A `border` button that makes a NEW thing ("New conversation") may start with the plus, and with nothing else. Every other Button
 * (`danger`, a suggestion pill, a row action) is text only, and the types refuse a start icon on it. A Button that LEADS somewhere ends with
 * Grammar's arrow (`endArrow`); the arrow is not an icon under this rule, so any look may use it, but a Button never carries the
 * arrow and a start icon together. `IconButton` (icon only, named by its label) is unaffected.
 * Both glyphs take the same inline gap (8) and the control's glyph padding on their side.
 */
type ButtonText = {
    readonly endCaret?: never
    readonly startContent?: never
    readonly startGlyph?: never
    /**
     * The LOGO of an identity provider before the label (`google`, `github`; the `SocialSignIn` block draws it). A brand mark is a logo, not an icon, so the
     * icon rule above does not bar it from a `border` button. It takes the glyph slot (the pending spinner replaces it).
     */
    readonly startBrand?: BrandMarkName
    /**
     * The label leads somewhere (a page, a tab, a next step): Grammar draws its arrow after the label, and the arrow slides toward the
     * reading end while the button is hovered or focused (still under reduced motion), mirrored right to left. `endContent` wins when
     * both are given. Any look may lead.
     */
    readonly endArrow?: boolean
}

type ButtonPrimaryDoes = {
    readonly variant: "primary"
    readonly endCaret?: never
    /** Decorative or explanatory content before the label: what the action does. Product icon identity stays with the app. Primary only. */
    readonly startContent?: ReactNode
    /** A glyph of Grammar's own closed vocabulary at the start (`plus`, `upload`, `send`, `pencil`, ...); `startContent` wins when both are given. Primary only. */
    readonly startGlyph?: GlyphName
    readonly startBrand?: never
    readonly endArrow?: false
}

/** A `border` button that makes a new thing: the plus before its label, never another glyph. It leads nowhere, so it takes no arrow. */
type ButtonMakes = {
    readonly variant?: "border"
    readonly startGlyph: "plus"
    readonly endCaret?: never
    readonly startContent?: never
    readonly startBrand?: never
    readonly endArrow?: false
}

/**
 * A thing named in a talk or a sentence of the page (a quote, a post, a file), opened by the press: its glyph, its name and its state, a `Badge`. It is no command, so
 * the glyph says what the thing is, and the state is always there: the types refuse the glyph without it.
 */
type ButtonReference = {
    readonly variant?: "border"
    readonly endCaret?: never
    readonly startContent: ReactNode
    readonly endContent: ReactNode
    readonly startGlyph?: never
    readonly startBrand?: never
    readonly endArrow?: never
}

/**
 * What is chosen now, and the press that opens the menu to change it (the trigger of a `DropdownMenu`): the small mark of the choice, its name, and Grammar's caret. Its name is cut with an
 * ellipsis where the place is narrow. In the foot of a composer (`Textarea footStart`) it stands bare, as the icon buttons beside it, with a ground while it is pointed at or open.
 */
type ButtonChoice = {
    readonly variant?: "border"
    readonly endCaret: true
    readonly endContent?: never
    readonly startGlyph?: never
    readonly endArrow?: never
} & (
    | { readonly startContent?: ReactNode; readonly startBrand?: never }
    /** The choice is a product with a logo: a core logo's name or another logo's constant (`codexLogo`), as an option's `logo`. */
    | { readonly startContent?: never; readonly startBrand?: LogoSource }
)

/** What a Button shows beside its label: the mark and the caret of a choice it opens, nothing or the arrow of where it goes (any look), on the primary the glyph of what it does, on a border button the plus of a new thing, or the glyph and the state of a thing it names. */
export type ButtonIcons = ButtonText | ButtonPrimaryDoes | ButtonMakes | ButtonReference | ButtonChoice

/**
 * A real browser destination wearing the button appearance. It renders an anchor, so the platform
 * supplies middle-click, copy-link, and the `link` role. Pending or disabled uses the vendor's
 * unavailable link state and withholds the href.
 */
type DestinationButton = {
    readonly "aria-pressed"?: never
    readonly href: string
    readonly target?: "_blank" | "_self"
    readonly rel?: string
    readonly download?: boolean | string
    /** Runs alongside navigation. It cannot cancel the destination. */
    readonly onFollow?: () => void
    readonly onPress?: never
    readonly type?: never
    readonly form?: never
}

/** A same-document command. It renders the vendor button and may submit or reset a form, its own or the one `form` names. */
type CommandButton = {
    /** Controlled toggle state. Keep the action label unchanged between pressed and unpressed. */
    readonly "aria-pressed"?: boolean
    readonly onPress?: () => void
    readonly type?: ButtonType
    /**
     * The `id` of the form this button submits or resets from outside it: a `Drawer` or `Modal` footer button with
     * `type="submit"` and `form` naming the form in the overlay's body.
     */
    readonly form?: string
    readonly href?: never
    readonly target?: never
    readonly rel?: never
    readonly download?: never
    readonly onFollow?: never
}

/**
 * The button-shaped action. The element is decided by which of `href` or `onPress` is present, and
 * the type forbids both, so a destination cannot be written as a button by choosing the wrong leaf.
 */
export type ButtonProps = ButtonBase & ButtonLook & ButtonIcons & (DestinationButton | CommandButton)

const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "select-none text-transparent",
})

/** Button-shaped action: an anchor for a destination, the vendor button for a command. */
const ButtonInner = (props: ButtonProps) => {
    const reasonId = useId()
    const reason = props.disabledReason
    const explained = props.isDisabled === true && reason !== undefined && reason !== ""
    const control = <ButtonControl {...props} {...(explained ? { reasonId } : {})} />
    if (!explained) return control
    return <DisabledReason reason={reason} reasonId={reasonId}>{control}</DisabledReason>
}

/**
 * The words a disabled Button gives for being unavailable, on hover and keyboard focus. The platform skips a disabled control,
 * so the vendor trigger around it carries the events. A leaf uses the vendor part, never the grammar Tooltip (a branch).
 *
 * The words live in ONE element, the description both the trigger and the control point at, so a screen reader hears them once in
 * either mode. It is hidden from the reading order (`aria-hidden`: a description reference still reads it) and from sight where a
 * pointer can hover; where none can (`(hover: none)`, `(pointer: coarse)`), the packaged stylesheet shows it as the field-description
 * line under the button, since the tooltip never opens there. A media query, not a prop: the input decides, never the app.
 */
const DisabledReason = ({ reason, reasonId, children }: { readonly reason: string; readonly reasonId: string; readonly children: ReactNode }) => {
    const { anchor, container } = useOverlayContainer("Tooltip")
    return (
        <HeroTooltip>
            <HeroTooltip.Trigger
                className="starci-core-tooltip-disabled-trigger"
                data-grammar-tooltip-disabled-trigger="true"
                role="group"
                aria-describedby={reasonId}
            >
                {children}
                <span id={reasonId} className="starci-core-button-reason" data-grammar-button-reason="true" aria-hidden="true">{reason}</span>
            </HeroTooltip.Trigger>
            {anchor}
            {container === null ? null : (
                <HeroTooltip.Content
                    UNSTABLE_portalContainer={container}
                    placement="top"
                    className={tooltipContentClassName}
                    data-grammar-tooltip-content="true"
                >
                    {reason}
                </HeroTooltip.Content>
            )}
        </HeroTooltip>
    )
}

/**
 * THE WHOLE LABEL ON HOVER WHEN IT IS CUT. A Button's label is one line and is never cut, except where a frame
 * lets the button shrink (the TopBar's brand slot: the workspace switcher on a phone ends its name in an ellipsis). When a pointer rests on
 * the label, its `title` is set to the whole label only while the label overflows its box, and removed when it fits again, so an uncut
 * button never shows a tooltip. It reads the size once per hover, never on a resize, so no observer runs. The accessible name is the label's
 * text either way; the `title` is for a sighted pointer reader only.
 */
const revealCutLabel = (event: { readonly currentTarget: HTMLSpanElement }): void => {
    const label = event.currentTarget
    if (label.scrollWidth > label.clientWidth + 1) label.title = label.textContent ?? ""
    else label.removeAttribute("title")
}

const ButtonControl = (props: ButtonProps & { readonly reasonId?: string }) => (props.isLoading === true ? <HiddenSkeleton><ButtonFace {...props} /></HiddenSkeleton> : <ButtonFace {...props} />)

const ButtonFace = (props: ButtonProps & { readonly reasonId?: string }) => {
    const {
        children,
        size = "md",
        startContent: givenStart,
        startGlyph,
        startBrand,
        endContent: givenEnd,
        endArrow = false,
        endCaret = false,
        isDisabled = false,
        isLoading = false,
        isPending = false,
        width = "content",
        reasonId,
    } = props
    const variant: ButtonVariant = props.variant ?? "border"
    const hostGround = useGroundContext()
    const { slot } = useStanding()
    const slotAttr = slot === "dropzone-actions" ? { "data-grammar-slot": slot } : {}
    const alertAttr = hostGround?.kind === "alert" && hostGround.tone !== undefined ? { "data-grammar-alert-tone": hostGround.tone } : {}
    const hostAttrs =
        hostGround === null
            ? {}
            : hostGround.kind === "key"
              ? {
                    "data-grammar-in-key": hostGround.keyKind,
                    ...(hostGround.layout === "list" ? { "data-grammar-key-layout": "list" } : {}),
                }
              : props.ground !== undefined
                ? {}
                : hostGround.kind === "band" && endCaret
                  ? { "data-grammar-host-ground": "band" }
                : hostGround.kind === "toast"
                  ? { "data-grammar-host-ground": "toast" }
                  : hostGround.kind === "alert" && hostGround.isLoading !== true
                    ? { "data-grammar-host-ground": "alert" }
                    : {}
    const tone = props.ground === undefined && props.variant === "primary" ? props.tone : undefined
    const toneAttr = tone === undefined ? {} : { "data-grammar-button-tone": tone }
    const faceAttr = props.face === undefined ? {} : { "data-grammar-button-face": props.face }
    const startContent = givenStart ?? (startBrand !== undefined ? <BrandMark name={startBrand} /> : startGlyph === undefined ? undefined : <Icon source={glyphSource(startGlyph)} usage="control" />)
    const endContent = endCaret ? <Icon source={glyphSource("chevron-down")} usage="control" /> : givenEnd ?? (endArrow ? <span className="starci-core-button-arrow" data-grammar-button-arrow="true"><Icon source={glyphSource("arrow-end")} usage="control" /></span> : undefined)
    const unavailable = isDisabled || isPending || isLoading
    // The side a glyph stands on takes the control's glyph padding (one step less): the glyph carries its own room.
    const isReference = variant === "border" && givenStart != null && givenEnd != null
    const glyphSides = {
        "data-grammar-button-caret": endCaret ? "true" : undefined,
        "data-grammar-button-reference": isReference ? "true" : undefined,
        "data-grammar-button-start": (isPending && !isLoading) || startContent != null ? "glyph" : undefined,
        "data-grammar-button-end": !(isPending && !isLoading) && endContent != null ? "glyph" : undefined,
    }
    const content = (
        <>
            {isPending && !isLoading ? <HeroSpinner size="sm" color="current" aria-hidden="true" /> : startContent}
            <span data-grammar-button-label="true" aria-busy={isPending || undefined} onPointerEnter={revealCutLabel}>{children}</span>
            {isPending && !isLoading ? null : endContent}
        </>
    )

    if (props.href !== undefined) {
        const { href, target, rel, download, onFollow } = props
        return (
            <HeroLink
                data-tier="leaf"
                data-component="Button"
                data-grammar-variant={variant}
                {...(props.ground === undefined ? {} : { "data-grammar-button-ground": props.ground })}
                {...hostAttrs}
                {...alertAttr}
                {...slotAttr}
                {...toneAttr}
                {...faceAttr}
                data-size={size}
                {...glyphSides}
                data-element={unavailable ? "span" : "a"}
                data-loading={isLoading ? "true" : "false"}
                data-action-pending={isPending ? "true" : "false"}
                isDisabled={unavailable}
                {...(reasonId === undefined ? {} : { "aria-describedby": reasonId })}
                aria-busy={isPending || undefined}
                aria-hidden={isLoading || undefined}
                data-width={width}
                className={buttonVariants({ variant: BUTTON_VENDOR_VARIANT[variant], size: size, fullWidth: width === "fill", className: isLoading ? `starci-core-button ${SKELETON_CLASS_NAME}` : "starci-core-button" })}
                {...(unavailable ? {} : { href })}
                {...(target === undefined ? {} : { target })}
                {...(rel === undefined ? target === "_blank" ? { rel: "noopener noreferrer" } : {} : { rel })}
                {...(download === undefined ? {} : { download })}
                {...(onFollow === undefined || unavailable ? {} : { onClick: onFollow })}
            >
                {content}
            </HeroLink>
        )
    }

    const { onPress, type = "button", form } = props
    return (
        <HeroButton
            data-tier="leaf"
            data-component="Button"
            data-grammar-variant={variant}
            {...(props.ground === undefined ? {} : { "data-grammar-button-ground": props.ground })}
            {...hostAttrs}
                {...alertAttr}
                {...slotAttr}
            {...toneAttr}
            {...faceAttr}
            data-size={size}
            {...glyphSides}
            data-element="button"
            data-loading={isLoading ? "true" : "false"}
            data-action-pending={isPending ? "true" : "false"}
            type={type}
            {...(form === undefined ? {} : { form })}
            variant={BUTTON_VENDOR_VARIANT[variant]}
            size={size}
            isDisabled={unavailable}
            {...(reasonId === undefined ? {} : { "aria-describedby": reasonId })}
            isPending={isPending}
            data-width={width}
            fullWidth={width === "fill"}
            {...(props["aria-pressed"] === undefined ? {} : { "aria-pressed": props["aria-pressed"] })}
            className={isLoading ? `starci-core-button ${SKELETON_CLASS_NAME}` : "starci-core-button"}
            {...(unavailable || onPress === undefined ? {} : { onPress })}
        >
            {content}
        </HeroButton>
    )
}

/**
 * Button-shaped action: an anchor for a destination, the vendor button for a command.
 * Use when a press runs a command or goes to an address and its words stand on their own; not inside a sentence: `TextAction` or `Link`; a glyph alone: `IconButton`.
 */
export const Button = withRegionInert(ButtonInner)
