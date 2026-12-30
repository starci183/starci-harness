"use client"

import { useEffect } from "react"

const DARK_QUERY = "(prefers-color-scheme: dark)"

/**
 * An app that follows the system's light or dark calls this once, at its root: the class `dark` on the document follows the system, now and when it changes. The mode stays
 * the app's: an app with its own switch does not call it (contexts/grammar/rule/root/root.mode.yaml).
 */
export const useSystemColorScheme = (): void => {
    useEffect(() => {
        const query = window.matchMedia(DARK_QUERY)
        const apply = () => { document.documentElement.classList.toggle("dark", query.matches) }
        apply()
        query.addEventListener("change", apply)
        return () => query.removeEventListener("change", apply)
    }, [])
}
