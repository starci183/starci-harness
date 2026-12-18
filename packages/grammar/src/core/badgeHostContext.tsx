"use client"

import { createContext, useContext } from "react"

/** Where a Badge sits so it can own its own host-specific sizing (e.g. compact inline chip inside AgentName). */
export type BadgeHost = "agent-name"

/** Internal to leaf tier; not exported from public package entries. */
export const BadgeHostContext = createContext<BadgeHost | null>(null)

export const useBadgeHost = (): BadgeHost | null => useContext(BadgeHostContext)
