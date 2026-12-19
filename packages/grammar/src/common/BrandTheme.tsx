"use client"

import { useLayoutEffect, useMemo, type CSSProperties, type ReactNode } from "react"
import { brandThemeVariables, deriveBrandAccent } from "./brand.js"

/** Where a brand applies. */
export type BrandThemeScope = "document" | "subtree"

export type BrandThemeProps = {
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

/**
 * THE SANCTIONED BRAND API (0.64.56). One accent pick in, every accent token out, in light and dark: the primary fill and its readable
 * text, the hover, the soft pair (the current nav item, an accent chip), the focus ring, the current tab's underline and the accent dot,
 * each derived by `deriveBrandAccent` so any colour reads (brand.ts says how). Static per-app palette overrides belong in the app's
 * `theme.css` using public tokens from `GRAMMAR_THEME_CONTRACT`; logos and names stay the app's.
 *
 * The document scope writes the variables in a layout effect, so the first paint after mount is already branded; the effect removes
 * exactly what it wrote, so switching tenants or leaving the console returns the app's own theme.
 */
export const BrandTheme = ({ accent, scope = "document", mode, children }: BrandThemeProps) => {
    const tokens = useMemo(() => deriveBrandAccent(accent), [accent])
    const variables = useMemo(() => tokens === undefined ? undefined : brandThemeVariables(tokens), [tokens])

    useLayoutEffect(() => {
        if (scope !== "document" || variables === undefined || typeof document === "undefined") return undefined
        const root = document.documentElement
        root.setAttribute(BRAND_ATTRIBUTE, "document")
        for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
        return () => {
            root.removeAttribute(BRAND_ATTRIBUTE)
            for (const name of Object.keys(variables)) root.style.removeProperty(name)
        }
    }, [scope, variables])

    if (scope === "document") return <>{children}</>
    if (variables === undefined) return <>{children}</>
    return (
        <div
            {...{ [BRAND_ATTRIBUTE]: "subtree" }}
            {...(mode === undefined ? {} : { "data-theme": mode, className: mode })}
            data-component="BrandTheme"
            style={variables as CSSProperties}
        >
            {children}
        </div>
    )
}
