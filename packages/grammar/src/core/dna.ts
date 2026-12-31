/**
 * Stable visual identity shipped by Core Grammar.
 *
 * This is presentation data, not a registry of UI laws. Product rules remain
 * outside the package; consumers use these values to render the same StarCi
 * family without rebuilding its palette, geometry or motion from memory.
 *
 * Core is HeroUI: every colour here and the surface shadow is the value of HeroUI's default theme in that mode, written as HeroUI writes it, but for
 * the brand accent pair of `theme.css` (`check:parity` compares them). `info` and `infoForeground` are Grammar's own pair (`common/tones-info.css`);
 * `accentText` and `accentSoft` are the soft pair's ink and ground, which the tones own. `accent` is the brand FILL (and the focus ring).
 *
 * `grounds` names what a control stands on and what it wears there. `ground` (the desk) and a grey fill inside a sheet: the grey plain button, `quiet`
 * (`--default`, one ink step darker on a grey fill inside white), and the grey field, `field` (`--fill`), neither with a line. `sheet` (white, raised off
 * the desk): every field is white and the plain button clear (HeroUI's outline), both with one line, `line` (`--border`). `fieldEdge` is HeroUI's field border, which is none. `field`
 * is ink over whatever it stands on, so it is written as the mix HeroUI draws.
 */
import { COMMON_SPACING_SCALE } from "../common/spacing.js"
export const STARCI_CORE_DNA = Object.freeze({
    id: "core",
    version: 1,
    paths: Object.freeze(["common/", "core/"]),
    vendor: Object.freeze({ name: "heroui", parity: "strict" }),
    arrangement: Object.freeze({
        indicatorSide: Object.freeze({
            default: "vendor",
            "Dropdown.ItemIndicator": Object.freeze({ default: "start", submenu: "end" }),
            "ListBox.ItemIndicator": "end",
            "Select.Indicator": "end",
        }),
        separators: "between-sections",
        iconSize: Object.freeze({
            default: "vendor",
            "Dropdown.Item:leading-glyph-size": "20px",
            "Switch.Icon:glyph-size": Object.freeze({ md: "16px", lg: "20px", control: "20px" }),
        }),
        density: "vendor",
    }),
    collectionItem: Object.freeze({
        descriptionLines: 1,
        unreadWeight: 600,
    }),
    /**
     * The avatar's solid backgrounds: Grammar's own theme tones (`theme.css`) as the hex each resolves to, because the generated avatar is an SVG in an
     * `<img>` and cannot read a CSS variable. `token` and `mode` name the theme token; a spec checks every hex against `theme.css` and its contrast.
     */
    avatar: Object.freeze({
        palette: Object.freeze([
            Object.freeze({ token: "--accent", mode: "light", hex: "#7547ff" }),
            Object.freeze({ token: "--success", mode: "light", hex: "#00aa65" }),
            Object.freeze({ token: "--warning", mode: "light", hex: "#c28a00" }),
            Object.freeze({ token: "--danger", mode: "light", hex: "#cb3000" }),
            Object.freeze({ token: "--success", mode: "dark", hex: "#00cc84" }),
            Object.freeze({ token: "--warning", mode: "dark", hex: "#e9bf4b" }),
            Object.freeze({ token: "--danger", mode: "dark", hex: "#f4714c" }),
            Object.freeze({ token: "--foreground", mode: "light", hex: "#191818" }),
        ] as const),
        /** The letter inks: white on a dark tone, the light theme's foreground on a light one (identity.ts avatarInk picks per tone). */
        inks: Object.freeze({ light: "#ffffff", dark: "#191818" } as const),
    }),
    color: Object.freeze({
        accent: "#7547ff",
        accentForeground: "oklch(100% 0 0)",
        focus: "#7547ff",
        light: Object.freeze({
            canvas: "oklch(0.9702 0 0)",
            surface: "oklch(100% 0 0)",
            surfaceSecondary: "oklch(0.9524 0.0013 286.37)",
            surfaceTertiary: "oklch(0.9373 0.0013 286.37)",
            foreground: "oklch(0.2103 0.0059 285.89)",
            muted: "oklch(0.5517 0.0138 285.94)",
            border: "oklch(90% 0.004 286.32)",
            separator: "oklch(92% 0.004 286.32)",
            success: "oklch(0.7329 0.1935 150.81)",
            successForeground: "oklch(0.2103 0.0059 285.89)",
            warning: "oklch(0.7819 0.1585 72.33)",
            warningForeground: "oklch(0.2103 0.0059 285.89)",
            danger: "oklch(0.6532 0.2328 25.74)",
            dangerForeground: "oklch(0.9911 0 0)",
            /** Grammar's own built-in info pair (common/tones-info.css, 0.55.0): HeroUI ships none. */
            info: "oklch(54% 0.18 255)",
            infoForeground: "oklch(99.11% 0 0)",
            accentText: "#6a3cf2",
            accentSoft: "oklch(95.5% 0.03 287)",
        }),
        dark: Object.freeze({
            canvas: "oklch(12% 0.005 285.823)",
            surface: "oklch(0.2103 0.0059 285.89)",
            surfaceSecondary: "oklch(0.257 0.0037 286.14)",
            surfaceTertiary: "oklch(0.2721 0.0024 247.91)",
            foreground: "oklch(0.9911 0 0)",
            muted: "oklch(70.5% 0.015 286.067)",
            border: "oklch(28% 0.006 286.033)",
            separator: "oklch(25% 0.006 286.033)",
            success: "oklch(0.7329 0.1935 150.81)",
            successForeground: "oklch(0.2103 0.0059 285.89)",
            warning: "oklch(0.8203 0.1388 76.34)",
            warningForeground: "oklch(0.2103 0.0059 285.89)",
            danger: "oklch(0.594 0.1967 24.63)",
            dangerForeground: "oklch(0.9911 0 0)",
            info: "oklch(72% 0.15 250)",
            infoForeground: "oklch(21.03% 0.0059 250)",
            accentText: "#a48bff",
            accentSoft: "oklch(30% 0.07 287)",
        }),
    }),
    grounds: Object.freeze({
        light: Object.freeze({
            ground: "oklch(0.9702 0 0)",
            sheet: "oklch(100% 0 0)",
            field: "color-mix(in oklab, var(--foreground) 4.5%, transparent)",
            fieldEdge: "transparent",
            line: "oklch(90% 0.004 286.32)",
            quiet: "oklch(94% 0.001 286.375)",
        }),
        dark: Object.freeze({
            ground: "oklch(12% 0.005 285.823)",
            sheet: "oklch(0.2103 0.0059 285.89)",
            field: "color-mix(in oklab, var(--foreground) 9%, transparent)",
            fieldEdge: "transparent",
            line: "oklch(28% 0.006 286.033)",
            quiet: "oklch(27.4% 0.006 286.033)",
        }),
    }),
    geometry: Object.freeze({
        pageMeasure: "80rem",
        readingMeasure: "72ch",
    }),
    rhythm: Object.freeze({
        inlineGap: "0.5rem",
        rowGap: "0.75rem",
        sectionGap: "1rem",
        regionGap: "1.5rem",
        pageInset: "clamp(1rem, 3vw, 2rem)",
    }),
    elevation: Object.freeze({
        surface: "0 0 0 1px rgba(0, 0, 0, 0.04), 0 1px 2px 0 rgba(0, 0, 0, 0.04)",
        surfaceDark: "0 0 0 1px rgba(255, 255, 255, 0.14), 0 1px 2px 0 rgba(0, 0, 0, 0.4)",
        surfaceLayers: Object.freeze({
            top: "shadow without border",
            nested: "soft fill without shadow or border",
        }),
    }),
    motion: Object.freeze({
        duration: "180ms",
        easing: "cubic-bezier(0.2, 0, 0, 1)",
    }),
} as const)

