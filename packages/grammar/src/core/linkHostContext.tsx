"use client"

import { createContext, useContext } from "react"

/** Where a Link sits so it can own its own typography, ink, underline and hit-area stretching without parent-to-child CSS overrides. */
export type LinkHost =
    | { readonly kind: "row"; readonly isPressable?: boolean }
    | { readonly kind: "footer"; readonly tone: "default" | "muted" }
    | { readonly kind: "footer-legal" }

/** Internal to composite/leaf tiers; not exported from public package entries. */
export const LinkHostContext = createContext<LinkHost | null>(null)

export const useLinkHost = (): LinkHost | null => useContext(LinkHostContext)
