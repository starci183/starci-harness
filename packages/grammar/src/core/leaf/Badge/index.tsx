"use client"

import { withRegionLoading } from "../../regionScope.js"
import { Chip, skeletonVariants } from "@heroui/react"
import type { ReactNode } from "react"
import { InlineStatus, inlineActivityOf, type InlineStatusState } from "../InlineStatus/index.js"
import { TILE_ACTIVITY_LOOK } from "../IconTile/activity.js"
import { StatusDotMark } from "../StatusDot/index.js"
import type { CustomTone } from "../../../common/tones.js"
import { useBadgeHost } from "../../badgeHostContext.js"
import { ChipHostContext } from "../../hostContexts.js"
import { useCustomTone } from "../../useCustomTone.js"
import { useOutgoingBubble } from "../../outgoingBubbleContext.js"
import { useOverlayCountHost } from "../../overlayCountContext.js"
import { useOnEdge } from "../../edgeSlotContext.js"
import { useStanding } from "../../standingContext.js"

/** Core's built-in tones (HeroUI's palette) and the quiet `muted`; an app adds its own through `GrammarToneRegistry` (`tone="info"` where declared). */
export type BadgeBuiltInTone = "neutral" | "accent" | "info" | "success" | "warning" | "danger" | "muted" | "pink"
export type BadgeTone = BadgeBuiltInTone | CustomTone

/** What the badge states: a semantic status/label (`"status"`, default) or a numeric/overflow count (`"count"`). */
export type BadgeKind = "status" | "count"

type BadgeBase = {
    readonly children?: string
    /** App-owned status glyph or artwork. */
    readonly startContent?: ReactNode
    /**
     * `success`, `warning` and `danger` only for a state the system reports, never a category or a decoration. A business status: `success` good, `warning` it
     * waits on us, `danger` lost, failed or overdue, `neutral` under way, `muted` old; never `accent`. `muted` is the quiet tone: no fill, muted ink.
     */
    readonly tone?: BadgeTone
    readonly isLoading?: boolean
    /**
     * The run state this chip says (`running`, `done`, `waiting`, `error`, ...): its glyph stands before the words, turning while it runs, and it
     * picks the tone. The way to state a status; a chip without it is a label. Not with `isDot` or `startContent`.
     */
    readonly state?: InlineStatusState
    /** Semantic kind: `"status"` (default) draws a status chip; `"count"` draws the compact tabular-numeral count pill. */
    readonly kind?: BadgeKind
}

type BadgePlain = BadgeBase & {
    readonly isDot?: false
    readonly isLive?: never
}

type BadgeDot = BadgeBase & {
    /**
     * A leading status dot (the shared dot-size token, a gap-1 dot-to-text gap, an uppercase first letter): a status with its words.
     * `muted` has no dot tone and draws a neutral dot. It is for a live link that changes by itself (an agent, a connection, a sync), at most one for one
     * thing; a status a person or a workflow sets on a record takes `tone` without it.
     */
    readonly isDot: true
    readonly kind?: "status"
    /**
     * The status is a live feed (server-sent events, a socket): the dot echoes (off under reduced motion) and the badge is a polite
     * live region, so a change of its words is spoken without moving focus. The words carry the state, never the colour alone.
     * Say only what the feed itself knows: `success` receiving, `warning` retrying (hide figures that are no longer true); once down, `danger` without `isLive`, the
     * restoring action beside it.
     */
    readonly isLive?: boolean
}

export type BadgeProps = BadgePlain | BadgeDot

const TONE_COLORS = {
    muted: "default",
    neutral: "default",
    accent: "accent",
    // HeroUI has no info Chip colour: the default Chip, painted with the info soft pair by `[data-component="Badge"][data-tone="info"]`
    info: "default",
    success: "success",
    warning: "warning",
    danger: "danger",
    // Grammar's own pink (0.64.21: the agent asks the reader): the default Chip, painted with `--grammar-pink`'s soft pair
    pink: "default",
} as const

const BUILT_IN_TONES = Object.keys(TONE_COLORS)
const colorOf = (tone: string): "default" | "accent" | "success" | "warning" | "danger" => (TONE_COLORS as Record<string, "default" | "accent" | "success" | "warning" | "danger">)[tone] ?? "default"

const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "select-none text-transparent",
})

/** The label's first letter is always uppercase: a text node is capitalised here, any other node by `::first-letter`. */
const capitaliseFirst = (children: ReactNode): ReactNode => {
    if (typeof children !== "string" || children.length === 0) return children
    return children.charAt(0).toLocaleUpperCase() + children.slice(1)
}

/**
 * Compact semantic status or figure; product glyph identity remains app-owned. `isDot` draws the dot and then the words on a soft
 * HeroUI `Chip`, and `isLive` makes it the state of a live feed. `muted` uses HeroUI's tertiary Chip (transparent
 * fill) with the muted ink on its content, so no vendor rule is overridden.
 *
 * The glyph and its words share one status owner. The tone is stated, never
 * inferred, and defaults to neutral.
 */
