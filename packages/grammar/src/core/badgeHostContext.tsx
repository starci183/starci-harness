"use client"

import { createContext, useContext } from "react"

/** Where a Badge sits so it can own its own host-specific sizing/wrapping (e.g. inside AgentName or TopBar brand). */
export type BadgeHost = "agent-name" | "top-bar-brand"

/** Internal to leaf tier; not exported from public package entries. */
export const BadgeHostContext = createContext<BadgeHost | null>(null)

export const useBadgeHost = (): BadgeHost | null => useContext(BadgeHostContext)
