"use client"

import { createContext, useContext, type ReactNode } from "react"
import { useSurfaceHost } from "./surfaceContext.js"

/** True inside an Accordion or Disclosure body where nested block quotes speak at body size. */
export const NestedBlockContext = createContext(false)

/** Nesting depth of `Section` frames (`>= 2` means a Section within a Section). */
export const SectionDepthContext = createContext(0)

export const NestedBlockScope = ({ children }: { readonly children: ReactNode }) => (
    <NestedBlockContext.Provider value={true}>{children}</NestedBlockContext.Provider>
)

export const SectionDepthScope = ({ children }: { readonly children: ReactNode }) => {
    const depth = useContext(SectionDepthContext)
    return <SectionDepthContext.Provider value={depth + 1}>{children}</SectionDepthContext.Provider>
}

/** True when a block `Quote` sits inside an Accordion/Disclosure body, a SurfaceCard, or a nested Section. */
export const useNestedQuote = (): boolean => {
    const inNestedBlock = useContext(NestedBlockContext)
    const sectionDepth = useContext(SectionDepthContext)
    const surfaceHost = useSurfaceHost()
    return inNestedBlock || sectionDepth >= 2 || surfaceHost === "card"
}