const BadgeInner = (props: BadgeProps) => {
    const { children: words, isLoading = false, kind = "status" } = props
    // A stated run state draws its own glyph before the words and picks the tone, so a chip, a tile and a mark of one state always agree.
    const state = props.state
    const activity = state === undefined ? undefined : inlineActivityOf(state)
    const tone = props.tone ?? (activity === undefined ? "neutral" : TILE_ACTIVITY_LOOK[activity].tone)
    const startContent = state === undefined ? props.startContent : <InlineStatus state={state} label={words ?? ""} />
    const children = state === undefined ? words : ""
    const badgeHost = useBadgeHost()
    const { onAccent } = useOutgoingBubble()
    const custom = useCustomTone(tone, BUILT_IN_TONES)
    const countHost = useOverlayCountHost()
    const hostAttr = badgeHost === null ? {} : { "data-grammar-badge-host": badgeHost }
    const onEdge = useOnEdge()
    const { bubble, isRaised, nav } = useStanding()
    const standingAttrs = {
        ...(bubble?.inBody === true ? { "data-grammar-bubble-body": bubble.side } : {}),
        ...(isRaised === true ? { "data-grammar-on-raised": "true" } : {}),
        ...(nav === undefined ? {} : { "data-grammar-nav": nav.kind, "data-grammar-nav-current": nav.isCurrent === true ? "true" : "false" }),
    }
    if (kind === "count") {
        return (
            <span
                data-tier="leaf"
                data-component="Badge"
                data-kind="count"
                data-tone={tone}
                data-loading={isLoading ? "true" : "false"}
                {...(countHost === "overlay" ? { "data-grammar-overlay-count": "true" } : {})}
                {...(countHost === null ? {} : { "data-grammar-count-host": countHost })}
                {...standingAttrs}
                ref={custom.ref}
                {...custom.attrs}
                className={isLoading ? `starci-core-badge-count ${SKELETON_CLASS_NAME}` : "starci-core-badge-count"}
                {...(isLoading ? { "aria-hidden": true } : {})}
            >
                {children ?? " "}
            </span>
        )
    }
    if (props.isDot === true) {
        const isLive = props.isLive === true
        const dotTone = tone === "muted" ? "neutral" : tone
        return (
            <Chip
                data-tier="leaf"
                data-component="Badge"
                data-grammar-badge-dot="true"
                data-grammar-badge-live={isLive ? "true" : undefined}
                data-grammar-on-edge={onEdge ? "true" : undefined}
                data-tone={dotTone}
                data-badge-tone={tone}
                data-loading={isLoading ? "true" : "false"}
                {...hostAttr}
                {...standingAttrs}
                {...(onAccent ? { "data-grammar-on-accent": "" } : {})}
                ref={custom.ref}
                {...custom.attrs}
                color={colorOf(dotTone)}
                variant="soft"
                size="sm"
                className={isLoading ? `starci-core-badge-dot ${SKELETON_CLASS_NAME}` : "starci-core-badge-dot"}
                {...(isLoading ? { "aria-hidden": true } : isLive ? { role: "status", "aria-live": "polite" as const } : {})}
            >
                <StatusDotMark tone={dotTone} echo={isLive} />
                <ChipHostContext.Provider value="badge">
                    <span className="starci-core-badge-dot-label">{capitaliseFirst(startContent === undefined ? children ?? " " : <>{startContent}{children}</>)}</span>
                </ChipHostContext.Provider>
            </Chip>
        )
    }
    // Skeleton parity: the start content stays laid out as an unseen measured placeholder, so the chip keeps its width.
    const content = startContent
    return (
        <Chip
            data-tier="leaf"
            data-component="Badge"
            data-tone={tone}
            data-grammar-on-edge={onEdge ? "true" : undefined}
            data-loading={isLoading ? "true" : "false"}
            {...hostAttr}
            {...standingAttrs}
            {...(onAccent ? { "data-grammar-on-accent": "" } : {})}
            ref={custom.ref}
            {...custom.attrs}
            color={colorOf(tone)}
            variant={tone === "muted" ? "tertiary" : "soft"}
            size="sm"
            {...(isLoading ? { "aria-hidden": true, className: SKELETON_CLASS_NAME } : {})}
        >
            <ChipHostContext.Provider value="badge">
                {tone === "muted" && !isLoading ? (
                    <span className="starci-core-badge-muted">{content}{children ?? " "}</span>
                ) : (
                    <>
                        {content}
                        {children ?? " "}
                    </>
                )}
            </ChipHostContext.Provider>
        </Chip>
    )
}

/**
 * Compact semantic status or figure; product glyph identity remains app-owned. `isDot` draws the dot and then the words on a soft
 * HeroUI `Chip`, and `isLive` makes it the state of a live feed. `muted` uses HeroUI's tertiary Chip (transparent
 * fill) with the muted ink on its content, so no vendor rule is overridden.
 *
 * The glyph and its words share one status owner. The tone is stated, never
 * inferred, and defaults to neutral.
 * Use when a state, a count or an exception stands beside a thing; not for a trait of the thing or a word every row would repeat: plain `Text`, or nothing.
 */
export const Badge = withRegionLoading(BadgeInner)
