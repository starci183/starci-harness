"use client"

import { createContext, useContext } from "react"
import type { AvatarClusterSlot } from "./leaf/Avatar/identity.js"

/**
 * Context provided by `AvatarGroup` to every `Avatar` it renders.
 *
 * `Avatar` reads this context and stamps `data-grammar-in-avatar-group` (and its cluster slot when in a `grid`
 * cluster) on itself so `Avatar` owns its own ring, radius, sizing and danger outline in its own CSS section
 * with zero look props (contexts/grammar/rule/change/prop.fact and contexts/grammar/rule/change/look.home).
 */
export type AvatarGroupContextValue =
    | { readonly layout: "row" }
    | { readonly layout: "grid"; readonly slot: AvatarClusterSlot }

export const AvatarGroupContext = createContext<AvatarGroupContextValue | undefined>(undefined)

export const useAvatarGroupContext = (): AvatarGroupContextValue | undefined => useContext(AvatarGroupContext)
