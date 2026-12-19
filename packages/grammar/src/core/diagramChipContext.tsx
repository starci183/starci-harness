"use client"

import { createContext, useContext } from "react"

/**
 * True when an IconTile sits inside a MermaidDiagram node or group header, so IconTile owns its diagram chip
 * geometry in its own CSS section (Law 7) without any look prop.
 */
export const DiagramChipContext = createContext<boolean>(false)

export const useInDiagramChip = (): boolean => useContext(DiagramChipContext)
