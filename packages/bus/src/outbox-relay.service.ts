import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common"
import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import type { BusStorePort, DomainEventEnvelope, MessageTransportAdapter } from "./types.ts"

/** Default polling interval in milliseconds for `OutboxRelayService`. */
export const DEFAULT_POLL_INTERVAL_MS = 1_000

/** Default batch size drained per poll cycle by `OutboxRelayService`. */
export const DEFAULT_BATCH_SIZE = 100

/** Configuration options for `OutboxRelayService`. */
export interface OutboxRelayOptions {
    readonly pollIntervalMs?: number | undefined
    readonly batchSize?: number | undefined
    /** Called for every relay pass that failed. */
    readonly onError?: ((error: unknown) => void) | undefined
    /** Called for the first pass that failed after one that worked: once per outage. */
    readonly onFailing?: ((error: unknown) => void) | undefined
    /** Called for the first pass that worked after one that failed. */
    readonly onRecovered?: (() => void) | undefined
}

const assertPositiveInt = (value: number, field: string): number => {
    if (!Number.isSafeInteger(value) || value < 1) {
        throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field, value } })
    }
    return value
}

/** Relays pending outbox rows to the configured `MessageTransportAdapter` on a bounded timer and on post-commit `nudge()`. */
export class OutboxRelayService implements OnModuleInit, OnModuleDestroy {
    readonly #store: BusStorePort
    readonly #adapter: MessageTransportAdapter
    readonly #pollIntervalMs: number
    readonly #batchSize: number
    readonly #onError: ((error: unknown) => void) | undefined
    readonly #onFailing: ((error: unknown) => void) | undefined
    readonly #onRecovered: (() => void) | undefined
    #failing = false
    #timer: ReturnType<typeof setInterval> | null = null
    #inFlight: Promise<number> | null = null
    #rerunRequested = false
    #stopped = false

    constructor(store: BusStorePort, adapter: MessageTransportAdapter, options: OutboxRelayOptions = {}) {
        this.#store = store
        this.#adapter = adapter
        this.#pollIntervalMs = assertPositiveInt(options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS, "pollIntervalMs")
        this.#batchSize = assertPositiveInt(options.batchSize ?? DEFAULT_BATCH_SIZE, "batchSize")
        this.#onError = options.onError
        this.#onFailing = options.onFailing
        this.#onRecovered = options.onRecovered
    }

    async onModuleInit(): Promise<void> {
        this.#stopped = false
        await this.#adapter.connect?.()
        this.#timer = setInterval(() => {
            this.nudge()
        }, this.#pollIntervalMs)
        this.#timer.unref()
    }

    async onModuleDestroy(): Promise<void> {
        this.#stopped = true
        if (this.#timer !== null) {
            clearInterval(this.#timer)
            this.#timer = null
        }
        if (this.#inFlight !== null) {
            await this.#inFlight.catch(() => 0)
        }
        await this.#adapter.close?.()
    }

    /**
     * Resolves while the transport can relay and deliver, else rejects with why. The readiness of a process that relays or consumes registers this service as a
     * required probe; a process that only writes to the outbox (`outboxOnly`) has none, since an outage does not stop it.
     */
    async probe(): Promise<void> {
        await this.#adapter.probe?.()
    }

    /** Wakes the relay immediately (typically called after committing a transaction that wrote to the outbox). */
    nudge(): void {
        if (this.#stopped) return
        void this.drainOnce().then(() => {
            if (!this.#failing) return
            this.#failing = false
            this.#onRecovered?.()
        }, (error: unknown) => {
            this.#onError?.(error)
            if (this.#failing) return
            this.#failing = true
            this.#onFailing?.(error)
        })
    }

    /** Drains one batch of pending outbox rows, publishes them via the transport adapter, and marks them sent. */
    async drainOnce(): Promise<number> {
        if (this.#inFlight !== null) {
            this.#rerunRequested = true
            return this.#inFlight
        }

        const run = this.#executeDrain()
        this.#inFlight = run
        try {
            return await run
        } finally {
            this.#inFlight = null
            if (this.#rerunRequested && !this.#stopped) {
                this.#rerunRequested = false
                this.nudge()
            }
        }
    }

    async #executeDrain(): Promise<number> {
        const rows = await this.#store.readPending(this.#batchSize)
        if (rows.length === 0) {
            return 0
        }

        const envelopes: DomainEventEnvelope[] = rows.map((row) => ({
            id: row.id,
            topic: row.topic,
            version: row.version,
            payload: row.payload,
            dedupeKey: row.dedupeKey,
            correlationId: row.correlationId,
            occurredAt: row.occurredAt,
        }))

        try {
            await this.#adapter.publishBatch(envelopes)
        } catch (error) {
            const confirmedIds = extractPublishedIds(error)
            if (confirmedIds.length > 0) {
                await this.#store.markSent(confirmedIds)
            }
            throw error
        }
        await this.#store.markSent(rows.map((row) => row.id))
        return rows.length
    }
}

const extractPublishedIds = (error: unknown): readonly string[] => {
    if (!(error instanceof BusError)) return []
    return error.publishedIds.filter((item) => item.length > 0)
}
