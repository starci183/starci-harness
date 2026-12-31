import { createElement, type ReactNode } from "react"
import type { GapRole } from "../../../common/spacing.js"

/** Where the children stand across the stack. Default `stretch`. */
export type StackAlign = "stretch" | "start" | "center" | "end"
/** A width cap: the reading or form measure (centred in the host; with `align="start"` at its start edge) or the field measure (20rem, left-aligned: a settings field stacks label over control). Default `full` (the host's width). */
export type StackMeasure = "full" | "reading" | "form" | "field"

export type StackProps = {
    readonly children: ReactNode
    /** The relation between the children, never a number: the Grammar resolves the role to its step. */
    readonly gap: GapRole
    readonly align?: StackAlign
    readonly measure?: StackMeasure
    readonly as?: "div" | "header" | "footer"
}

/**
 * Use when blocks follow one another with one relation between them; not for items on a line: `Cluster`.
 *
 * Blocks one after another in the block axis, the distance between them named by their relation (`gap`). The app
 * says which relation its blocks have; the Grammar owns the number. A stack holding two relations is two stacks.
 */
export const Stack = ({ children, gap, align = "stretch", measure = "full", as = "div" }: StackProps) => createElement(
    as,
    {
        className: "starci-core-stack",
        "data-component": "Stack",
        "data-tier": "frame",
        "data-grammar-gap": gap,
        "data-grammar-align": align,
        "data-grammar-measure": measure,
    },
    children,
)
