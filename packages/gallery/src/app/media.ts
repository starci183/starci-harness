import { useEffect, useState } from "react"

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
