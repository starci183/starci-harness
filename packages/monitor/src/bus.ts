import { BUS_CATALOG } from "./metrics/catalog.ts"
import type { MetricsRegistry } from "./metrics/registry.ts"
import type { CaptureJob } from "./jobs.ts"
import type { QuietLog } from "./host.ts"

/** Injection token of the `BusMetrics` a bus reports to. */
export const BUS_METRICS: unique symbol = Symbol.for("@starci/monitor/bus")

/** A delivery of an event to a consumer that ended. */
export interface BusRun {
    readonly event: string
    readonly consumer: string
    /** Handled; failed and will come again; set aside; or ended for good by its consumer. */
    readonly outcome: "done" | "retried" | "parked" | "dropped"
    readonly seconds: number
    readonly correlationId?: string | null | undefined
    readonly cause?: unknown
}

/** How one consumer stands. */
export interface BusConsumerState {
    readonly consumer: string
    /** Not every bus knows it. */
    readonly pending?: number | undefined
    readonly parked: number
}

/** What a bus tells of its events. Nothing here throws. */
export interface BusMetrics {
    /** A delivery ended. */
    settled(run: BusRun): void
    /** Hands over the read of the consumers, once, when they start. */
    state(read: () => Promise<readonly BusConsumerState[]>): void
}

/** Makes the series and the reports of a bus. */
export class MonitorBus implements BusMetrics {
    readonly #registry: MetricsRegistry
    readonly #log: QuietLog
    readonly #capture: CaptureJob

    constructor(registry: MetricsRegistry, log: QuietLog, capture: CaptureJob) {
        this.#registry = registry
        this.#log = log
        this.#capture = capture
    }

    settled({ event, consumer, outcome, correlationId, cause }: BusRun): void {
        this.#log.guard("bus", () => {
            if (outcome === "retried") this.#registry.count(BUS_CATALOG.redelivered.definition.name, { consumer }, 1)
            if (outcome === "parked" && cause !== undefined) this.#capture(cause, { source: "event", name: event, ...(typeof correlationId === "string" ? { correlationId } : {}) })
        })
    }

    state(read: () => Promise<readonly BusConsumerState[]>): void {
        this.#registry.read(BUS_CATALOG.pending.definition.name, async () => (await read()).flatMap(({ consumer, pending }) => (pending === undefined ? [] : [{ labels: { consumer }, value: pending }])))
        this.#registry.read(BUS_CATALOG.parked.definition.name, async () => (await read()).map(({ consumer, parked }) => ({ labels: { consumer }, value: parked })))
    }
}
