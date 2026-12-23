import type { MarkState } from "../../statusMark.js"
import type { TileActivity, TileActivityTone, TileActivityMotion } from "./index.js"

// The run states of a tile and their looks: plain values, which a server component can read too.

/**
 * What a SUBJECT tile is doing (0.64.17): the eight states of a workflow run, plus the subject at rest, after the owner's run-state table of
 * 2026-11-30 (owner: "ok sửa"; it replaces the three looks of 0.64.1, rest, running and error). One look for a workflow (or a run of it, or any
 * subject the app runs) wherever it stands, a page head, a run head, a list row, a chip inside a sentence, always on the ROUND plate (owner
 * 2026-11-27 "tất cả ô logo đều tròn") and always a SOFT pair (the soft tone rule: solid hue-50 ground, hue-800 glyph):
 * - `running` (Đang chạy) info, blue, still (the status beside it turns);
 * - `inProgress` (Đang làm: a person is on it, over hours or days) info, blue, still;
 * - `needsYou` (Chờ bạn: approve, choose or fill in) warning, amber, pulsing gently;
 * - `ask` (Hỏi bạn: the agent asks back in the chat) pink, Grammar's own pink pair; the app's glyph may be its own mark (a star);
 * - `pending` (Đang đợi: a customer, a time, a payment) neutral, still;
 * - `done` (Xong) success, green, still;
 * - `error` (Lỗi) danger, the danger red and never the brand's accent, still;
 * - `expired` (Hết hạn) neutral, dimmed;
 * - `stopped` (Đã dừng) neutral, still;
 * - `idle` (at rest, not run yet) neutral, still.
 * Motion is for `needsYou` alone (a running tile is still: its status beside it turns), and it stands still under reduced motion. Never the brand's accent, never
 * a solid plate. The neutral states look alike on purpose: the status words beside the tile tell them apart.
 */
export const TILE_ACTIVITIES = ["idle", "running", "inProgress", "needsYou", "ask", "pending", "done", "error", "expired", "stopped"] as const

/** The look of each activity: its soft pair, its motion and whether the plate is dimmed (`expired`). */
export const TILE_ACTIVITY_LOOK: Readonly<Record<TileActivity, { readonly tone: TileActivityTone; readonly emphasis: "soft"; readonly motion: TileActivityMotion; readonly isDimmed: boolean }>> = {
    idle: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
    running: { tone: "info", emphasis: "soft", motion: "none", isDimmed: false },
    inProgress: { tone: "info", emphasis: "soft", motion: "none", isDimmed: false },
    needsYou: { tone: "warning", emphasis: "soft", motion: "pulse", isDimmed: false },
    ask: { tone: "pink", emphasis: "soft", motion: "none", isDimmed: false },
    pending: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
    done: { tone: "success", emphasis: "soft", motion: "none", isDimmed: false },
    error: { tone: "danger", emphasis: "soft", motion: "none", isDimmed: false },
    expired: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: true },
    stopped: { tone: "neutral", emphasis: "soft", motion: "none", isDimmed: false },
}

/**
 * The activity of a subject from the state of its run's step marks (the status-mark states): running is running, waiting (on a person's approval)
 * is `needsYou`, done is done, error is error, and skipped or not run is the subject at rest. A run state the step marks lack (`ask`, `pending`,
 * `expired`, `stopped`) is passed as the activity itself. An app with a run's state passes it through this, never its own map.
 */
export const MARK_STATE_ACTIVITY: Readonly<Record<MarkState, TileActivity>> = {
    done: "done", running: "running", waiting: "needsYou", error: "error", skipped: "idle", notRun: "idle",
}
