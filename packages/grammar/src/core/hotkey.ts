import type { HotkeyCombo, Chord } from "./useHotkey.js"

// How a key chord is written and matched: plain values, which a server component can read too.

export const isMac = (): boolean => typeof navigator !== "undefined" && /mac|iphone|ipad/iu.test(navigator.platform || navigator.userAgent)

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