/** The family spacing scale is Common's (common/spacing.ts): the family does not re-space. */
export const STARCI_CORE_SPACING_SCALE = COMMON_SPACING_SCALE

export type StarCiCoreSpacingStep = keyof typeof STARCI_CORE_SPACING_SCALE
export type StarCiCoreSpacingValue = (typeof STARCI_CORE_SPACING_SCALE)[StarCiCoreSpacingStep]

/**
 * Sticky-band geometry the package PUBLISHES rather than expects.
 *
 * These are not theme tokens and they are not theme tokens: a
 * theme token has one default the family always defines, while each of these is either derived from
 * what is actually on the page or supplied by a host that wants to override that. A consumer reads
 * them; only `railOffset` is meant to be written.
 *
 * - `bandOffset` - where the sticky band stack stops. Defined only while a sticky
 *   `TopBar` is present, so `var(--starci-core-band-offset, X)` keeps
 *   falling back to a page's own X when there is no band. A page pins to it with
 *   `top: var(--starci-core-band-offset)` and bounds itself with
 *   `max-height: calc(100dvh - var(--starci-core-band-offset))`.
 * - `bandHeight` - the navigation band alone: 4rem plus its separator, plus the md control height when a
 *   `subnavigation` layer is stacked on it.
 * - `railOffset` - the host override. Unset, it reads the published band.
 */
export const STARCI_CORE_BAND_TOKEN_NAMES = Object.freeze({
    bandOffset: "--starci-core-band-offset",
    bandHeight: "--starci-core-band-height",
    railOffset: "--starci-core-rail-offset",
} as const)

export type StarCiCoreBandTokenName = (typeof STARCI_CORE_BAND_TOKEN_NAMES)[keyof typeof STARCI_CORE_BAND_TOKEN_NAMES]

export type StarCiCoreDna = typeof STARCI_CORE_DNA

