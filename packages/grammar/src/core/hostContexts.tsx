"use client"

import { createContext, useContext } from "react"

/** Provided by Badge (and Graph edge slots) so InlineStatus and Badge size themselves in their own section. */
export type ChipHost = "badge" | "edge"

export const ChipHostContext = createContext<ChipHost | null>(null)

export const useChipHost = (): ChipHost | null => useContext(ChipHostContext)

/** Provided by ChatFrame and thread containers so EmptyNotice renders its unframed thread box in its own section. */
export const ChatThreadContext = createContext<boolean>(false)

export const useInChatThread = (): boolean => useContext(ChatThreadContext)
