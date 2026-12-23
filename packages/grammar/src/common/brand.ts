/*
 * THE BRAND ACCENT (0.64.56, owner 2026-12-03: "workspace có chỉnh màu, brand logo, chỉnh theme"; "màu chính dùng input color của heroui nữa
 * nhé thích màu gì thì màu").
 *
 * An app may let a tenant pick ONE accent colour, any colour. The Grammar alone turns that one hex into every accent token it paints with,
 * in light AND dark mode, so no app ever writes a Grammar or HeroUI variable itself. This file is the pure part: colour maths (sRGB,
 * WCAG relative luminance, OKLab mixing), the readable foreground, and the derived tokens. `BrandTheme` (BrandTheme.tsx) applies them;
 * `brand.css` maps them onto the accent tokens.
 *
 * Any colour is accepted. Readability is derived, never refused:
 * - the text on an accent fill is white or the near-black ink, whichever has the higher WCAG contrast on it;
 * - a LINE in the accent (the focus ring, the current tab's underline) must stand at 3:1 on the page ground (WCAG 1.4.11), so a very
 *   light pick is darkened for its lines on the light ground and a very dark pick is lightened on the dark ground (the fill itself keeps
 *   the brand on the light ground; on the dark ground the fill is the lightened colour too, or a black button would vanish);
 * - the soft pair (the current nav item's ground and words, an accent chip) is mixed from that line colour exactly as tones-soft.css
 *   mixes every tone, then its words are pushed toward the ink until they read at 4.5:1 on their ground.
 * The pure helpers are exported so a server or a form can explain a pick (`accentContrastOf`) without rendering anything.
 */

/** A colour as red, green and blue channels in 0..1 (gamma-encoded sRGB). */
type Rgb = { readonly r: number; readonly g: number; readonly b: number }

/** A colour in OKLab (L in 0..1). */
type Oklab = { readonly l: number; readonly a: number; readonly b: number }

/** WCAG AA for text (1.4.3) and for a non-text mark such as a ring or an underline (1.4.11). */
export const BRAND_TEXT_CONTRAST = 4.5
export const BRAND_LINE_CONTRAST = 3

/** The mix weights of the soft pair, the same as tones-soft.css for light and dark. */
const LIGHT_SOFT = { ground: 0.14, hover: 0.22, words: 0.42, dot: 0.85 } as const
const DARK_SOFT = { ground: 0.24, hover: 0.32, words: 0.38, dot: 1 } as const
/** The soft ground of a pick too pale for a line on white: the pick itself, washed toward the paper. */
const LIGHT_PALE = { ground: 0.6, hover: 0.85 } as const

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * Reads a brand colour typed by a person or stored by an app: `#RGB` or `#RRGGBB`, with or without the `#`, any case.
 * Returns the canonical `#RRGGBB` in capitals, or `undefined` for anything else (a name, rgb(), an alpha channel).
 */
export const parseBrandHex = (value: string | null | undefined): string | undefined => {
    const match = HEX.exec((value ?? "").trim())
    if (match === null) return undefined
    const digits = match[1] ?? ""
    const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits
    return `#${full.toUpperCase()}`
}

/** True when `value` is a colour `parseBrandHex` accepts. */
export const isBrandHex = (value: string | null | undefined): boolean => parseBrandHex(value) !== undefined

/** Clamps a channel into 0..1. */
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/** `#RRGGBB` to channels; the caller has already canonicalised it. */
const hexToRgb = (hex: string): Rgb => {
    const canonical = parseBrandHex(hex)
    if (canonical === undefined) return { r: 0, g: 0, b: 0 }
    const channel = (start: number) => Number.parseInt(canonical.slice(start, start + 2), 16) / 255
    return { r: channel(1), g: channel(3), b: channel(5) }
}

/** Channels to `#RRGGBB`, clamped into the sRGB gamut. */
const rgbToHex = ({ r, g, b }: Rgb): string =>
    `#${[r, g, b].map((channel) => Math.round(clamp01(channel) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`

/** A neutral grey from one byte (0 black, 255 white): the anchors below are numbers, never colour literals. */
const grey = (byte: number): string => rgbToHex({ r: byte / 255, g: byte / 255, b: byte / 255 })

/** The light page ground: the Core surface, white. */
const LIGHT_GROUND = grey(255)
/** The near-black ink of the light ramp (`--grammar-soft-ink`, oklch 20%), also the dark text on a light accent. */
const LIGHT_INK = grey(22)
/** The dark page ground (Core's dark `--surface`, oklch 21%). */
const DARK_GROUND = grey(24)
/** The dark ramp's paper and ink anchors (`--grammar-soft-paper` oklch 20%, `--grammar-soft-ink` oklch 97%). */
const DARK_PAPER = grey(22)
const DARK_INK = grey(245)
/** The colour of a picker with nothing to show: black. */
export const BRAND_FALLBACK = grey(0)

