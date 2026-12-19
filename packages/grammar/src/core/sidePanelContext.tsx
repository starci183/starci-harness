"use client"

import { createContext, useContext } from "react"

/**
 * Context provided by `SidePanel`'s body so `ListRow` self-stamps `data-grammar-in-side-panel="true"`
 * and owns its rounded item corner in `ListRow`'s own CSS section (Law 7, A11-06-FINAL3).
 */
export const SidePanelContext = createContext(false)

export const useInSidePanel = (): boolean => useContext(SidePanelContext)
