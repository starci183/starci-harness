"use client"

import { createContext, useContext, useEffect } from "react"

export type BubbleHostState = {
    /** True when rendered on an outgoing MessageBubble's brand accent fill. */
    readonly onAccent: boolean
    /** True while the user is picking a reaction on the bubble. */
    readonly isPicking: boolean
}

const DEFAULT_BUBBLE: BubbleHostState = { onAccent: false, isPicking: false }

/** How the family paints the reader's own message: `soft` (Core: the neutral fill, so its content keeps its own colours) or `accent` (the brand fill, its content on it). */
export const OwnMessageFaceContext = createContext<"soft" | "accent">("accent")

/** Internal context provided by `MessageBubble` so children own their on-accent and picking looks. */
export const OutgoingBubbleContext = createContext<BubbleHostState>(DEFAULT_BUBBLE)

export const useOutgoingBubble = (): BubbleHostState => useContext(OutgoingBubbleContext)

type RegisterDrawerChat = () => () => void

/** Internal context provided by `Drawer` so an enclosed `ChatFrame` registers itself without a look prop. */
export const DrawerChatContext = createContext<RegisterDrawerChat | null>(null)

export const useRegisterDrawerChat = (): void => {
    const register = useContext(DrawerChatContext)
    useEffect(() => register?.(), [register])
}
