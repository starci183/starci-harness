import type { InlineStatusState } from "../../../leaf/InlineStatus/index.js"
import { type TileActivityTone, type TileActivity } from "../../../leaf/IconTile/index.js"
import { MARK_STATE_ACTIVITY, TILE_ACTIVITY_LOOK } from "../../../leaf/IconTile/activity.js"
import type { StepSetupSlots } from "./state.js"

// What a step's state and mode mean for its look: plain values, which a server component can read too.

/** The tone a state paints an outline in: a step-mark state maps through `MARK_STATE_ACTIVITY`, so a shape, its chip and its tile always agree. */
export const stepStateTone = (state: InlineStatusState): TileActivityTone => {
    const activity: TileActivity = state in MARK_STATE_ACTIVITY ? MARK_STATE_ACTIVITY[state as keyof typeof MARK_STATE_ACTIVITY] : (state as TileActivity)
    return TILE_ACTIVITY_LOOK[activity].tone
}

/** Whether a step draws a mode badge: a mode other than `auto` and the app's words for it. */
export const hasModeBadge = ({ mode, modeLabels }: StepSetupSlots): boolean => mode !== undefined && mode !== "auto" && modeLabels !== undefined
