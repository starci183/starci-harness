import type { CSSProperties } from "react"

/** A strict CSS custom property reference (`var(--token-name)`) with no raw colour literals or fallback expressions. */
export type TokenVarRef = `var(--${string})`

const TOKEN_VAR_REF = /^var\(\s*--[a-z][a-z0-9-]*\s*\)$/

/** True when `value` is a strict `var(--token-name)` reference (no hex, rgb(), oklch(), named colour, or fallback). */
export const isTokenVarRef = (value: unknown): value is TokenVarRef =>
    typeof value === "string" && TOKEN_VAR_REF.test(value.trim())

/**
 * A TONE SLOT (0.55.1, tightened to token-only in A12): an app's own soft pair, handed to a mark the way an icon is, so an app keeps its own
 * identity palette (which colour a team, a room or an agent wears) and the Grammar owns none of it. `soft` paints the plate and `ink` the letters or
 * the glyph on it: both MUST be `var(--token-name)` references so light and dark themes follow and no raw colour literal enters TSX.
 * The contrast of the pair is the caller's: give an ink that reads on its plate (4.5:1 WCAG AA) in both themes.
 */
export type ToneSlot = {
    /** The plate: a strict `var(--app-token)` reference. */
    readonly soft: TokenVarRef
    /** The letters or the glyph on the plate: a strict `var(--app-token)` reference. */
    readonly ink: TokenVarRef
}

/** Whether a tone prop is a slot (an object) rather than one of a component's named tones (a word). */
export const isToneSlot = (tone: unknown): tone is ToneSlot =>
    typeof tone === "object" && tone !== null && typeof (tone as ToneSlot).soft === "string" && typeof (tone as ToneSlot).ink === "string"

/**
 * The two variables a slot paints through; one rule per component reads them (`--grammar-tone-slot-soft`, `--grammar-tone-slot-ink`).
 * Rejects any non-token value (raw hex, rgb(), oklch(), named colour, or fallback) with `GRAMMAR_TONE_SLOT_INVALID`.
 */
export const toneSlotStyle = (slot: ToneSlot): CSSProperties => {
    if (!isTokenVarRef(slot.soft) || !isTokenVarRef(slot.ink)) {
        throw new Error(`GRAMMAR_TONE_SLOT_INVALID: ToneSlot accepts only strict var(--token-name) references (received soft="${String(slot.soft)}", ink="${String(slot.ink)}")`)
    }
    return { "--grammar-tone-slot-soft": slot.soft.trim(), "--grammar-tone-slot-ink": slot.ink.trim() } as CSSProperties
}
