/// <reference lib="dom" />
import type { BrowserConfigSource, BrowserMonitorConfig, BrowserReport } from "./config.ts"
import type { BrowserCapture } from "./errors.ts"

export type { BrowserConfigSource, BrowserMonitorConfig, BrowserReport } from "./config.ts"

/** So many faults wait while the settings or the sender are not there yet. */
const WAIT_AT_MOST = 10

interface Waiting {
    readonly cause: unknown
    readonly report: Partial<BrowserReport>
    readonly path: string
}

let waiting: Waiting[] | undefined = []
let sender: Promise<BrowserCapture | undefined> | undefined
let read: () => BrowserMonitorConfig | undefined = () => undefined
let started = false

/** Hands over what waits, once the settings are there; without a tracker nothing is kept. */
const handOver = (settled: boolean): void => {
    const config = read()
    if (config === undefined && !settled) return
    if (config?.dsn === undefined) {
        waiting = undefined
        return
    }
    sender ??= import("./errors.ts").then(({ createBrowserCapture }) => createBrowserCapture(config), () => undefined)
    void sender.then((capture) => {
        for (const { cause, report, path } of waiting?.splice(0) ?? []) capture?.(cause, report, path)
    })
}

const take = (cause: unknown, report: Partial<BrowserReport>): void => {
    if (typeof window === "undefined" || waiting === undefined || waiting.length >= WAIT_AT_MOST) return
    waiting.push({ cause, report, path: location.pathname })
    if (started) handOver(document.readyState === "complete")
}

/** Reports a fault the page caught itself: an error screen, a call to the API that failed. Nothing happens on a server or without a tracker. */
export const reportBrowserError = (cause: unknown, report: BrowserReport): void => { take(cause, report) }

/** Runs `work` when the page has loaded and has nothing better to do. */
const later = (work: () => void): void => {
    const idle = (): void => { setTimeout(work, 0) }
    if (document.readyState === "complete") idle()
    else addEventListener("load", idle, { once: true })
}

/**
 * Watches the page: errors nobody caught, and how fast it is. One call in `instrumentation-client.ts`. The code that sends is loaded after the
 * page, and only the parts the settings ask for; a function is read at the first fault or once the page has loaded.
 */
export const startBrowserMonitor = (source: BrowserConfigSource): void => {
    if (typeof window === "undefined" || started) return
    started = true
    read = typeof source === "function" ? source : () => source
    const path = location.pathname
    addEventListener("error", ({ error }: ErrorEvent) => { if (error !== null && error !== undefined) take(error, {}) })
    addEventListener("unhandledrejection", ({ reason }) => { take(reason, {}) })
    later(() => {
        handOver(true)
        const config = read()
        if (config?.vitals === undefined) return
        const { url, pages } = config.vitals
        import("./vitals.ts").then(({ startVitals }) => { startVitals({ web: config.web, url, pages, path }) }, () => undefined)
    })
}
