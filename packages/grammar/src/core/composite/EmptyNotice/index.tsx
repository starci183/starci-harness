"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Button } from "../../leaf/Button/index.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import type { IconSource } from "../../leaf/Icon/index.js"
import { glyphSource } from "../../leaf/Icon/glyphs.js"
import { Illustration, type IllustrationCompact } from "../../leaf/Illustration/index.js"
import type { AssetSlotProps, MediaSourceRef } from "../../leaf/Image/index.js"
import { reportUnresolvedStatics, useMediaUrl } from "../../leaf/Image/mediaSource.js"
import { Text } from "../../leaf/Text/index.js"
import { ErrorView, ReasonMark, type ErrorReason } from "../../loadingState.js"
import { ErrorCodeLine, type ErrorCode } from "../../ErrorCodeLine.js"
import { StepMark } from "../../StepMark.js"
import { useSurfaceHost } from "../../surfaceContext.js"
import { IllustrationFailureContext, useInChatThread } from "../../hostContexts.js"
import { useInGrowingBand, usePaneHost } from "../../paneContext.js"
import { usePageStateFill } from "../../fillMeasure.js"
import type { NoChildren } from "../../tier.js"
import { Stand } from "../../standingContext.js"

/**
 * The picture of the two pages Next.js itself falls back to, an address nothing answers (404) and an app that is gone (500): decorative art the app delivers
 * as a statics key (or a resolved `src`), drawn by `Illustration` at the state step: 160px, 120px below 48rem. It is
 * decorative (`aria-hidden`): the title says the state. A file that does not load, or a key nothing resolves, gives its place to the icon of the
 * reason (`missing` for the 404, `failed` for the 500): when the server is down the statics may be down with it.
 */
export type EmptyNoticeIllustration = MediaSourceRef & AssetSlotProps & {
    /** Another crop below 48rem, when the wide art does not survive a phone. */
    readonly compact?: IllustrationCompact
    readonly loading?: "lazy" | "eager"
}

/** The mark that stands in for the picture of a system page. */
const SYSTEM_PAGE_REASONS: Readonly<Record<"not-found" | "server-error", ErrorReason>> = { "not-found": "missing", "server-error": "failed" }

/** The icon of an in-page state: a glyph in a neutral circle, since a brand or status tone would read as an alert. */
type EmptyNoticeIcon = { readonly icon: IconSource; readonly illustration?: never }

/**
 * The notice's one mark, by the scope of the state. A `region` (the default) is a state inside a page (an empty Section, a list or a
 * table, a no-match after a filter, a panel); a `page` is the whole page's state. Both wear an `icon`. Art stands only where Next.js itself falls back: `not-found.tsx`
 * (`not-found`: no page is at this address) and `global-error.tsx` (`server-error`: the whole app is gone, its frame too). The type refuses an `illustration` without
 * `systemPage`, and on a region. A 404 the server answers about a record (deleted, never existed, an old link) on a page that is there is no such page: `isError reason="missing"`.
 */
type EmptyNoticeMedia =
    | {
        readonly scope?: "region"
        /** `icon` (default): the glyph tile over the words. `none` is the plain line, see `EmptyNoticeLine`. */
        readonly mark?: "icon"
        /** The glyph of the condition; without one the notice wears Grammar's `empty` glyph, so a notice is never bare words. */
        readonly media?: EmptyNoticeIcon
    }
    | EmptyNoticeLine
    | {
        readonly scope: "page"
        /** A page-level state always wears its mark: the plain line is a region's. */
        readonly mark?: "icon"
        readonly media?: EmptyNoticeIcon | { readonly systemPage: "not-found" | "server-error"; readonly illustration: EmptyNoticeIllustration; readonly icon?: never }
    }

/**
 * THE PLAIN LINE (the illustration rule): a no-match after a filter or a search, an empty panel, a palette with no result, an empty sub-section.
 * No tile and no picture: one muted 14 line (and its optional hint), the action, if any, a small button under it. It drops the picture and not the place: like every notice it stands in the middle of its region.
 * Only on a region; the type refuses `media` with it, and a page-level state keeps its mark.
 */
