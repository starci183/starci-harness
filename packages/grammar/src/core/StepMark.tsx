import type { ReactNode } from "react"
import { MARK_STATE_TONE, StatusGlyph, StatusTile, type MarkState } from "./statusMark.js"
import { IconTile } from "./leaf/IconTile/index.js"

/** The state a step is in. The mark is decorative: the app says the state in words too (title or meta). */
export type StepState = "done" | "current" | "problem" | "todo"

/** The step at the start of a row: its state and, for a number, its position. */
export type StepLeading = { readonly state: StepState; readonly position?: number }

/** The status of a checklist step (0.55.0, case 1): done the check, problem the x, todo the plain ring; the current step is the reader's own. */
const STEP_MARK: Readonly<Record<Exclude<StepState, "current">, MarkState>> = { done: "done", problem: "error", todo: "notRun" }

/**
 * The step mark of a setup checklist or a step disclosure (the status-mark rule, case 1 "how far along is it?"): the round 20 item tile (owner 2026-12-02, a
 * number is always 20): done the bare check on success soft, a problem the bare x on danger soft, the current step its number on the info soft plate, a step
 * not reached yet its number in the outline circle (the empty outline circle when it has no number).
 */
export const StepMark = ({ state, position, isLoading = false }: { readonly state: StepState; readonly position?: number | undefined; readonly isLoading?: boolean }): ReactNode => (
    <span className="starci-core-accordion-step" data-grammar-step-state={isLoading ? "todo" : state} aria-hidden="true">
        {isLoading ? null : state === "current" ? <StatusTile tone={MARK_STATE_TONE.running} size="item">{position}</StatusTile> : state === "todo" && position !== undefined ? (
            <IconTile step={position} progress="todo" />
        ) : (
            <StatusTile tone={MARK_STATE_TONE[STEP_MARK[state]]} state={STEP_MARK[state]} size="item"><StatusGlyph kind={STEP_MARK[state]} /></StatusTile>
        )}
    </span>
)
