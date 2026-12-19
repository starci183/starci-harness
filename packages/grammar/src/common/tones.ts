import type { CSSProperties } from "react"
import { BRAND_TEXT_CONTRAST, contrastRatio, parseBrandHex } from "./brand.js"
import type { GrammarToneRegistry } from "./tone-registry.js"

/**
 * App-added tones (Core keeps HeroUI's palette as its built-in tones, an app may ADD its own).
 *
 * An app names an extra tone and supplies its four tokens, with no default from the Grammar:
 *
 *   CSS    `--<tone>`, `--<tone>-foreground`, `--<tone>-soft`, `--<tone>-soft-foreground` in its theme
 *   types  `declare module "@starci/grammar/common" { interface GrammarToneRegistry { info: true } }`
 *
 * `tone="info"` then type-checks only where it is declared. The registry is empty here, so `CustomTone` is `never` until an app augments it.
 */

/** The tones an app declared, by name. `never` in an app that declares none. */
export type CustomTone = Extract<keyof GrammarToneRegistry, string>

/**
 * Principle 6 & Decision 9 (locked 2026-12-18): meaning tones (`info`, `success`, `warning`, `danger`)
 * are identical across every brand and never fall back to `--accent`. Brand `--accent` is reserved for
 * brand roles (the accent Alert band, `Meter` measure fills, and primary actions).
 */
export const MEANING_TONES = ["info", "success", "warning", "danger"] as const
export type MeaningTone = (typeof MEANING_TONES)[number]

/** Decision 9: `Meter` tones whose measure fill uses the brand `--accent` role. */
export const METER_ACCENT_TONES = ["neutral", "informative", "pending"] as const

const TONE_NAME = /^[a-z][a-z0-9-]*$/

/** The four tokens a declared tone must provide, in the order the component variables carry them. */
export const TONE_TOKEN_SUFFIXES = ["", "-foreground", "-soft", "-soft-foreground"] as const

/** The component-level variables a custom tone paints through (one generic rule per component reads these four). */
export const TONE_VARIABLES = ["--grammar-tone", "--grammar-tone-foreground", "--grammar-tone-soft", "--grammar-tone-soft-foreground"] as const

/** True when `tone` is not one of the component's built-in tones: it is an app-declared one. */
export const isCustomTone = (tone: string, builtIn: readonly string[]): boolean => !builtIn.includes(tone)

/**
 * The attributes a component spreads on its root for an app-declared tone: the stamp and the four variables read from the app's tokens.
 * A name that is not a lower-case token name throws (it would build an invalid `var()`).
 */
export const customToneProps = (tone: string): { readonly "data-grammar-tone-custom": "true"; readonly "data-grammar-tone-name": string; readonly style: CSSProperties } => {
    if (!TONE_NAME.test(tone)) throw new Error(`GRAMMAR_TONE_NAME_INVALID: "${tone}" is not a lower-case tone name`)
    const style: Record<string, string> = {}
    TONE_VARIABLES.forEach((variable, index) => { style[variable] = `var(--${tone}${TONE_TOKEN_SUFFIXES[index] ?? ""})` })
    return { "data-grammar-tone-custom": "true", "data-grammar-tone-name": tone, style: style as CSSProperties }
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))
const fromLinear = (channel: number): number => channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055
const channelsToHex = (r: number, g: number, b: number): string =>
    `#${[r, g, b].map((c) => Math.round(clamp01(c) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`

const RGB_FUNC = /^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i
const OKLCH_FUNC = /^oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?(?:\s*\/\s*([0-9.]+%?))?\s*\)$/i

const parseAlpha = (raw: string | undefined): number => {
    if (raw === undefined) return 1
    return raw.endsWith("%") ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw)
}

/**
 * Parses an opaque CSS colour (`#RGB`, `#RRGGBB`, `rgb(...)`, `rgba(...)`, `oklch(...)`) into canonical `#RRGGBB`,
 * or `undefined` when transparent or unresolved (such as an uncomputed `var(...)` or `color-mix(...)`).
 */