/** sRGB transfer: gamma-encoded to linear light. */
const toLinear = (channel: number): number => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
/** sRGB transfer: linear light to gamma-encoded. */
const fromLinear = (channel: number): number => channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055

/** WCAG 2 relative luminance of a colour. */
export const relativeLuminance = (hex: string): number => {
    const { r, g, b } = hexToRgb(hex)
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

/** WCAG 2 contrast ratio of two colours, 1 to 21, whichever is lighter. */
export const contrastRatio = (first: string, second: string): number => {
    const one = relativeLuminance(first)
    const two = relativeLuminance(second)
    return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05)
}

/** sRGB to OKLab (Björn Ottosson's matrices). */
const toOklab = (hex: string): Oklab => {
    const { r, g, b } = hexToRgb(hex)
    const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)]
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    return {
        l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    }
}

/** OKLab to `#RRGGBB`, clipped into the sRGB gamut. */
const fromOklab = ({ l, a, b }: Oklab): string => {
    const lp = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const mp = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const sp = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
    return rgbToHex({
        r: fromLinear(4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp),
        g: fromLinear(-1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp),
        b: fromLinear(-0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp),
    })
}

/**
 * `color-mix(in oklab, <colour> <weight>, <other>)`: `weight` (0..1) of `colour`, the rest of `other`, the mix the CSS of the
 * Grammar uses, so a derived token equals what tones-soft.css would mix from the same inputs.
 */
export const mixOklab = (colour: string, weight: number, other: string): string => {
    const one = toOklab(colour)
    const two = toOklab(other)
    const w = clamp01(weight)
    return fromOklab({ l: one.l * w + two.l * (1 - w), a: one.a * w + two.a * (1 - w), b: one.b * w + two.b * (1 - w) })
}

/**
 * Moves `colour` toward `anchor` by the smallest step (in 1% mixes) that brings it to `ratio` against `ground`; a colour that already
 * reads is returned as it is. Mixing toward the ink or the paper keeps the hue and never leaves the gamut.
 */
const ensureContrast = (colour: string, ground: string, ratio: number, anchor: string): string => {
    for (let step = 0; step <= 100; step += 1) {
        const candidate = step === 0 ? colour : mixOklab(colour, 1 - step / 100, anchor)
        if (contrastRatio(candidate, ground) >= ratio) return candidate
    }
    return anchor
}

/** What a pick reads like: the contrast of white and of the near-black ink on it, and the one the Grammar writes on it. */
export type AccentContrast = {
    /** WCAG contrast of white text on the accent fill. */
    readonly white: number
    /** WCAG contrast of the near-black ink on the accent fill. */
    readonly ink: number
    /** The text colour the Grammar puts on the fill: the higher of the two. */
    readonly foreground: "white" | "ink"
    /** The contrast of that foreground, the one a person sees on a primary button. */
    readonly ratio: number
}

/**
 * The contrast of a pick's button text: white against the near-black ink, the higher winning. An app shows it beside a colour input
 * ("chữ trắng 4.9:1") or a server logs it; it never refuses a colour with it.
 */
export const accentContrastOf = (hex: string): AccentContrast => {
    const white = contrastRatio(hex, LIGHT_GROUND)
    const ink = contrastRatio(hex, LIGHT_INK)
    return white >= ink ? { white, ink, foreground: "white", ratio: white } : { white, ink, foreground: "ink", ratio: ink }
}

/** True when the derived button text reads at WCAG AA (4.5:1) on the pick. Mid greys can fall just short; nothing is refused. */
export const isAccentReadable = (hex: string): boolean => accentContrastOf(hex).ratio >= BRAND_TEXT_CONTRAST

/** The accent tokens of one colour mode, every value a `#RRGGBB`. */
export type BrandModeTokens = {
    /** The fill: a primary button, a selected mark (`--accent`). */
    readonly accent: string
    /** The text and glyphs on the fill (`--accent-foreground`). */
    readonly accentForeground: string
    /** The fill under the pointer (`--accent-hover`, a 90/10 mix away from the words on it, so they never lose contrast). */
    readonly accentHover: string
    /** A line in the accent at 3:1 on the ground: the focus ring and the current tab's underline. */
    readonly line: string
    /** The soft pair's ground, its hover and its words (`--accent-soft*`): the current nav item, an accent chip. */
    readonly soft: string
    readonly softHover: string
    readonly softForeground: string
    /** The dot stop of the accent (`--grammar-dot-accent`). */
    readonly dot: string
}

