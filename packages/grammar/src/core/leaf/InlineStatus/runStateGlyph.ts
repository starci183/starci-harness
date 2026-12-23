import type { TileActivity } from "../IconTile/index.js"
import { type HeroGlyph, HeroXCircle, HeroCheckCircle, HeroArrowPath, HeroEllipsisHorizontalCircle, HeroClock, HeroPauseCircle, HeroNoSymbol, HeroStopCircle, HeroQuestionMarkCircle, HeroMinusCircle } from "../Icon/heroicons.js"

// The glyph of each run state: plain values, which a server component can read too.

/**
 * The glyph of each run state (owner 2026-11-30, Heroicons outline): the same states as the subject tile, so tile, chip and mark agree. Running
 * is the arrow-path, turning (still under reduced motion); every other glyph stands still.
 */
export const RUN_STATE_GLYPH: Readonly<Record<TileActivity, HeroGlyph>> = {
    error: HeroXCircle,
    done: HeroCheckCircle,
    running: HeroArrowPath,
    inProgress: HeroEllipsisHorizontalCircle,
    needsYou: HeroClock,
    pending: HeroPauseCircle,
    expired: HeroNoSymbol,
    stopped: HeroStopCircle,
    ask: HeroQuestionMarkCircle,
    idle: HeroMinusCircle,
}
