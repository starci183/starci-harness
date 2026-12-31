import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common"
import { BUS_ERROR_CODES, BusError } from "./errors.ts"
import { EventFollower, envelopeOf } from "./event-follower.ts"
import type { EventFollowerOptions } from "./event-follower.ts"
import { assertValidConsumers } from "./events.ts"
import type { OwedHandBack } from "./owed-events.ts"
import type { BusMetrics, BusOutboxRow, BusStorePort, MessageTransportAdapter, ParkedEvent } from "./types.ts"

/** Default polling interval in milliseconds for `OutboxRelayService`. */
export const DEFAULT_POLL_INTERVAL_MS = 1_000

/** Default batch size drained per poll cycle by `OutboxRelayService`. */
export const DEFAULT_BATCH_SIZE = 100

/** Configuration options for `OutboxRelayService`. */
export interface OutboxRelayOptions extends Omit<EventFollowerOptions, "onError"> {
    /** The name of the service whose outbox this is, its own among the services on one transport: the consumers report to it. */
    readonly sender: string
    readonly pollIntervalMs?: number | undefined
    readonly batchSize?: number | undefined
    /** Whom to tell how the consumers stand that this outbox owes events. */
    readonly metrics?: BusMetrics | undefined
    /** Called for every relay pass that failed. */
    readonly onError?: ((error: unknown) => void) | undefined
    /** Called for the first pass that failed after one that worked: once per outage. */
    readonly onFailing?: ((error: unknown) => void) | undefined
    /** Called for the first pass that worked after one that failed. */
    readonly onRecovered?: (() => void) | undefined
}

/** Whether a row can be sent: it names who is owed it. */
const namesConsumers = (row: BusOutboxRow): boolean => {
    try {
        assertValidConsumers(row.topic, row.consumers)
        return true
    } catch {
        return false
    }
}

/** The failure of the rows that stay in the outbox because they name no consumer: it names each, for the person who mends or removes it. */
const refusedRows = (rows: readonly BusOutboxRow[]): BusError =>
    new BusError(BUS_ERROR_CODES.NoConsumer, {
        params: { topic: rows[0]?.topic ?? "", eventId: rows.map((row) => row.id).join(",") },
        cause: new Error(
            `${String(rows.length)} outbox row(s) name no consumer and stay pending, while the others are sent: ` +
            `${rows.map((row) => `${row.id} (${row.topic})`).join(", ")}. Write their consumers, or take the rows out.`),
    })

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
    readonly #sender: string
    readonly #follower: EventFollower
    readonly #metrics: BusMetrics | undefined
    readonly #onError: ((error: unknown) => void) | undefined
    readonly #onFailing: ((error: unknown) => void) | undefined
    readonly #onRecovered: (() => void) | undefined
    #failing = false
    /** The rows refused at the last pass, so each new one is told of once and not at every pass. */
    #refused: ReadonlySet<string> = new Set()
    #timer: ReturnType<typeof setInterval> | null = null
    #inFlight: Promise<number> | null = null
    #rerunRequested = false
    #stopped = false

    constructor(store: BusStorePort, adapter: MessageTransportAdapter, options: OutboxRelayOptions) {
        this.#store = store
        this.#adapter = adapter
        this.#pollIntervalMs = assertPositiveInt(options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS, "pollIntervalMs")
        this.#batchSize = assertPositiveInt(options.batchSize ?? DEFAULT_BATCH_SIZE, "batchSize")
        this.#onError = options.onError
        this.#onFailing = options.onFailing
        this.#onRecovered = options.onRecovered
        if (options.sender.trim().length === 0) throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "sender" } })
        if (store.owed === undefined) throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "store.owed" } })
        this.#sender = options.sender
        this.#metrics = options.metrics
        this.#follower = new EventFollower(store.owed, adapter, options)
    }

    async onModuleInit(): Promise<void> {
        this.#stopped = false
        await this.#store.owed?.verify()
        await this.#adapter.connect?.()
        await this.#follower.start(this.#sender)
        this.#showState()
        this.#timer = setInterval(() => {
            this.nudge()
        }, this.#pollIntervalMs)
        this.#timer.unref()
    }

    #showState(): void {
        const { owed } = this.#store
        if (owed === undefined) return
        try {
            this.#metrics?.state(() => owed.state())
        } catch (error) {
            this.#onError?.(error)
        }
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

    /** The events that were set aside, by their consumer or because it was never heard, and nobody handed back yet; the oldest first. */
    async awaitingFix(): Promise<readonly ParkedEvent[]> {
        return (await this.#store.owed?.parked()) ?? []
    }

    /** Hands back, at a person's word, what was set aside: one event, for one consumer or each that set it aside, or everything one consumer is owed. Answers how many it were. */
    async resume(which: Exclude<OwedHandBack, { readonly build: string }>): Promise<number> {
        const handed = (await this.#store.owed?.handBack(which)) ?? 0
        this.nudge()
        return handed
    }

    /** Wakes the relay immediately (typically called after committing a transaction that wrote to the outbox). */
    nudge(): void {
        if (this.#stopped) return
        void this.drainOnce().then(() => {
            this.#refused = new Set()
            this.#recovered()
        }, (error: unknown) => {
            this.#onError?.(error)
            if (error instanceof BusError && error.code === BUS_ERROR_CODES.NoConsumer) {
                this.#tellRefused(error)
                return
            }
            if (this.#failing) return
            this.#failing = true
            this.#onFailing?.(error)
        })
    }

    #recovered(): void {
        if (!this.#failing) return
        this.#failing = false
        this.#onRecovered?.()
    }

    /** A pass that only refused rows worked for every other one: it is no outage, and must not hide the next. */
    #tellRefused(error: BusError): void {
        this.#recovered()
        const ids = String(error.params.eventId).split(",")
        const fresh = ids.some((id) => !this.#refused.has(id))
        this.#refused = new Set(ids)
        if (fresh) this.#onFailing?.(error)
    }

    /** Drains one batch of pending outbox rows, publishes them via the transport adapter, and marks them sent; then sends again what a consumer is still owed. */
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
        const { rows, refused } = await this.#readBatch()
        const sent = await this.#send(rows)
        await this.#follower.look(this.#batchSize)
        // thrown last: the rows beside them are sent and followed first
        if (refused.length > 0) throw refusedRows(refused)
        return sent
    }

    /** The next rows to send and those that cannot be. A refused row stays pending among the oldest, so the read reaches past them. */
    async #readBatch(): Promise<{ readonly rows: readonly BusOutboxRow[]; readonly refused: readonly BusOutboxRow[] }> {
        let limit = this.#batchSize
        for (;;) {
            const pending = await this.#store.readPending(limit)
            const rows = pending.filter(namesConsumers)
            const refused = pending.filter((row) => !namesConsumers(row))
            if (pending.length < limit || rows.length >= this.#batchSize) return { rows: rows.slice(0, this.#batchSize), refused }
            limit = this.#batchSize + refused.length
        }
    }

    async #send(rows: readonly BusOutboxRow[]): Promise<number> {
        if (rows.length === 0) {
            return 0
        }

        await this.#follower.open(rows)
        try {
            await this.#adapter.publishBatch(rows.map(envelopeOf))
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
