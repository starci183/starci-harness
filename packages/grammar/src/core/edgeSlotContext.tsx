"use client"

import { createContext, useContext } from "react"

/**
 * Context provided by a placement wrapper when a `Badge` or `InlineStatus` straddles a border or wire (A14-02).
 * Components read it and stamp `data-grammar-on-edge="true"` on themselves, owning their opaque surface mask and
 * 1px tone border in their own CSS sections (no look prop, no cross-component CSS override).
 */
export const EdgeSlotContext = createContext(false)

export const useOnEdge = (): boolean => useContext(EdgeSlotContext)