/** Both modes of one brand accent. */
export type BrandAccentTokens = {
    /** The canonical pick, `#RRGGBB`. */
    readonly hex: string
    readonly light: BrandModeTokens
    readonly dark: BrandModeTokens
}

/** The darker or lighter of the two text colours of a mode that reads best on `fill`. */
const foregroundOn = (fill: string): string => contrastRatio(fill, LIGHT_GROUND) >= contrastRatio(fill, LIGHT_INK) ? LIGHT_GROUND : LIGHT_INK

/** The light mode: the fill is the pick itself; lines and the soft pair come from a colour that reads on white. */
const lightTokens = (hex: string): BrandModeTokens => {
    const accentForeground = foregroundOn(hex)
    const line = ensureContrast(hex, LIGHT_GROUND, BRAND_LINE_CONTRAST, LIGHT_INK)
    // A pick too light for a line on white (a butter, a pastel) is its own visible tint already: its soft ground is the pick itself
    // half-washed, so the current nav item keeps the brand's hue instead of the greyed line colour; the words stay the line's, inked.
    const isPale = line !== hex
    const soft = isPale ? mixOklab(hex, LIGHT_PALE.ground, LIGHT_GROUND) : mixOklab(line, LIGHT_SOFT.ground, LIGHT_GROUND)
    return {
        accent: hex,
        accentForeground,
        accentHover: mixOklab(hex, 0.9, accentForeground === LIGHT_GROUND ? LIGHT_INK : LIGHT_GROUND),
        line,
        soft,
        softHover: isPale ? mixOklab(hex, LIGHT_PALE.hover, LIGHT_GROUND) : mixOklab(line, LIGHT_SOFT.hover, LIGHT_GROUND),
        softForeground: ensureContrast(mixOklab(line, LIGHT_SOFT.words, LIGHT_INK), soft, BRAND_TEXT_CONTRAST, LIGHT_INK),
        dot: mixOklab(line, LIGHT_SOFT.dot, LIGHT_INK),
    }
}

/** The dark mode: a pick too dark for the dark ground is lightened until it stands at 3:1 on it, fill and lines alike. */
const darkTokens = (hex: string): BrandModeTokens => {
    const accent = ensureContrast(hex, DARK_GROUND, BRAND_LINE_CONTRAST, DARK_INK)
    const accentForeground = foregroundOn(accent)
    const soft = mixOklab(accent, DARK_SOFT.ground, DARK_PAPER)
    return {
        accent,
        accentForeground,
        accentHover: mixOklab(accent, 0.9, accentForeground === LIGHT_GROUND ? LIGHT_INK : LIGHT_GROUND),
        line: accent,
        soft,
        softHover: mixOklab(accent, DARK_SOFT.hover, DARK_PAPER),
        softForeground: ensureContrast(mixOklab(accent, DARK_SOFT.words, DARK_INK), soft, BRAND_TEXT_CONTRAST, DARK_INK),
        dot: mixOklab(accent, DARK_SOFT.dot, DARK_INK),
    }
}

/**
 * Every accent token of a brand pick, light and dark. Returns `undefined` for a value that is no colour, so a stored null or a
 * half-typed hex simply leaves the app's own accent in place.
 */
export const deriveBrandAccent = (value: string | null | undefined): BrandAccentTokens | undefined => {
    const hex = parseBrandHex(value)
    return hex === undefined ? undefined : { hex, light: lightTokens(hex), dark: darkTokens(hex) }
}

/** The CSS custom properties `BrandTheme` writes, one per token and mode; brand.css maps them onto the accent tokens. */
export const brandThemeVariables = (tokens: BrandAccentTokens): Readonly<Record<string, string>> => {
    const entries = (mode: "light" | "dark", values: BrandModeTokens) => [
        [`--grammar-brand-${mode}-accent`, values.accent],
        [`--grammar-brand-${mode}-accent-foreground`, values.accentForeground],
        [`--grammar-brand-${mode}-accent-hover`, values.accentHover],
        [`--grammar-brand-${mode}-line`, values.line],
        [`--grammar-brand-${mode}-soft`, values.soft],
        [`--grammar-brand-${mode}-soft-hover`, values.softHover],
        [`--grammar-brand-${mode}-soft-foreground`, values.softForeground],
        [`--grammar-brand-${mode}-dot`, values.dot],
    ] as const
    return Object.fromEntries([...entries("light", tokens.light), ...entries("dark", tokens.dark)])
}