export const parseCssColorToHex = (value: string): string | undefined => {
    const trimmed = value.trim()
    if (trimmed.length === 0) return undefined
    const hex = parseBrandHex(trimmed)
    if (hex !== undefined) return hex

    const rgbMatch = RGB_FUNC.exec(trimmed)
    if (rgbMatch !== null) {
        if (parseAlpha(rgbMatch[4]) < 1) return undefined
        const parseChannel = (part: string | undefined): number => {
            if (part === undefined) return 0
            return part.endsWith("%") ? Number.parseFloat(part) / 100 : Number.parseFloat(part) / 255
        }
        return channelsToHex(parseChannel(rgbMatch[1]), parseChannel(rgbMatch[2]), parseChannel(rgbMatch[3]))
    }

    const oklchMatch = OKLCH_FUNC.exec(trimmed)
    if (oklchMatch !== null) {
        if (parseAlpha(oklchMatch[4]) < 1) return undefined
        const rawL = oklchMatch[1] ?? "0"
        const l = rawL.endsWith("%") ? Number.parseFloat(rawL) / 100 : Number.parseFloat(rawL)
        const c = Number.parseFloat(oklchMatch[2] ?? "0")
        const hRad = (Number.parseFloat(oklchMatch[3] ?? "0") * Math.PI) / 180
        const a = c * Math.cos(hRad)
        const b = c * Math.sin(hRad)
        const lp = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
        const mp = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
        const sp = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
        const r = fromLinear(+4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp)
        const g = fromLinear(-1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp)
        const bl = fromLinear(-0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp)
        return channelsToHex(r, g, bl)
    }

    return undefined
}

/** Result of a WCAG AA contrast check for a tone's foreground on its background. */
export type ToneContrastResult = {
    readonly ratio: number
    readonly passes: boolean
    readonly minimum: number
}

/**
 * Checks WCAG AA text contrast (minimum 4.5:1) for a tone pair (`--<tone>-soft-foreground` on `--<tone>-soft`,
 * or `--<tone>-foreground` on `--<tone>`). Returns `undefined` when either colour cannot be parsed as an opaque colour.
 */
export const checkToneContrast = (background: string, foreground: string): ToneContrastResult | undefined => {
    const bgHex = parseCssColorToHex(background)
    const fgHex = parseCssColorToHex(foreground)
    if (bgHex === undefined || fgHex === undefined) return undefined
    const ratio = contrastRatio(bgHex, fgHex)
    return { ratio, passes: ratio >= BRAND_TEXT_CONTRAST, minimum: BRAND_TEXT_CONTRAST }
}

/**
 * Development only (never in production):
 * 1. Throws `GRAMMAR_TONE_TOKEN_MISSING` if any of the 4 declared tone tokens is missing from the theme.
 * 2. Throws `GRAMMAR_TONE_CONTRAST_LOW` if `--<tone>-soft-foreground` on `--<tone>-soft` (or `--<tone>-foreground`
 *    on `--<tone>`) resolves to an opaque pair below WCAG AA (4.5:1).
 */
export const assertToneDeclared = (element: Element | null, tone: string): void => {
    if (process.env.NODE_ENV === "production" || element === null || typeof getComputedStyle === "undefined") return
    const computed = getComputedStyle(element)
    const resolved = TONE_VARIABLES.map((variable, index) => {
        const value = computed.getPropertyValue(variable).trim()
        if (value === "") {
            throw new Error(`GRAMMAR_TONE_TOKEN_MISSING: tone "${tone}" is declared but the theme does not define --${tone}${TONE_TOKEN_SUFFIXES[index] ?? ""}`)
        }
        return value
    })
    const [base, baseFg, soft, softFg] = resolved
    if (soft !== undefined && softFg !== undefined) {
        const softCheck = checkToneContrast(soft, softFg)
        if (softCheck !== undefined && !softCheck.passes) {
            throw new Error(`GRAMMAR_TONE_CONTRAST_LOW: tone "${tone}" --${tone}-soft-foreground on --${tone}-soft has contrast ${softCheck.ratio.toFixed(2)}:1 (minimum ${BRAND_TEXT_CONTRAST}:1 WCAG AA)`)
        }
    }
    if (base !== undefined && baseFg !== undefined) {
        const baseCheck = checkToneContrast(base, baseFg)
        if (baseCheck !== undefined && !baseCheck.passes) {
            throw new Error(`GRAMMAR_TONE_CONTRAST_LOW: tone "${tone}" --${tone}-foreground on --${tone} has contrast ${baseCheck.ratio.toFixed(2)}:1 (minimum ${BRAND_TEXT_CONTRAST}:1 WCAG AA)`)
        }
    }
}
