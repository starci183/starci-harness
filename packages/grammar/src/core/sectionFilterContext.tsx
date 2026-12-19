"use client"

import { createContext, useContext } from "react"

/**
 * Context provided by `Section`'s `FilterRow` so controls inside it (such as `Select`)
 * self-stamp `data-grammar-in-section-filter="true"` and own their filter-row typography
 * in their own CSS section (Law 7, A11-06).
 */
export const SectionFilterContext = createContext(false)

export const useInSectionFilter = (): boolean => useContext(SectionFilterContext)
