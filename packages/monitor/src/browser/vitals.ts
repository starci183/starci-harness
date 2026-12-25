import { onCLS } from "web-vitals/onCLS.js"
import { onINP } from "web-vitals/onINP.js"
import { onLCP } from "web-vitals/onLCP.js"
import { pageOf } from "./pages.ts"
import { vitalsBody } from "./vitals.contract.ts"
import type { VitalName, VitalSample } from "./vitals.contract.ts"

/** What the vitals of one page are sent with. */
export interface VitalsOptions {
    readonly web: string
    readonly url: string
    readonly pages: readonly string[]
    /** The path the page was opened with. */
    readonly path: string
}

interface Measured {
    readonly id: string
    readonly value: number
}

/**
 * Measures the page and sends its values once, when the visitor leaves it or looks away: by then they are final. They go to a door of the back end
 * without cookies, address of the page or id of a visitor.
 */
export const startVitals = ({ web, url, pages, path }: VitalsOptions): void => {
    const page = pageOf(path, pages)
    const waiting = new Map<string, VitalSample>()
    const sent = new Set<string>()
    const send = (): void => {
        if (waiting.size === 0) return
        const body = vitalsBody(web, [...waiting.values()])
        for (const id of waiting.keys()) sent.add(id)
        waiting.clear()
        // Text is the one kind of body that asks no other origin for leave first.
        fetch(url, { method: "POST", body, headers: { "content-type": "text/plain" }, mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer", keepalive: true }).catch(() => undefined)
    }
    // The values of the last moment come within the same event, so the sending waits for its end.
    const sendWhenHidden = (): void => { if (document.visibilityState === "hidden") queueMicrotask(send) }
    const note = (name: VitalName, scale: number) => ({ id, value }: Measured): void => {
        if (sent.has(id)) return
        waiting.set(id, { name, web, page, value: Math.round(value * scale * 10_000) / 10_000 })
        sendWhenHidden()
    }
    onLCP(note("lcp", 0.001))
    onINP(note("inp", 0.001))
    onCLS(note("cls", 1))
    document.addEventListener("visibilitychange", sendWhenHidden)
}
