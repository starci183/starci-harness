import { useEffect, useState } from "react"

export interface Route {
    /** The part of the address after `#/shapes/`: a place or a thing (`blocks/CheckoutOrder`), "" for the start of the book. */
    readonly shapes: string
    /** The things the sheet lays side by side, null when it is not open. */
    readonly sheet: readonly string[] | null
}

/** `#/shapes/<kind>s/<Name>` or `#/sheet?things=<Name>,...`: the address is the state, so a thing can be linked and shared. */
export function parseHash(hash: string): Route {
    const [path = "", query = ""] = hash.replace(/^#\/?/u, "").split("?")
    const things = new URLSearchParams(query).get("things") ?? ""
    return {
        sheet: path === "sheet" ? things.split(",").filter((name) => name !== "") : null,
        shapes: path.startsWith("shapes/") ? decodeURIComponent(path.slice("shapes/".length)) : "",
    }
}

export function useRoute(): Route {
    const [route, setRoute] = useState(() => parseHash(window.location.hash))
    useEffect(() => {
        const sync = (): void => { setRoute(parseHash(window.location.hash)) }
        window.addEventListener("hashchange", sync)
        return () => { window.removeEventListener("hashchange", sync) }
    }, [])
    return route
}
