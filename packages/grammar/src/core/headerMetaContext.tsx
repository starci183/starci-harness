"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * Set by `PageHeader` and `PaneHeader` around their `meta` slot so `DescriptionList` renders as an inline wrapping
 * strip of labelled facts (`label · value`, optional icon or avatar lead) without taking a look prop.
 */
const HeaderMetaContext = createContext(false)

/** Marks a header `meta` slot so nested `DescriptionList` components adopt the inline header-meta presentation. */
export const HeaderMetaHost = ({ children }: { readonly children: ReactNode }) => (
    <HeaderMetaContext.Provider value={true}>{children}</HeaderMetaContext.Provider>
)

/** True when rendered inside a `PageHeader` or `PaneHeader` `meta` slot. */
export const useInHeaderMeta = (): boolean => useContext(HeaderMetaContext)
