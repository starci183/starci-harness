"use client"

import { useEffect, useRef } from "react"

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

type Chord = { readonly key: string; readonly ctrl: boolean; readonly meta: boolean; readonly alt: boolean; readonly shift: boolean }

const isMac = (): boolean => typeof navigator !== "undefined" && /mac|iphone|ipad/iu.test(navigator.platform || navigator.userAgent)

/** The chord a combo names, `mod` resolved for this platform. */
export const parseHotkey = (combo: HotkeyCombo, mac: boolean = isMac()): Chord => {
    const parts = combo.toLowerCase().split("+").map((part) => part.trim()).filter((part) => part !== "")
    const key = parts.at(-1) ?? ""
    const mods = new Set(parts.slice(0, -1))
    return {
        key,
        ctrl: mods.has("ctrl") || (mods.has("mod") && !mac),
        meta: mods.has("meta") || mods.has("cmd") || (mods.has("mod") && mac),
        alt: mods.has("alt") || mods.has("option"),
        shift: mods.has("shift"),
    }
}

/** True when the key event is the chord: the same key (read from the physical key for a letter or digit, so a keyboard layout or an input method does not change it) and exactly its modifiers. */
export const matchesHotkey = (event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">, chord: Chord): boolean => {
    if (event.ctrlKey !== chord.ctrl || event.metaKey !== chord.meta || event.altKey !== chord.alt || event.shiftKey !== chord.shift) return false
    const key = event.key.toLowerCase()
    if (key === chord.key) return true
    if (chord.key.length === 1 && /[a-z]/u.test(chord.key)) return event.code === `Key${chord.key.toUpperCase()}`
    if (chord.key.length === 1 && /[0-9]/u.test(chord.key)) return event.code === `Digit${chord.key}`
    return false
}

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
