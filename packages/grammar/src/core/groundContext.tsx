"use client"

import { createContext, useContext } from "react"

/**
 * Whether a child sits on a tinted surface ground (e.g. a SurfaceCard tile with `groundTone`)
 * that publishes `--starci-core-ground-ink`. Internal to frame/leaf tiers; not exported publicly.
 */
export const GroundContext = createContext<boolean>(false)

export const useOnTintedGround = (): boolean => useContext(GroundContext)
