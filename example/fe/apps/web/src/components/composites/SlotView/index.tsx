import type { JSX } from "react"
import { EmptyNotice, Section } from "@starci/grammar/common"
import type { DataSlot, SlotLabels } from "@/modules/types"

interface EmptyAction {
    readonly label: string
    readonly onPress: () => void
}

interface SlotViewProps<T> {
    readonly slot: DataSlot<T>
    readonly placeholder: T
    readonly labels: SlotLabels
    readonly title: string
    readonly emptyAction?: EmptyAction
    readonly onRetry: () => void
    readonly render: (items: T, isLoading: boolean) => JSX.Element
}

/** Keeps a region's heading through a refused, missing or failed read. Only a recoverable failure offers a retry. */
export const SlotView = <T,>(props: SlotViewProps<T>): JSX.Element => {
    const { slot, labels, emptyAction } = props
    if (slot.isLoading === true) return props.render(props.placeholder, true)
    if (slot.isForbidden === true) {
        return (
            <Section title={props.title}>
                <EmptyNotice isError reason="forbidden" message={labels.forbidden} />
            </Section>
        )
    }
    if (slot.isError === true) {
        const reason = slot.reason ?? "failed"
        const retry = reason === "missing" ? {} : { actionLabel: labels.retry, onAction: props.onRetry }
        const message = reason === "missing" ? (labels.missing ?? labels.error) : labels.error
        return (
            <Section title={props.title}>
                <EmptyNotice isError reason={reason} message={message} actionVariant="border" {...retry} />
            </Section>
        )
    }
    if (slot.isEmpty === true) {
        const add = emptyAction === undefined ? {} : { actionLabel: emptyAction.label, onAction: emptyAction.onPress }
        return (
            <Section title={props.title}>
                <EmptyNotice message={labels.empty} {...add} />
            </Section>
        )
    }
    return props.render(slot.items, false)
}
