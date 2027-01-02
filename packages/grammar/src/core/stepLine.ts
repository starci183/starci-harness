import type { MarkState } from "./statusMark.js"

/** What the line after a step says: the step is `done` (green), it failed (`error`, red), or the way `ahead` is not walked yet (grey). */
export type StepLineTone = "done" | "error" | "ahead"

/**
 * The one line that joins the marks of steps. `Timeline` and `Stepper` put these on their `<li>`, and the stylesheet ("THE STEP LINE") draws the line there, its
 * width and its colours once for both: a step list never draws a connector of its own. `current` is the step the reader is at.
 */
export const stepLine = (mark: MarkState | "current", axis: "block" | "inline" = "block"): { readonly "data-grammar-step-line": StepLineTone; readonly "data-grammar-step-line-axis": "block" | "inline" } => ({
    "data-grammar-step-line": mark === "done" || mark === "error" ? mark : "ahead",
    "data-grammar-step-line-axis": axis,
})
