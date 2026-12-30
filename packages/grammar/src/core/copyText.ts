"use client"

import { useEffect, useRef, useState } from "react"

/** The life of a small copy command: at rest, confirmed for a moment, or refused by the browser. */
export type CopyTextState = "idle" | "copied" | "failed"

const COPIED_MS = 2000

/** The state of a copy command and its press: it writes `text` to the clipboard and says the outcome for about two seconds. */
export const useCopyText = (text: string): readonly [CopyTextState, () => void] => {
    const [state, setState] = useState<CopyTextState>("idle")
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current) }, [])
    const settle = (next: CopyTextState) => {
        setState(next)
        if (timer.current !== null) clearTimeout(timer.current)
        timer.current = setTimeout(() => setState("idle"), COPIED_MS)
    }
    const copy = () => {
        const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard
        if (clipboard === undefined) return settle("failed")
        clipboard.writeText(text).then(() => settle("copied"), () => settle("failed"))
    }
    return [state, copy]
}
