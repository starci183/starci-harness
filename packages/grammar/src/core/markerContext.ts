"use client"

import { createContext, useContext } from "react"

/** Which marker host wraps a tile: a Stepper step marker, a Timeline entry marker, a StateMark, or none. */
export type MarkerHost = "stepper" | "timeline" | "state" | false

/**
 * Provided by `Stepper`, `Timeline`, and `StateMark` around their marker tile (contexts/grammar/rule/change/prop.fact and contexts/grammar/rule/change/look.home).
 * `IconTile` (and `StatusTile`) read this context, stamp `data-grammar-in-marker` on themselves,
 * and switch their own look in `IconTile`'s own CSS section — never via a `plate` prop or parent CSS.
 */
export const MarkerContext = createContext<MarkerHost>(false)

export const useMarkerHost = (): MarkerHost => useContext(MarkerContext)