type EmptyNoticeLine = {
    readonly scope?: "region"
    readonly mark: "none"
    readonly media?: never
}

/** The one secondary action: a destination or a command, text only, never a second primary. */
export type EmptyNoticeSecondary = { readonly label: string } & (
    | { readonly href: string; readonly onPress?: never }
    | { readonly onPress: () => void; readonly href?: never }
)

/** The action's look and its start icon: only the primary action (`primary`, the default) may carry one (the button-icon rule). */
type EmptyNoticeAction =
    | {
        /** `primary` (default) is the region's one primary. */
        readonly actionVariant?: "primary"
        /** What the action does, at its start. Primary only. Not with `actionEndArrow` (a Button does something or leads somewhere, never both). */
        readonly actionStartContent?: ReactNode
    }
    | {
        /** `border` is the outlined button, for an empty notice in a secondary place (a rail, a side card) on a page whose primary already stands in its header. Text only. */
        readonly actionVariant: "border"
        readonly actionStartContent?: never
    }

/** One numbered step of a first-run notice. */
export type EmptyNoticeStep = {
    readonly id: string
    /** What to do, in a few words ("Connect your Google Drive"). */
    readonly label: string
    /** One muted line under the label. */
    readonly description?: string
    /** The step is finished: it draws a check in place of its number. */
    readonly isDone?: boolean
}

/** A first-run notice holds two to five steps. */
const EMPTY_NOTICE_MIN_STEPS = 2
const EMPTY_NOTICE_MAX_STEPS = 5

type EmptyNoticeBase = NoChildren & {
    readonly message: string
    readonly description?: string
    /**
     * `frameless` (default): no border, background or shadow, a notice that is words on the ground of the pane or well it stands on
     * (`data-grammar-empty-frame="none"`). `card` is opt-in: one surface card, for a region's notice among cards. A `page` notice never draws one: an empty page has no card to be.
     */
    readonly frame?: "card" | "frameless"
}

/**
 * The good-news state: a region that is empty because nothing needs the reader ("All caught up", "No approvals waiting"). It wears a success mark, says it in the title and
 * the description, and has no action: there is nothing to do, so every action prop, `steps`, `media` and `isError` are refused by the type.
 */
type EmptyNoticeAllClear = {
    readonly isAllClear: true
    readonly scope?: "region"
    readonly mark?: never
    readonly media?: never
    readonly actionVariant?: never
    readonly actionStartContent?: never
    readonly actionLabel?: never
    readonly actionHref?: never
    readonly actionEndArrow?: never
    readonly isActionPending?: never
    readonly onAction?: never
    readonly secondary?: never
    readonly steps?: never
    readonly isError?: never
    readonly reason?: never
    readonly code?: never
}

type EmptyNoticeRegular = EmptyNoticeMedia & EmptyNoticeAction & {
    readonly isAllClear?: false
    /**
     * A first-run notice with numbered steps, two to five (a development error otherwise): the steps stand as a numbered list under the description, a finished step wears a
     * check, and the FIRST OPEN step carries the notice's one primary action (`actionLabel` with `onAction` or `actionHref`), drawn under that step's words, so the way in is always one
     * press. Later open steps are grey numbers; a notice whose steps are all done draws its action where a plain notice does. `secondary` stays at the foot.
     */
    readonly steps?: ReadonlyArray<EmptyNoticeStep>
    readonly actionLabel?: string
    /**
     * A navigation action: the same main action as a link element (a `Button` with an `href`), so it looks exactly as `onAction`'s button does; `actionEndArrow` adds the arrow.
     * Takes `actionLabel` as its label; not with `onAction`.
     */
    readonly actionHref?: string
    /** The action leads somewhere (opens the place where the first item is made): the button ends with Grammar's arrow. */
    readonly actionEndArrow?: boolean
    readonly isActionPending?: boolean
    readonly onAction?: () => void
    /** At most one secondary action beside the primary (a page-level state's "Try again" beside "Back home"). */
    readonly secondary?: EmptyNoticeSecondary
    /** The read failed: the notice is a live alert with a warning mark, so a failure never reads as empty. The mark props are ignored. */
    readonly isError?: boolean
    /** Why the read gave nothing, with `isError`: it picks the mark (`failed` by default, `offline`, `forbidden`, `missing`). A retry repeats the failed read alone, never a purchase or another write that is unsafe twice. */
    readonly reason?: ErrorReason
    /** The code of the failure with its copy button, the last and quietest line under the actions, for the person who asks for help with it. */
    readonly code?: ErrorCode
}

