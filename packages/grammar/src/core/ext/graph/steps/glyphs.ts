"use client"
import type { IconSource } from "../../../index.js"
import { glyph } from "./triggerIcons.js"

/** The SVG path of Tabler `corner-up-left` (24 frame): a jump back to an earlier step (owner 2026-12-02, final). */
export const RETURN_PATH = "M18 18v-6a3 3 0 0 0 -3 -3h-10l4 -4m0 8l-4 -4"
/** The SVG path of Heroicons `plus` (24 frame): the insert button on a wire. */
export const PLUS_PATH = "M12 4.5v15m7.5-7.5h-15"

/** The return glyph (`corner-up-left`) as an `Icon` source: the jump pill's. */
export const CornerUpLeft: IconSource = glyph(RETURN_PATH)

/**
 * The kinds of trigger a workflow starts by (owner 2026-12-02, final), for the app's drawer behind a door pill: `event` (something happened), `schedule`
 * (a time), `webhook` (another system called), `roomCommand` (a command typed in a room), `agentTag` (an agent was tagged), `manual` (a person ran it).
 */
export type TriggerKind = "event" | "schedule" | "webhook" | "roomCommand" | "agentTag" | "manual"
