"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * The host surface a `Button`, `IconButton`, or `Label` sits inside (A10-02 & A11-04, contributing.md Law 7).
 * Parents provide this context; children read it, stamp their own `data-grammar-*` attribute, and style
 * themselves in their own CSS section so no parent stylesheet reaches into them.
 */
export type GroundHost =
    | { readonly kind: "toast" }
    | { readonly kind: "alert"; readonly isLoading?: boolean }
    | { readonly kind: "band" }
    | { readonly kind: "key"; readonly keyKind: "primary" | "danger" | "plain"; readonly layout: "rows" | "list" }
    | { readonly kind: "tinted" }

export type GroundContextValue = GroundHost | boolean | null

export const GroundContext = createContext<GroundContextValue>(false)

export const useGroundContext = (): GroundHost | null => {
    const value = useContext(GroundContext)
    return typeof value === "boolean" ? null : value
}

export const useOnTintedGround = (): boolean => {
    const value = useContext(GroundContext)
    return value === true || (typeof value === "object" && value !== null && value.kind === "tinted")
}

export const useOnTintedGround = (): boolean => useContext(GroundContext)?.kind === "tinted"

export const GroundScope = ({ value, children }: { readonly value: GroundHost; readonly children: ReactNode }) => (
    <GroundContext.Provider value={value}>{children}</GroundContext.Provider>
)
