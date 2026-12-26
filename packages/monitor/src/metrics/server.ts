import { createServer } from "node:http"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { codeOf, MONITOR_LOG_EVENTS, textOf } from "../host.ts"
import type { MonitorLogger, QuietLog } from "../host.ts"
import type { MetricsRegistry } from "./registry.ts"

/** The one path it answers. */
export const METRICS_PATH = "/metrics"

/** Serves the metrics on a port of their own: nothing public leads there, so it asks for no key. */
export class MetricsServer {
    readonly #registry: MetricsRegistry
    readonly #logger: MonitorLogger
    readonly #log: QuietLog
    #server: Server | undefined

    constructor(registry: MetricsRegistry, logger: MonitorLogger, log: QuietLog) {
        this.#registry = registry
        this.#logger = logger
        this.#log = log
    }

    /** The port it listens on, once it does. */
    get port(): number | undefined {
        const address = this.#server?.address()
        return typeof address === "object" && address !== null ? (address satisfies AddressInfo).port : undefined
    }

    /** Listens. A port that is taken is a line in the log: an app is not kept from starting by its monitor. */
    async start(port: number): Promise<void> {
        const server = createServer((request, response) => {
            if (request.method !== "GET" || (request.url ?? "").split("?", 1)[0] !== METRICS_PATH) {
                response.writeHead(404).end()
                return
            }
            this.#registry.text().then(
                (text) => { response.writeHead(200, { "content-type": this.#registry.contentType }).end(text) },
                (cause: unknown) => {
                    this.#log.warn(MONITOR_LOG_EVENTS.ScrapeFailed, { error: textOf(cause) })
                    response.writeHead(500).end()
                },
            )
        })
        const failure = await new Promise<unknown>((resolve) => {
            server.once("error", resolve)
            server.listen(port, () => { resolve(undefined) })
        })
        if (failure !== undefined) {
            this.#log.warn(MONITOR_LOG_EVENTS.ServerFailed, { port, code: codeOf(failure), error: textOf(failure) })
            return
        }
        server.on("error", () => undefined)
        this.#server = server
        this.#logger.info(MONITOR_LOG_EVENTS.ServerStarted, { port: this.port })
    }

    /** Stops listening, and does not wait for a reader that holds its connection. */
    async stop(): Promise<void> {
        const server = this.#server
        this.#server = undefined
        if (server === undefined) return
        await new Promise<void>((resolve) => {
            server.close(() => { resolve() })
            server.closeAllConnections()
        })
    }
}
