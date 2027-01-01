"use client"

import { useSyncExternalStore } from "react"
import { useInGrowingBand, usePaneContext } from "./paneContext.js"
import { useSurfaceHost } from "./surfaceContext.js"
import { ErrorCodeLine, type ErrorCode } from "./ErrorCodeLine.js"
import { usePageStateFill } from "./fillMeasure.js"
import { Button } from "./leaf/Button/index.js"
import { IconTile } from "./leaf/IconTile/index.js"
import type { IconSource } from "./leaf/Icon/index.js"
import { HeroCloudSlash, HeroDocumentQuestionMark, HeroLockClosed, HeroSignalSlash } from "./leaf/Icon/heroicons.js"
import { Text } from "./leaf/Text/index.js"
import { Stand } from "./standingContext.js"

/**
 * The four states of a region, and who owns them.
 *
 * - **loading**: a first read with no data. The component draws its ready structure as geometry. A refresh that already has
 *   data is not loading: the content stays still.
 * - **error**: the read failed. `error` is the place it shows; a failed read never reads as empty.
 * - **empty**: the read finished and there is nothing. The component's own `empty` slot.
 * - **ready**: the data.
 *
 * An app passes the status (`isLoading`, `error`) and never draws a skeleton or a row count. Precedence: loading, then
 * error, then empty, then ready.
 */

/**
 * Why there is nothing to show, and so which mark stands there. The set is closed: an app names the reason and never picks an error icon.
 *
 * - `failed` (default): the server did not answer, or answered with a failure. While the browser says it is offline this reads as `offline`.
 * - `offline`: the reader's own connection is gone.
 * - `forbidden`: the reader has no right to see it. No retry: asking again gives the same answer.
 * - `missing`: the record was deleted or never existed, on a page that is there (the ordinary 404). No retry; its way on is `back`. An address nothing answers is the
 *   not-found page of `EmptyNotice`, the one with a picture.
 */
export type ErrorReason = "failed" | "offline" | "forbidden" | "missing"

const REASON_MARKS: Readonly<Record<ErrorReason, { readonly source: IconSource; readonly isFailure: boolean }>> = {
    failed: { source: HeroCloudSlash, isFailure: true },
    offline: { source: HeroSignalSlash, isFailure: true },
    forbidden: { source: HeroLockClosed, isFailure: false },
    missing: { source: HeroDocumentQuestionMark, isFailure: false },
}

/** The mark of a reason, as every failed read draws it; `EmptyNotice` wears it too where the picture of a system page did not load. */
export const ReasonMark = ({ reason, size }: { readonly reason: ErrorReason; readonly size: "head" | "row" }) => {
    const mark = REASON_MARKS[reason]
    return mark.isFailure ? <IconTile state="error" source={mark.source} size={size} /> : <IconTile source={mark.source} tone="neutral" size={size} />
}

const watchConnection = (notify: () => void): (() => void) => {
    window.addEventListener("online", notify)
    window.addEventListener("offline", notify)
    return () => {
        window.removeEventListener("online", notify)
        window.removeEventListener("offline", notify)
    }
}
const useIsOffline = (): boolean => useSyncExternalStore(watchConnection, () => !navigator.onLine, () => false)

/** What a failed read shows: the words, and the one next step (usually a retry). Drawn by the component, not the app. */
export type ErrorData = {
    /** What failed, in the reader's words. */
    readonly message: string
    /** One supporting line. */
    readonly description?: string
    /** The retry command's label. Give it with `onAction`. */
    readonly actionLabel?: string
    readonly onAction?: () => void
    /** The next step is a page to go to (`forbidden`: the place where the right is given), not a retry: the same button as a link. Not with `onAction`. */
    readonly actionHref?: string
    /**
     * The failure sits in a row of content (a form card, a booking step) and reads as one line: the warning mark, the title with its
     * line, and the retry at the end, with no tinted ground. Default: a band in a pane, the centred notice elsewhere.
     */
    readonly isInline?: boolean
    /**
     * The way back from a page-level failure: a destination ("Về danh sách") drawn as a neutral button after the retry, so a page whose record could not load
     * is never a dead end. A region's failure rarely needs it: the page around it is the way back.
     */
    readonly back?: { readonly label: string; readonly href: string }
    /** Which mark stands there (`ErrorReason`); `failed` when left out. */
    readonly reason?: ErrorReason
    /** `page`: the failure is the whole page's (its record could not load); its buttons take the md step. Default: a region. */
    readonly scope?: "region" | "page"
    /** The code of the failure with its copy button, the notice's last and quietest line; in a band or a row it stands under the words. */
    readonly code?: ErrorCode
}

