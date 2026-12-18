"use client"

import { createContext, useContext, type ReactNode } from "react"

/**
 * How Page sits in its region. `standard`: the body in the page measure and gutter, a region step above the bottom, clipped
 * at the gutter. `bleed`: an app surface (a chat, a split editor) that fills the region edge to edge: no inline gutter, no
 * block padding, no clip, and the body is the viewport height left below the trail or the band (less any Grammar bottom
 * chrome), so a card or a split in it fills the region. `document`: a long scrolling document (a public site page, a landing): the body takes the
 * height of its content and never clips, so the document scrolls; no gutter, no block padding, and no box of Page's own around a page that has no band.
 */
export type PageChrome = "standard" | "bleed" | "panes" | "document"

const PageChromeContext = createContext<PageChrome>("standard")

/** Provides the enclosing `Page`'s `chrome` fact so `PageHeader` adapts (e.g. omitting the console band on `document` pages without tabs or toolbar). */
export const PageChromeHost = ({ chrome, children }: { readonly chrome: PageChrome; readonly children: ReactNode }) => (
    <PageChromeContext.Provider value={chrome}>{children}</PageChromeContext.Provider>
)

/** Returns the enclosing `Page`'s `chrome` value (defaults to `"standard"`). */
export const usePageChrome = (): PageChrome => useContext(PageChromeContext)
