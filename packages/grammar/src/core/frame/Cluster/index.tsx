import type { ReactElement, ReactNode } from "react"
import type { GapRole } from "../../../common/spacing.js"

/** The relations a cluster's items can have: a cluster never holds regions. */
export type ClusterGap = Exclude<GapRole, "region">
/** Where the items stand across the line. Default `center`. */
export type ClusterAlign = "start" | "center" | "baseline" | "end"
/** How the items share the line. Default `start`. */
export type ClusterJustify = "start" | "center" | "end" | "between"

type ClusterBase = {
    /** One relation on both axes: a wrapped line is the same set, so the row gap equals the column gap. */
    readonly gap: ClusterGap
    /** Default true; `false` keeps one line (a toolbar group whose own owner scrolls or truncates). */
    readonly wrap?: boolean
    readonly align?: ClusterAlign
    /**
     * Names the row as one labelled group (`role="group"`, `aria-label`) when separate controls stand together and mean one thing: a
     * less/more pair, a row of actions on one record. Not attached buttons: the controls stay separate, spaced buttons; the label only
     * gives assistive technology the set's name.
     */
    readonly label?: string
}

export type ClusterProps = ClusterBase & (
    | { readonly children: ReactNode; readonly justify?: ClusterJustify }
    | {
        /** Exactly two buttons, the two answers to what a card asks ("Decline", "Approve"). */
        readonly children: readonly [ReactElement, ReactElement]
        /** The two take the line in equal halves, and each stops growing at 14rem, so on a wide card they stay a pair of buttons and not two bars. */
        readonly justify: "equal"
    }
)

/**
 * Use when items share a line and wrap; not when fields must stay aligned: `Grid kind="form"`.
 *
 * Items side by side in the inline axis that wrap onto further lines (chips, filters, a toolbar group, a badge
 * row). The column gap and the row gap are the one relation `gap` names.
 */
export const Cluster = ({ children, gap, wrap = true, align = "center", justify = "start", label }: ClusterProps) => (
    <div
        className="starci-core-cluster"
        {...(label === undefined ? {} : { role: "group", "aria-label": label })}
        data-component="Cluster"
        data-tier="frame"
        data-grammar-gap={gap}
        data-grammar-wrap={wrap ? "true" : "false"}
        data-grammar-align={align}
        data-grammar-justify={justify}
    >
        {children}
    </div>
)