export type EmptyNoticeProps = EmptyNoticeBase & (EmptyNoticeRegular | EmptyNoticeAllClear)

/**
 * Use when a page, region or value has nothing to show or could not be read (one notice for several parts with one cause); not when content is there and something is wrong with it: `Alert`.
 *
 * The one empty state of the Grammar: a stack of media, title, description and actions (one primary and at most one
 * secondary), centred both ways in the region it speaks for, with its mark or as one line. Settled answer for a region with nothing, a page that has never held content, a no-match, or a page-level
 * failure. Every state takes an icon; an illustration stands only on the two pages Next.js falls back to: an address nothing answers (`not-found.tsx`, in the app's frame or
 * without it) and the whole app gone (`global-error.tsx`). On a page that is there, a record that is not is `isError reason="missing"`, and a page that failed while
 * the frame round it stands is `scope="page" isError`: both wear the icon of their reason.
 */
export const EmptyNotice = ({
    message,
    description,
    scope = "region",
    mark = "icon",
    media,
    secondary,
    actionLabel,
    actionHref,
    actionVariant = "primary",
    actionStartContent,
    actionEndArrow = false,
    isActionPending = false,
    onAction,
    isError = false,
    reason,
    code,
    frame = "frameless",
    steps,
    isAllClear = false,
}: EmptyNoticeProps) => {
    if (steps !== undefined && process.env.NODE_ENV !== "production" && (steps.length < EMPTY_NOTICE_MIN_STEPS || steps.length > EMPTY_NOTICE_MAX_STEPS)) {
        throw new Error(`EmptyNotice steps holds ${EMPTY_NOTICE_MIN_STEPS} to ${EMPTY_NOTICE_MAX_STEPS} steps; this one has ${steps.length}.`)
    }
    const openIndex = steps?.findIndex((step) => step.isDone !== true) ?? -1
    // Inside a card the card is the frame: the notice is words, never a second framed box.
    const inCard = useSurfaceHost() === "card"
    const inThread = useInChatThread()
    const inSection = usePaneHost() === "section"
    // A page-level state fills the page body below its own top (measured), so its stack sits in the body's middle.
    // Alone in a growing band of a pane it does the same where the pane has no height of its own (a grid stacked on a phone).
    const inGrowingBand = useInGrowingBand()
    const urlOf = useMediaUrl()
    const illustration = media?.illustration
    const artUrl = illustration === undefined ? null : urlOf(illustration)
    // The url that failed, not a flag: another picture gets its own try.
    const [failedUrl, setFailedUrl] = useState<string | null>(null)
    useEffect(() => {
        if (illustration !== undefined && artUrl === null) reportUnresolvedStatics("EmptyNotice", illustration)
    }, [artUrl])
    const onArtFailure = useCallback(() => setFailedUrl(artUrl), [artUrl])
    const hasArt = artUrl !== null && artUrl !== failedUrl
    const isLine = mark === "none" && !isAllClear && scope === "region"
    const fillRef = usePageStateFill((scope === "page" || inGrowingBand) && !isError)
    const framed = frame === "card" && !inCard && scope !== "page"
    // The main action is one look: with `actionHref` it is a link element, with `onAction` a button element.
    const primary = actionLabel === undefined ? null : (
        <Button
            {...(actionEndArrow ? { size: "md" as const, variant: actionVariant, endArrow: true as const } : actionVariant === "primary" && actionStartContent !== undefined ? { size: "md" as const, variant: actionVariant, startContent: actionStartContent } : { size: "md" as const, variant: actionVariant })}
            isPending={isActionPending}
            {...(actionHref !== undefined ? { href: actionHref } : onAction === undefined ? {} : { onPress: onAction })}
        >
            {actionLabel}
        </Button>
    )
    // With steps the primary stands under the first open step; with none open (or no steps) it stands in the actions row.
    const primaryInStep = steps !== undefined && openIndex >= 0
    return isError ? (
    <ErrorView error={{ message, ...(reason === undefined ? {} : { reason }), ...(code === undefined ? {} : { code }), ...(description === undefined ? {} : { description }), ...(actionLabel === undefined ? {} : { actionLabel }), ...(onAction === undefined ? {} : { onAction }), ...(actionHref === undefined ? {} : { actionHref }), ...(secondary?.href === undefined ? {} : { back: { label: secondary.label, href: secondary.href } }), ...(scope === "page" ? { scope: "page" as const } : {}) }} />
) : (
    <div
        ref={fillRef}
        data-tier="composite"
        data-component="EmptyNotice"
        data-grammar-empty-scope={scope}
        data-grammar-empty-mark={isAllClear ? "success" : isLine ? "none" : hasArt ? "illustration" : "icon"}
        {...(isAllClear ? { "data-grammar-empty-kind": "all-clear" } : steps === undefined ? {} : { "data-grammar-empty-kind": "steps" })}
        {...(media?.illustration === undefined ? {} : { "data-grammar-system-page": media.systemPage })}
        {...(framed ? {} : { "data-grammar-empty-frame": "none" })}
        {...(inThread ? { "data-grammar-in-thread": "true" } : {})}
        {...(inSection ? { "data-grammar-in-section": "true" } : {})}
        className="starci-core-empty-notice"
    >
        {isLine ? null : isAllClear ? <Stand slot="all-clear-mark"><IconTile state="done" size="head" /></Stand> : media?.illustration === undefined ? <Stand slot="empty-mark"><IconTile source={media?.icon ?? glyphSource("empty")} tone="neutral" size="head" /></Stand> : hasArt ? (
            <span className="starci-core-notice-art" data-grammar-notice-art="true">
                <IllustrationFailureContext.Provider value={onArtFailure}><Illustration {...media.illustration} ratio="1:1" fit="contain" /></IllustrationFailureContext.Provider>
            </span>
        ) : (
            <span className="starci-core-notice-art" data-grammar-notice-art="fallback"><Stand slot="empty-mark"><ReasonMark reason={SYSTEM_PAGE_REASONS[media.systemPage]} size="head" /></Stand></span>
        )}
        <div className="starci-core-notice-copy">
            <Text {...(isLine ? { role: "body" as const, tone: "muted" as const } : scope === "page" ? { role: "title.page" as const } : { role: "title.section" as const })}>{message}</Text>
            {description === undefined ? null : <Text role="body" tone="muted">{description}</Text>}
        </div>
        {steps === undefined ? null : (
            <ol className="starci-core-notice-steps" data-grammar-notice-steps="true">
                {steps.map((step, index) => {
                    const state = step.isDone === true ? "done" : index === openIndex ? "current" : "todo"
                    return (
                        <li key={step.id} className="starci-core-notice-step" data-grammar-step-state={state} {...(state === "current" ? { "aria-current": "step" as const } : {})}>
                            <StepMark state={state} position={index + 1} />
                            <span className="starci-core-notice-step-body">
                                <Text role={state === "current" ? "label.item" : "body"}>{step.label}</Text>
                                {step.description === undefined ? null : <Text role="body" tone="muted">{step.description}</Text>}
                                {state === "current" && primaryInStep ? <span className="starci-core-notice-step-action" data-grammar-notice-actions="true">{primary}</span> : null}
                            </span>
                        </li>
                    )
                })}
            </ol>
        )}
        {(primaryInStep ? false : actionLabel !== undefined) || secondary !== undefined ? (
            <div className="starci-core-notice-actions" data-grammar-notice-actions="true">
                {primaryInStep ? null : primary}
                {secondary === undefined ? null : secondary.href === undefined ? (
                    <Button size="md" variant="border" onPress={secondary.onPress}>{secondary.label}</Button>
                ) : (
                    <Button size="md" variant="border" href={secondary.href}>{secondary.label}</Button>
                )}
            </div>
        ) : null}
        {code === undefined ? null : <ErrorCodeLine code={code} />}
    </div>
)
}
