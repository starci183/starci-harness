/** A page for the specs: what the entry reads of a browser, and the requests it makes. */
export interface SpecPage {
    readonly requests: { readonly url: string; readonly init: RequestInit }[]
    fire(name: string, event?: object): void
    hide(): void
}

type Listener = (event: object) => void

/** Puts the few globals of a browser in place that the entry touches. */
export const openPage = (pathname: string): SpecPage => {
    const listeners = new Map<string, Listener[]>()
    const requests: { readonly url: string; readonly init: RequestInit }[] = []
    const on = (name: string, listener: Listener): void => { listeners.set(name, [...(listeners.get(name) ?? []), listener]) }
    const fire = (name: string, event: object = {}): void => { for (const listener of listeners.get(name) ?? []) listener(event) }
    const page = { readyState: "loading", visibilityState: "visible", addEventListener: on, prerendering: false }
    const put = (name: string, value: unknown): void => { Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }) }
    put("window", globalThis)
    put("document", page)
    put("location", { pathname })
    put("addEventListener", on)
    put("fetch", (url: string, init: RequestInit) => {
        requests.push({ url, init })
        return Promise.resolve(new Response("{}", { status: 200 }))
    })
    return {
        requests,
        fire: (name, event) => {
            if (name === "load") page.readyState = "complete"
            fire(name, event)
        },
        hide: () => {
            page.visibilityState = "hidden"
            fire("visibilitychange")
        },
    }
}
