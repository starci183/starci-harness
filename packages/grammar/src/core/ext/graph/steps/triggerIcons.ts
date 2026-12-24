import type { IconSource } from "../../../index.js"
import { HeroAtSymbol, HeroBolt, HeroCalendarDays, HeroCommandLine, HeroCursorArrowRays, HeroWebhook } from "../../../leaf/Icon/heroicons.js"

// The glyph of each kind of trigger: plain values, which a server component can read too.

/**
 * The kinds of trigger a workflow starts by (final), for the app's drawer behind a door pill: `event` (something happened), `schedule`
 * (a time), `webhook` (another system called), `roomCommand` (a command typed in a room), `agentTag` (an agent was tagged), `manual` (a person ran it).
 */
export type TriggerKind = "event" | "schedule" | "webhook" | "roomCommand" | "agentTag" | "manual"

/** The glyph of each trigger kind. A door pill draws the bolt unless the app gives its own glyph. */
export const TRIGGER_KIND_ICONS: Readonly<Record<TriggerKind, IconSource>> = {
    event: HeroBolt,
    schedule: HeroCalendarDays,
    webhook: HeroWebhook,
    roomCommand: HeroCommandLine,
    agentTag: HeroAtSymbol,
    manual: HeroCursorArrowRays,
}
