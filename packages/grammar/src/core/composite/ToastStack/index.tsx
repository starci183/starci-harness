"use client"

import type { PresentationState } from "../../../common/state.js"
import type { NoChildren } from "../../tier.js"
import { DEFAULT_TOAST_TIMEOUT, ToastRegionView, toastQueue, type ToasterPlacement, type ToastOptions } from "../Toast/index.js"

/** The one action a stacked toast may carry: its words and what it does (the toast closes after it runs). */
export type ToastStackAction = {
    readonly label: string
    readonly onAction: () => void
}

export type ToastStackOptions = {
    /** One line that says the result. */
    readonly title: string
    /** One short line under the title: the reason or the next step. */
    readonly description?: string
    /** A quiet fact joined to the description after a middle dot (a duration, a time). */
    readonly meta?: string
    /** Render-neutral meaning: `negative` an error, `affirmative` a success, `cautionary` a warning, the rest info; `pending` draws a spinner and stays until it is updated. Default `neutral`. */
    readonly tone?: PresentationState
    readonly action?: ToastStackAction
    /** Milliseconds before auto-dismiss; `0` keeps the toast until dismissed. */
    readonly timeout?: number
}

/** How long a toast that carries no decision stays (WCAG 2.2.1: a toast with an action, a pending one and an error persist). */
export const TOAST_STACK_TIMEOUT = DEFAULT_TOAST_TIMEOUT

const optionsOf = (options: ToastStackOptions): ToastOptions => {
    const description = [options.description, options.meta].filter((part): part is string => part !== undefined && part !== "").join(" · ")
    return {
        title: options.title,
        ...(description === "" ? {} : { description }),
        ...(options.tone === undefined ? {} : { tone: options.tone }),
        ...(options.action === undefined ? {} : { action: options.action }),
        ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    }
}

/**
 * The stacked toasts, on Grammar's shared `toastQueue`: `show` adds one and answers its id, `update` turns that same toast into another (a
 * pending check becomes its result, so one act is one toast), `dismiss` closes one. The toasts are drawn by the queue's region: a `Toaster`
 * when one is mounted, else the `ToastStack`.
 */
export const stackToast = {
    show: (options: ToastStackOptions): string => toastQueue.add(optionsOf(options)),
    update: (id: string, options: ToastStackOptions): void => {
        toastQueue.replace(id, optionsOf(options))
    },
    dismiss: (id: string): void => {
        toastQueue.dismiss(id)
    },
    clear: (): void => {
        toastQueue.clear()
    },
} as const

export type ToastStackPlacement = "top" | "top end" | "top start" | "bottom" | "bottom end" | "bottom start"

export type ToastStackProps = NoChildren & {
    /** Landmark name for the notification region (the app resolves the words). */
    readonly label: string
    /** Name for every toast's close button. */
    readonly dismissLabel: string
    /** The words of the row that stands for the toasts beyond `maxVisible` ("+2 thông báo"). Default: `+N`. */
    readonly moreLabel?: (count: number) => string
    /** Default `bottom end`; the full-width bottom band on a phone. */
    readonly placement?: ToastStackPlacement
    /** How many toasts are drawn at once; the rest collapse into one `moreLabel` row. Default 3. */
    readonly maxVisible?: number
}

const PLACEMENT_OF: Readonly<Record<ToastStackPlacement, ToasterPlacement>> = {
    "top": "top",
    "top end": "top-end",
    "top start": "top-start",
    "bottom": "bottom",
    "bottom end": "bottom-end",
    "bottom start": "bottom-start",
}

/**
 * COMPOSITE - `ToastStack`: the region `stackToast` draws into, the same toast look and stack as `Toaster` (status glyph, one-line title,
 * one description line, one bordered action, close; at most three, the rest one "+N" row). It reads the shared `toastQueue`; when the app
 * also mounts a `Toaster` on that queue, the `Toaster` draws and this region renders nothing, so no toast appears twice.
 * Mount it ONCE inside the app's `GrammarRoot`.
 * Contract: region LAYOUT-4 (fixed); announcements FEEDBACK-3 (the drawing region's live regions).
 */
export const ToastStack = ({ label, dismissLabel, moreLabel, placement = "bottom end", maxVisible = 3 }: ToastStackProps) => (
    <div data-tier="composite" data-component="ToastStack" data-placement={placement} data-contract="LAYOUT-4 FEEDBACK-3">
        <ToastRegionView
            label={label}
            dismissLabel={dismissLabel}
            {...(moreLabel === undefined ? {} : { moreLabel })}
            queue={toastQueue}
            placement={PLACEMENT_OF[placement]}
            maxVisible={maxVisible}
            rank={0}
        />
    </div>
)
