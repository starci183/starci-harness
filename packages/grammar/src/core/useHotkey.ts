"use client"

import { useEffect, useRef } from "react"
import { matchesHotkey, parseHotkey } from "./hotkey.js"

/**
 * One key chord, written as the parts joined by "+": modifiers first (`mod`, `ctrl`, `meta`, `alt`, `shift`), the key last
 * (`mod+o`, `mod+shift+f`, `escape`). `mod` is Command on a Mac and Ctrl everywhere else.
 */
export type HotkeyCombo = string

export type HotkeyOptions = {
    /** Off while false (a palette that is already open). Default true. */
    readonly enabled?: boolean
    /** Fires while a field has focus too. Default true: a chord with a modifier is a command, never typing. */
    readonly inFields?: boolean
}

export type Chord = { readonly key: string; readonly ctrl: boolean; readonly meta: boolean; readonly alt: boolean; readonly shift: boolean }

const isField = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")

/**
 * Binds one key chord on the window for the life of the component: `useHotkey("mod+o", openSwitcher)`. The browser's own action for the
 * chord (Ctrl O opens a file) is prevented. Call it once per chord, in the view that owns the command; the latest handler always runs.
 */
export const useHotkey = (combo: HotkeyCombo, handler: (event: KeyboardEvent) => void, options: HotkeyOptions = {}): void => {
    const latest = useRef(handler)
    useEffect(() => {
        latest.current = handler
    })
    const enabled = options.enabled ?? true
    const inFields = options.inFields ?? true
    useEffect(() => {
        if (!enabled || typeof window === "undefined") return undefined
        const chord = parseHotkey(combo)
        const onKeyDown = (event: KeyboardEvent): void => {
            if (event.defaultPrevented || !matchesHotkey(event, chord)) return
            if (!inFields && isField(event.target)) return
            event.preventDefault()
            latest.current(event)
        }
        window.addEventListener("keydown", onKeyDown)
        return () => window.removeEventListener("keydown", onKeyDown)
    }, [combo, enabled, inFields])
}
