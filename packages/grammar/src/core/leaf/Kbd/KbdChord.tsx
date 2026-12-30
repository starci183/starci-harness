"use client"

import { useSyncExternalStore } from "react"
import { Kbd as HeroKbd } from "@heroui/react"
import { isMac } from "../../hotkey.js"
import { KBD_NAMED_KEYS } from "./keys.js"

type NamedKey = (typeof KBD_NAMED_KEYS)[number]

const namedKeys: ReadonlySet<string> = new Set(KBD_NAMED_KEYS)
const isNamedKey = (key: string): key is NamedKey => namedKeys.has(key)

/** What a keyboard that is not a Mac's prints on its named keys; the arrows are signs on both. */
const PRINTED: Readonly<Record<Exclude<NamedKey, "up" | "right" | "down" | "left">, string>> = {
    command: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt", option: "Alt", win: "Win", fn: "Fn", enter: "Enter", delete: "Del", escape: "Esc", tab: "Tab",
    capslock: "Caps Lock", pageup: "Page Up", pagedown: "Page Down", home: "Home", end: "End", help: "Help", space: "Space",
}

const isArrow = (key: NamedKey): key is "up" | "right" | "down" | "left" => key === "up" || key === "right" || key === "down" || key === "left"

const never = () => () => undefined

/** The keys of a chord as the reader's keyboard prints them. The server and the first paint write the words; a Mac then takes its signs. */
export const KbdChord = ({ keys }: { readonly keys: readonly string[] }) => {
    const onMac = useSyncExternalStore(never, () => isMac(), () => false)
    return keys.map((key, index) => !isNamedKey(key)
        ? <HeroKbd.Content key={`${key}-${String(index)}`}>{key}</HeroKbd.Content>
        : onMac || isArrow(key)
            ? <HeroKbd.Abbr key={`${key}-${String(index)}`} keyValue={key} />
            : <HeroKbd.Content key={`${key}-${String(index)}`}>{PRINTED[key]}</HeroKbd.Content>)
}
