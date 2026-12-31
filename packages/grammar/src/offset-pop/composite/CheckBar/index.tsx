"use client"

import { Button } from "../../../core/leaf/Button/index.js"
import type { NoChildren } from "../../../core/tier.js"

/** Where the question stands. */
export type CheckBarStatus = "idle" | "ready" | "checking" | "right" | "wrong"

export type CheckBarProps = NoChildren & {
    readonly status: CheckBarStatus
    /** The words of the one button: what to do now. While `idle` it says what is still missing ("Choose an answer"). */
    readonly actionLabel: string
    /** The verdict, shown when `right` or `wrong`. */
    readonly title?: string
    /** One sentence with the verdict: why. */
    readonly message?: string
    /** Check, or go on, by `status`. Never called while `idle` or `checking`. */
    readonly onAction: () => void
}

/**
 * COMPOSITE - `CheckBar` (Offset Pop): the one place of a question screen for its main action and its verdict, stuck to the bottom of its scroller.
 * The verdict is a live region.
 * Use when the reader picks an answer (a `RadioGroup` graded by its `result`, a `TokenBank`), may still change it, then asks for the verdict; not when
 * each press is judged at once and may be tried again: `GradedChoice`, with no `CheckBar`.
 */
export const CheckBar = ({ status, actionLabel, title, message, onAction }: CheckBarProps) => {
    const isGraded = status === "right" || status === "wrong"
    return (
        <div data-tier="composite" data-component="CheckBar" data-grammar-status={status} className="starci-offset-check-bar">
            <div className="starci-offset-check-bar-verdict" role="status">
                {isGraded && title !== undefined ? <strong className="starci-offset-check-bar-title">{title}</strong> : null}
                {isGraded && message !== undefined ? <span className="starci-offset-check-bar-message">{message}</span> : null}
            </div>
            <Button
                variant="primary"
                width="fill"
                size="lg"
                isDisabled={status === "idle"}
                isPending={status === "checking"}
                onPress={onAction}
            >
                {actionLabel}
            </Button>
        </div>
    )
}