/**
 * THE RETRY: "Try again" has one look everywhere a read failed, in an `ErrorView`, an `EmptyNotice isError` and a negative `Alert`: the `border`
 * (outlined) button, never the destructive red fill, since retrying destroys nothing. It is the `md` step, the one control height, at every scope (since this patch;
 * before, a region's retry took the 32px `sm` step), and so is the way back beside it.
 */
export const RETRY_VARIANT = "border" as const

/**
 * How many placeholder rows a list draws when it was given no row to measure. The Grammar's choice; an app never passes a
 * count. A block that gives same-shape placeholder rows sets both the count and the shape of the skeleton.
 */
export const LOADING_ROWS = 3

export { LoadingScope, useIsLoading, useRegionOwnsBusy, withRegionGeometry, withRegionInert, withRegionLoading } from "./regionScope.js"

/**
 * A failed read, in the place the data would have been. It is a live `alert` with a warning mark, so it never looks like
 * the empty line: the message is the title (what happened), the description the way out, and the retry the one next step
 * as an alternative (outlined) command, since a failure is not the page's commit. In a pane's own band it draws as a
 * band that spans the pane's (the alert's white sheet in Core, soft danger in Offset Pop; `data-grammar-error-layout="band"`: mark, copy and retry in one row); inside a
 * card, a dialog, on the page or straight in a growing band of a pane it is the centred notice (`"notice"`). Built from leaves only, so a branch may draw it too.
 */
export const ErrorView = ({ error }: { readonly error: ErrorData }) => {
    const inPane = usePaneContext() !== undefined
    const inGrowingBand = useInGrowingBand()
    const host = useSurfaceHost()
    const layout = error.isInline === true ? "row" : error.scope === "page" ? "notice" : inPane && !inGrowingBand && host !== "card" && host !== "overlay" ? "band" : "notice"
    // A page-level failure fills the page body like the page empty state, so it sits in the body's middle too.
    const isOffline = useIsOffline()
    const reason = error.reason === undefined || error.reason === "failed" ? (isOffline ? "offline" : "failed") : error.reason
    // the centred notice is drawn at the empty notice's own sizes: the same place, another reason
    const isNotice = layout === "notice"
    const fillRef = usePageStateFill((error.scope === "page" || inGrowingBand) && error.isInline !== true)
    return (
        <div
            ref={fillRef}
            role="alert"
            className="starci-core-empty-notice"
            data-grammar-error="true"
            data-grammar-error-layout={layout}
            data-grammar-error-reason={reason}
            data-grammar-empty-mark="glyph"
            {...(error.scope === "page" ? { "data-grammar-empty-scope": "page" } : {})}
        >
            <Stand slot="error-mark">
                <ReasonMark reason={reason} size={isNotice ? "head" : "row"} />
            </Stand>
            <div className="starci-core-notice-copy">
                <Text role={!isNotice ? "label.item" : error.scope === "page" ? "title.page" : "title.section"}>{error.message}</Text>
                {error.description === undefined ? null : <Text role={isNotice ? "body" : "caption"} tone="muted">{error.description}</Text>}
                {isNotice || error.code === undefined ? null : <ErrorCodeLine code={error.code} />}
            </div>
            {error.actionLabel === undefined && error.back === undefined ? null : (
                <div className="starci-core-notice-actions" data-grammar-notice-actions="true">
                    {error.actionLabel === undefined ? null : (
                        <Button variant={reason === "forbidden" && error.scope === "page" ? "primary" : RETRY_VARIANT} size="md" {...(error.actionHref !== undefined ? { href: error.actionHref } : error.onAction === undefined ? {} : { onPress: error.onAction })}>{error.actionLabel}</Button>
                    )}
                    {error.back === undefined ? null : <Button variant="border" size="md" href={error.back.href}>{error.back.label}</Button>}
                </div>
            )}
            {!isNotice || error.code === undefined ? null : <ErrorCodeLine code={error.code} />}
        </div>
    )
}
