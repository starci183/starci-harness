"use client"

import { createContext } from "react"

/** What a filter strip already says about the stage it has chosen: the tab's name and, when it draws one, its count. */
export type SaidStage = { readonly label: string; readonly count: number | undefined }

/**
 * Provided by `Board` around its `filter` row. A `Tabs kind="filter"` in it reports the tab it has selected (`null` when it leaves), so a Board that shows one column
 * knows the strip above already names that stage and draws no second head. No app prop: the strip and the column answer for themselves.
 */
export const BoardStageNameContext = createContext<((stripId: string, said: SaidStage | null) => void) | null>(null)
