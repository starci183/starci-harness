import type { MarkState } from "./statusMark.js"

// The states of a step's mark: plain values, which a server component can read too.

/**
 * The state of one step, run or node (0.55.0, the status-mark rule, owner "chốt"). One closed set for every status mark in Grammar:
 * `done`, `running`, `waiting`, `error`, `skipped` and `notRun`. The tone of a mark is the state's (`MARK_STATE_TONE`), never the app's choice.
 */
export const MARK_STATES = ["done", "running", "waiting", "error", "skipped", "notRun"] as const

/**
 * The plate tone of each state, always its soft pair (owner 2026-11-30, "info soft và info soft bg"): info = running (the info-soft ink on the
 * info-soft ground, everywhere: a step, a run, a chip), success = done alone, warning = waiting, danger = error (the danger soft pair; the solid
 * danger is for emphasis only), neutral = skipped or not run. Accent stays the brand for selection, links and the primary action.
 */
export const MARK_STATE_TONE: Readonly<Record<MarkState, "success" | "info" | "warning" | "danger" | "neutral">> = {
    done: "success", running: "info", waiting: "warning", error: "danger", skipped: "neutral", notRun: "neutral",
}

export const isMarkState = (value: unknown): value is MarkState => typeof value === "string" && (MARK_STATES as readonly string[]).includes(value)
