"use client"

import { useState } from "react"

/** How an act the reader confirmed ended: it was done, or it was refused and nothing changed. A rejected promise of it is a refusal. */
export type ActOutcome = "done" | "refused"

type ActEnds = { readonly onDone?: () => void; readonly onRefused?: () => void }

/** Waits for the answer of an act: `isRunning` until then, `onDone` only when it says "done"; whatever else comes back is a refusal. */
export const useAct = () => {
    const [isRunning, setIsRunning] = useState(false)
    const run = (answer: Promise<ActOutcome>, { onDone, onRefused }: ActEnds) => {
        setIsRunning(true)
        void answer.catch((): ActOutcome => "refused").then((outcome) => {
            setIsRunning(false)
            if (outcome === "done") onDone?.()
            else onRefused?.()
        })
    }
    return { isRunning, run }
}
