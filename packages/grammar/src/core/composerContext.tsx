"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * Whether a control sits inside a framed composer container (such as `AiChat`'s composer box)
 * that owns the outer field border, background and focus ring.
 *
 * `Textarea` reads this context and stamps `data-grammar-in-composer=""` on itself so its own
 * CSS section drops its outer field chrome without adding a look prop or a parent override.
 */
export const ComposerContext = createContext<boolean>(false)

/** Supplies composer-host context to descendants inside a bordered composer box. */
export const ComposerScope = ({ children }: { readonly children: ReactNode }) => (
    <ComposerContext.Provider value={true}>{children}</ComposerContext.Provider>
)

/** Returns `true` when rendered inside a `ComposerScope`. */
export const useInComposer = (): boolean => useContext(ComposerContext)
