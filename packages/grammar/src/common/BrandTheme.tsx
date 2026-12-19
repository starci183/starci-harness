"use client"

import { useLayoutEffect, useMemo, type CSSProperties, type ReactNode } from "react"
import { brandThemeVariables, deriveBrandAccent } from "./brand.js"

/** Where a brand applies. */
export type BrandThemeScope = "document" | "subtree"

/** Whether independent `Grid kind="sections"` tracks are parted by a hairline divider. */
export type BrandSectionDividers = "none" | "hairline"

/** How `ScheduleGrid` marks today's column: the brand accent tint (`accent`) or the neutral secondary surface (`surface`). */
export type BrandScheduleToday = "accent" | "surface"

/** Focus ring colour around form fields: the theme's `--focus` token (`focus`) or a soft accent halo (`accent-halo`). */
export type BrandFieldRingTone = "focus" | "accent-halo"

/** Focus ring thickness around form fields: the Grammar default (`default`) or wide (`wide`). */
export type BrandFieldRingWeight = "default" | "wide"

/** Background plate behind secondary controls: tinted secondary surface (`tinted`) or crisp primary surface (`surface`). */
export type BrandControlPlate = "tinted" | "surface"

/** Ground behind `Quote`: tinted secondary surface (`tinted`) or transparent (`transparent`). */
export type BrandQuoteSurface = "tinted" | "transparent"

/** Leading edge of `Quote`: no edge (`none`) or a 2px border rule (`rule`). */
export type BrandQuoteEdge = "none" | "rule"

/** Typed surface and ring preferences a brand configures instead of writing raw `--starci-core-*` CSS hooks. */
export type BrandSurfaceOptions = {
    readonly sectionDividers?: BrandSectionDividers | undefined
    readonly scheduleToday?: BrandScheduleToday | undefined
    readonly fieldRingTone?: BrandFieldRingTone | undefined
    readonly fieldRingWeight?: BrandFieldRingWeight | undefined
    readonly controlPlate?: BrandControlPlate | undefined
    readonly quoteSurface?: BrandQuoteSurface | undefined
    readonly quoteEdge?: BrandQuoteEdge | undefined
}

export type BrandThemeProps = BrandSurfaceOptions & {
    /**
     * The tenant's one accent pick, any `#RGB` or `#RRGGBB`. `null`, `undefined` or a value that is no colour leaves the app's own accent
     * untouched, so a stored null means "the product's default" and moving that default later moves every unbranded tenant.
     */
    readonly accent?: string | null | undefined
    /**
     * `document` (the default): the whole page while this is mounted, the overlays and toasts the vendor portals out of the tree
     * included; the variables sit on `<html>` and leave with the component. Mount ONE per page, around the branded console.
     * `subtree`: only the children, for a live preview beside a form; it draws no box (`display: contents`).
     */
    readonly scope?: BrandThemeScope
    /**
     * `subtree` only: the colour mode of the preview, whatever the page's (`light` or `dark`; it also sets the surface tokens of that mode,
     * since `[data-theme]` selects the family theme). Left out, the preview follows the page.
     */
    readonly mode?: "light" | "dark"
    readonly children?: ReactNode
}

/** The attribute that marks a brand scope; brand.css selects it. */
const BRAND_ATTRIBUTE = "data-grammar-brand"

const SECTION_DIVIDER_VALUE: Readonly<Record<BrandSectionDividers, string>> = {
    none: "0",
    hairline: "var(--grammar-hairline) solid var(--border)",
}

const SCHEDULE_TODAY_VALUE: Readonly<Record<BrandScheduleToday, string>> = {
    accent: "var(--accent-soft)",
    surface: "var(--surface-secondary)",
}

const FIELD_RING_TONE_VALUE: Readonly<Record<BrandFieldRingTone, string>> = {
    focus: "var(--focus)",
    "accent-halo": "color-mix(in oklab, var(--accent) 22%, transparent)",
}

const FIELD_RING_WEIGHT_VALUE: Readonly<Record<BrandFieldRingWeight, string>> = {
    default: "var(--grammar-ring-width)",
    wide: "calc(var(--grammar-ring-width) + var(--grammar-hairline))",
}

const CONTROL_PLATE_VALUE: Readonly<Record<BrandControlPlate, string>> = {
    tinted: "var(--surface-secondary)",
    surface: "var(--surface)",
}

const QUOTE_SURFACE_VALUE: Readonly<Record<BrandQuoteSurface, string>> = {
    tinted: "var(--surface-secondary)",
    transparent: "transparent",
}

