import type { ReactNode } from "react"
import { EmptyNotice } from "@starci/grammar/common"
{{slotTypes}}
/** A link back from a page-level failure. */
export interface SlotBackLink {
    readonly label: string
    readonly href: string
}

/** One region's read, its same-shape placeholder, its resolved status copy and the ready tree it draws. */
type SlotViewProps<T> = {
    readonly slot: DataSlot<T>
    /** A value of the same shape as the items: while loading, the ready tree draws it with `isLoading` on each Grammar component. */
    readonly placeholder: T
    readonly labels: SlotLabels
    /** A primary region says it is forbidden in place; a secondary one disappears. */
    readonly forbidden?: "notice" | "hide"
    /** Set on the page's main read, the one the page cannot stand without: its failure or refusal is drawn at page size, under the page header. */
    readonly scope?: "page"
    /** Re-runs exactly the read of this slot. */
    readonly onRetry: () => void
    /** The way back from a page-level failure: a destination drawn after the retry, so a page whose record could not load is never a dead end. */
    readonly back?: SlotBackLink
    readonly render: (items: T, isLoading: boolean) => ReactNode
}

/** The one status view (contexts/code/fe/status/region.yaml): every region renders its loading, forbidden, error and empty status through here. */
export const SlotView = <T,>(props: SlotViewProps<T>): ReactNode => {
    const { slot } = props
    if (slot.isLoading === true) return props.render(props.placeholder, true)
    const page = props.scope === undefined ? {} : { scope: props.scope }
    if (slot.isForbidden === true) return props.forbidden === "hide" ? null : <EmptyNotice {...page} isError reason="forbidden" message={props.labels.forbidden} />
    // The record is gone: asking again gives the same answer, so it offers the way back and no retry.
    if (slot.isError === true && slot.reason === "missing") {
        return <EmptyNotice {...page} isError reason="missing" message={props.labels.missing ?? props.labels.error} {...(props.back === undefined ? {} : { secondary: props.back })} />
    }
    if (slot.isError === true) {
        return <EmptyNotice {...page} isError {...(slot.reason === undefined ? {} : { reason: slot.reason })} message={props.labels.error} actionLabel={props.labels.retry} onAction={props.onRetry} {...(props.back === undefined ? {} : { secondary: props.back })} />
    }
    if (slot.isEmpty === true) return <EmptyNotice message={props.labels.empty} />
    // A refresh (`isValidating`) beside data keeps the content: it never draws a skeleton.
    if (Array.isArray(slot.items) && slot.items.length === 0) return <EmptyNotice message={props.labels.empty} />
    return props.render(slot.items, false)
}
