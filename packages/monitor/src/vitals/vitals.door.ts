import type { IncomingMessage, ServerResponse } from "node:http"
import { parseVitals } from "../browser/vitals.contract.ts"
import type { VitalsPages } from "../browser/vitals.contract.ts"
import type { QuietLog } from "../host.ts"
import { CATALOG } from "../metrics/catalog.ts"
import type { MetricsRegistry } from "../metrics/registry.ts"
import type { PartOutcome } from "../ports.ts"

/** Where browsers send their vitals. */
export const VITALS_PATH = "/monitor/vitals"

const MOST_BYTES = 1024
const MOST_A_MINUTE = 300
const MINUTE = 60_000

const SERIES = { lcp: CATALOG.vitalsLcp, inp: CATALOG.vitalsInp, cls: CATALOG.vitalsCls } as const

/** What the door works with. */
export interface VitalsDoorParts {
    readonly registry: MetricsRegistry
    readonly log: QuietLog
    readonly now: () => number
    readonly settled: (outcome: PartOutcome) => void
}

/** Reads at most the bytes a vital needs; undefined when there is more, or the sender went away. */
const bodyOf = (request: IncomingMessage): Promise<string | undefined> =>
    new Promise((resolve) => {
        const chunks: Buffer[] = []
        let size = 0
        request.on("data", (chunk: Buffer) => {
            size += chunk.length
            if (size <= MOST_BYTES) chunks.push(chunk)
            else resolve(undefined)
        })
        request.once("end", () => { resolve(size > MOST_BYTES ? undefined : Buffer.concat(chunks).toString("utf8")) })
        request.once("close", () => { resolve(undefined) })
        request.once("error", () => { resolve(undefined) })
    })

/**
 * The door browsers send their vitals to. Anybody can reach it, so it believes nothing: it answers 204 to whatever comes, reads no cookie, takes 1 KB and 300 a minute, and writes only labels of its closed lists.
 * It answers before every other middleware, so nothing of the app runs for it.
 */
export const vitalsDoor = (pages: VitalsPages, { registry, log, now, settled }: VitalsDoorParts): ((request: IncomingMessage, response: ServerResponse) => void) => {
    let windowAt = Number.NEGATIVE_INFINITY
    let taken = 0
    const admits = (): boolean => {
        if (now() - windowAt >= MINUTE) {
            windowAt = now()
            taken = 0
        }
        taken += 1
        return taken <= MOST_A_MINUTE
    }
    const take = async (request: IncomingMessage): Promise<void> => {
        const text = await bodyOf(request)
        const samples = text === undefined ? [] : parseVitals(text, pages)
        for (const { name, web, page, value } of samples) registry.observe(SERIES[name].definition.name, { web, page }, value)
        settled(samples.length === 0 ? "dropped" : "sent")
    }
    return (request, response) => {
        response.writeHead(204, { "access-control-allow-origin": "*", connection: "close" }).end()
        if (request.method !== "POST" || Number(request.headers["content-length"] ?? 0) > MOST_BYTES || !admits()) {
            request.resume()
            if (request.method === "POST") settled("dropped")
            return
        }
        take(request).catch(() => { log.guard("vitals", () => { settled("failed") }) })
    }
}
