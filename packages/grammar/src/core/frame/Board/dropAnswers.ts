import type { BoardDropAnswer } from "./index.js"

// The answers a board gives to a drop: plain values, which a server component can read too.

/** The answer that lets a card in. */
export const boardAllow: BoardDropAnswer = { kind: "allow" }

/** The answer that refuses a card, with the reason in the app's words. */
export const boardRefuse = (reason: string): BoardDropAnswer => ({ kind: "refuse", reason })

/** The answer that asks the app to collect `data` (its own name for what is missing: "booking", "lost-reason") before the card moves. */
export const boardNeedsData = (data: string): BoardDropAnswer => ({ kind: "needsData", data })
