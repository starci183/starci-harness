"use client"

import { createContext, useContext, type ReactNode } from "react"
import { BandInkScope } from "./bandInkContext.js"
import { StandingReset } from "./standingContext.js"

/**
 * What stands around the current content.
 *
 * - `card` is a painted surface a `SurfaceCard` never stands inside (a card in a card is refused).
 * - `overlay` (a `Dialog`, `Drawer` or `Popover`) is a ground a `SurfaceCard` may stand on, as the page and every pane are (full white, 0.64.18:
 *   one white ground); the card draws the same 1px `--border` edge and no shadow there as everywhere (contexts/ui/structure/surface/card-edge.yaml). `pane` is kept in the type
 *   for apps that supply it; no Grammar component supplies it since 0.64.18 (the `Pane surface` it stood for paints nothing).
 * - `chrome` is a bar or a rail; it paints no surface a card could collide with.
 * - `chat` is a chat frame (`Pane content="chat"`) on the one white ground.
 *
 * A field reads no host here: Core's one difference, the grey fill and no shadow on a white host, is CSS (`core/look-fields.css`).
 */
export type SurfaceHost = "card" | "pane" | "overlay" | "chrome" | "chat"

const SurfaceHostContext = createContext<SurfaceHost | null>(null)

/**
 * Supplies the surface host (card, pane, overlay, chrome, chat) to every child, including portalled overlay content; a field never reads it.
 * A surface paints its own ground, so it also resets the band ink (`BandInkScope`): copy on a card that stands on a dark band is the card's ink again.
 */
export const SurfaceNesting = ({ children, host = "chrome" }: { readonly children: ReactNode; readonly host?: SurfaceHost }) => (
    <SurfaceHostContext.Provider value={host}><BandInkScope band={null}>{host === "overlay" ? <StandingReset>{children}</StandingReset> : children}</BandInkScope></SurfaceHostContext.Provider>
)

/** Whether the current composition supplies a Grammar surface content edge and control layer. */
export const useSurfaceNesting = (): boolean => useContext(SurfaceHostContext) !== null

/** The surface that stands around the current content, or `null` on the page. */
export const useSurfaceHost = (): SurfaceHost | null => useContext(SurfaceHostContext)

const REFUSED_HOSTS: ReadonlySet<SurfaceHost> = new Set(["card"])

/** The refusal a card raises when it would stand inside another card (development only). A pane, drawer, dialog or popover hosts cards. */
export const assertNoSurfaceInSurface = (host: SurfaceHost | null): void => {
    if (host === null || !REFUSED_HOSTS.has(host) || process.env.NODE_ENV === "production") return
    throw new Error("SurfaceCard stands inside another SurfaceCard: a card never stands inside a card. A card is one object: put the content in the card's own body, or stand the collection flat in a Section.")
}

/** Whether the surrounding layout (e.g. `Grid kind="featured"`, a featured bento cell, or a recommended peer slot) marks this surface as featured. */
export const FeaturedSurfaceContext = createContext<boolean>(false)

/** Marks the `SurfaceCard` inside it as featured via context (Law 2: no look prop on `SurfaceCard`); renders no wrapper element. */
export const FeaturedSurface = ({ children, isFeatured = true }: { readonly children: ReactNode; readonly isFeatured?: boolean }) => (
    <FeaturedSurfaceContext.Provider value={isFeatured}>{children}</FeaturedSurfaceContext.Provider>
)

/** Whether a `SurfaceCard` sits inside a featured host context. */
export const useIsFeaturedSurface = (): boolean => useContext(FeaturedSurfaceContext)