const QUOTE_EDGE_VALUE: Readonly<Record<BrandQuoteEdge, string>> = {
    none: "0",
    rule: "var(--grammar-ring-width) solid var(--border)",
}

/** Maps the closed, typed brand surface options to their Grammar theme hooks (undefined when none are set). */
export const brandSurfaceVariables = (options: BrandSurfaceOptions): Readonly<Record<string, string>> | undefined => {
    const vars: Record<string, string> = {}
    if (options.sectionDividers !== undefined) vars["--starci-core-grid-section-divider"] = SECTION_DIVIDER_VALUE[options.sectionDividers]
    if (options.scheduleToday !== undefined) vars["--starci-core-schedule-current"] = SCHEDULE_TODAY_VALUE[options.scheduleToday]
    if (options.fieldRingTone !== undefined) vars["--starci-core-field-ring"] = FIELD_RING_TONE_VALUE[options.fieldRingTone]
    if (options.fieldRingWeight !== undefined) vars["--starci-core-field-ring-width"] = FIELD_RING_WEIGHT_VALUE[options.fieldRingWeight]
    if (options.controlPlate !== undefined) vars["--starci-core-plate"] = CONTROL_PLATE_VALUE[options.controlPlate]
    if (options.quoteSurface !== undefined) vars["--starci-core-quote"] = QUOTE_SURFACE_VALUE[options.quoteSurface]
    if (options.quoteEdge !== undefined) vars["--starci-core-quote-edge"] = QUOTE_EDGE_VALUE[options.quoteEdge]
    return Object.keys(vars).length > 0 ? vars : undefined
}

/**
 * THE SANCTIONED BRAND API (0.64.56, widened in A12). One accent pick in, every accent token out, in light and dark: the primary fill and its readable
 * text, the hover, the soft pair (the current nav item, an accent chip), the focus ring, the current tab's underline and the accent dot,
 * each derived by `deriveBrandAccent` so any colour reads (brand.ts says how). Brand surface/ring hooks are configured through closed typed props
 * (`sectionDividers`, `scheduleToday`, `fieldRingTone`, `fieldRingWeight`, `controlPlate`, `quoteSurface`, `quoteEdge`) so an app never writes
 * raw `--starci-core-*` CSS variables itself; logos and names stay the app's.
 *
 * The document scope writes the variables in a layout effect, so the first paint after mount is already branded; the effect removes
 * exactly what it wrote, so switching tenants or leaving the console returns the app's own theme.
 */
export const BrandTheme = ({
    accent,
    scope = "document",
    mode,
    sectionDividers,
    scheduleToday,
    fieldRingTone,
    fieldRingWeight,
    controlPlate,
    quoteSurface,
    quoteEdge,
    children,
}: BrandThemeProps) => {
    const tokens = useMemo(() => deriveBrandAccent(accent), [accent])
    const accentVars = useMemo(() => tokens === undefined ? undefined : brandThemeVariables(tokens), [tokens])
    const surfaceVars = useMemo(
        () => brandSurfaceVariables({ sectionDividers, scheduleToday, fieldRingTone, fieldRingWeight, controlPlate, quoteSurface, quoteEdge }),
        [sectionDividers, scheduleToday, fieldRingTone, fieldRingWeight, controlPlate, quoteSurface, quoteEdge],
    )
    const variables = useMemo(() => {
        if (accentVars === undefined && surfaceVars === undefined) return undefined
        return { ...accentVars, ...surfaceVars }
    }, [accentVars, surfaceVars])
    const hasBrandAccent = accentVars !== undefined

    useLayoutEffect(() => {
        if (scope !== "document" || variables === undefined || typeof document === "undefined") return undefined
        const root = document.documentElement
        if (hasBrandAccent) root.setAttribute(BRAND_ATTRIBUTE, "document")
        for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
        return () => {
            if (hasBrandAccent) root.removeAttribute(BRAND_ATTRIBUTE)
            for (const name of Object.keys(variables)) root.style.removeProperty(name)
        }
    }, [scope, variables, hasBrandAccent])

    if (scope === "document") return <>{children}</>
    if (variables === undefined) return <>{children}</>
    return (
        <div
            {...(hasBrandAccent ? { [BRAND_ATTRIBUTE]: "subtree" } : {})}
            {...(mode === undefined ? {} : { "data-theme": mode, className: mode })}
            data-component="BrandTheme"
            style={variables as CSSProperties}
        >
            {children}
        </div>
    )
}
