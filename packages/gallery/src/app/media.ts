import { useEffect, useState } from "react"

/** The width under which the gallery is one column and shows one pane at a time (the same step as the stylesheet's media query). */
export const NARROW_QUERY = "(max-width: 1100px)"

/** The Grammar's phone: below 48rem. */
export const PHONE_QUERY = "(max-width: 47.99rem)"

/** Whether the window answers a media query now. */
export function useMedia(media: string): boolean {
    const [matches, setMatches] = useState(() => window.matchMedia(media).matches)
    useEffect(() => {
        const query = window.matchMedia(media)
        const sync = (): void => {
            setMatches(query.matches)
        }
        sync()
        query.addEventListener("change", sync)
        return () => {
            query.removeEventListener("change", sync)
        }
    }, [media])
    return matches
}

export const useNarrow = (): boolean => useMedia(NARROW_QUERY)
