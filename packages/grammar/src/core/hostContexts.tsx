"use client"

import { createContext, useContext } from "react"

/** Provided by Badge so InlineStatus sizes itself in its own section (edge slots are owned by EdgeSlotContext). */
export type ChipHost = { readonly host: "badge"; readonly tone: string }

export const ChipHostContext = createContext<ChipHost | null>(null)

export const useChipHost = (): ChipHost | null => useContext(ChipHostContext)

/** Provided by ChatFrame and thread containers so EmptyNotice renders its unframed thread box in its own section. */
export const ChatThreadContext = createContext<boolean>(false)

export const useInChatThread = (): boolean => useContext(ChatThreadContext)
