"use client"

import { createContext, useContext } from "react"

/** How a ListRow sits inside a Board: a live card in a column, or a lifted ghost outside any column. */
export type BoardCardRole = "card" | "ghost"

/** Internal to frame/composite tiers; not exported from public package entries. */
export const BoardCardContext = createContext<BoardCardRole | null>(null)

/** The Board card role around the calling ListRow, or `null` when rendered in an ordinary list. */
export const useBoardCardRole = (): BoardCardRole | null => useContext(BoardCardContext)
