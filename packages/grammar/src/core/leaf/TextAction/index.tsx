"use client"

import { useOutgoingBubble } from "../../outgoingBubbleContext.js"
import { withRegionInert } from "../../regionScope.js"
import { Spinner, skeletonVariants } from "@heroui/react"
import { useRef, type ReactNode } from "react"
import { getActionClassName, type ActionAppearance, type ActionTextSize } from "../actionStyles.js"

export type TextActionProps = {
    readonly children: string
    readonly startContent?: ReactNode
    readonly endContent?: ReactNode
    readonly appearance?: ActionAppearance
    readonly size?: ActionTextSize
    readonly isCurrent?: boolean
    readonly isDisabled?: boolean
    readonly isPending?: boolean
    readonly isLoading?: boolean
    readonly onPress?: () => void
}


const SKELETON_CLASS_NAME = skeletonVariants({ animationType: "shimmer" }).base({
    className: "starci-core-text-action-resting",
})

/** Text-shaped action: an anchor for a destination, a button for a command. */
const TextActionInner = (props: TextActionProps) => {
    const {
        children,
        startContent,
        endContent,
        appearance = "inline",
        size = "sm",
        isCurrent = false,
        isDisabled = false,
        isPending = false,
        isLoading = false,
    } = props
    const { onAccent } = useOutgoingBubble()
    const pressLockRef = useRef(false)
    const unavailable = isDisabled || isPending

    const shared = {
        "data-tier": "leaf",
        "data-component": "TextAction",
        ...(onAccent ? { "data-grammar-on-accent": "true" } : {}),
        "data-appearance": appearance,
        "data-current": isCurrent ? "true" : "false",
        "data-action-pending": isPending ? "true" : "false",
        "aria-busy": isPending || undefined,
        "data-size": size,
        "data-grammar-control-size": size === "control" ? "control" : undefined,
        className: getActionClassName(),
    } as const

    /*
     * Skeleton parity: the loading action is the same recipe on an inert span (appearance, size and pressable floor
     * unchanged), so it keeps the ready action's box. Its label stays laid out as a measured placeholder inside the
     * shimmer bar; the start and end content keep their places, unseen.
     */
    if (isLoading) {
        return (
            <span {...shared} aria-busy={undefined} data-element="span" data-loading="true" aria-hidden="true">
                {startContent == null ? null : <span className="starci-core-text-action-placeholder">{startContent}</span>}
                <span className={SKELETON_CLASS_NAME}>{children}</span>
                {endContent == null ? null : <span className="starci-core-text-action-placeholder">{endContent}</span>}
            </span>
        )
    }

    const content = (
        <>
            {isPending ? <Spinner size="sm" color="current" aria-hidden="true" /> : startContent}
            <span>{children}</span>
            {isPending ? null : endContent}
        </>
    )

    const { onPress } = props
    const press = () => {
        if (unavailable || pressLockRef.current || onPress === undefined) return
        pressLockRef.current = true
        onPress()
        globalThis.setTimeout(() => { pressLockRef.current = false }, 300)
    }

    return (
        <button
            {...shared}
            data-element="button"
            type="button"
            disabled={unavailable}
            aria-current={isCurrent ? appearance === "route" ? "page" : "true" : undefined}
            onClick={press}
        >
            {content}
        </button>
    )
}

export type { ActionAppearance as TextActionAppearance, ActionTextSize as TextActionSize }

/**
 * Text-shaped action: an anchor for a destination, a button for a command.
 * Use when a command reads as words in a sentence or among links; not when it has an address: `Link`.
 */
export const TextAction = withRegionInert(TextActionInner)
