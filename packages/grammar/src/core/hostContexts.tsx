"use client"

import { createContext, useContext } from "react"

/** Provided by Badge so InlineStatus takes the size and the ink of the chip in its own section (edge slots are owned by EdgeSlotContext). */
export type ChipHost = "badge"

export const ChipHostContext = createContext<ChipHost | null>(null)

export const useChipHost = (): ChipHost | null => useContext(ChipHostContext)

/** Provided by ChatFrame and thread containers so EmptyNotice renders its unframed thread box in its own section. */
export const ChatThreadContext = createContext<boolean>(false)

export const useInChatThread = (): boolean => useContext(ChatThreadContext)

/** Provided by a host with a mark of its own for art that does not load (EmptyNotice): an Illustration calls it when its file failed. */
export const IllustrationFailureContext = createContext<(() => void) | null>(null)

export const useIllustrationFailure = (): (() => void) | null => useContext(IllustrationFailureContext)
