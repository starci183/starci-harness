"use client"

import { createContext, useContext, type ReactNode } from "react"
import { staticsUrl } from "./statics.js"

/**
 * Statics: the app's static assets (illustrations, empty-state art, seed images and videos) are addressed by a key,
 * `illustrations/empty/customers.png`, and served from one base URL (an object-storage mirror, a CDN path, a folder of
 * the app). `Image`, `Video` and `Illustration` take that key as `staticsKey` and resolve it through the nearest
 * `StaticsProvider`, so a component names the asset and never the host that serves it; a plain `src` stays for a URL
 * that is already resolved.
 */

const StaticsContext = createContext<string | null>(null)

/** Tells every `Image`, `Video` and `Illustration` inside where the statics are served from. Nests: the innermost wins. */
export const StaticsProvider = ({ baseUrl, children }: { readonly baseUrl: string; readonly children: ReactNode }) => (
    <StaticsContext.Provider value={baseUrl}>{children}</StaticsContext.Provider>
)

/** The resolver of the nearest provider: a key to its URL, or `null` when there is no provider or the key is malformed. */
export const useStaticsResolver = (): ((key: string) => string | null) => {
    const baseUrl = useContext(StaticsContext)
    return (key) => (baseUrl === null ? null : staticsUrl(baseUrl, key))
}
