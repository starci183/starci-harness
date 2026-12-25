import { randomInt } from "node:crypto"
import { StringCodec } from "nats"
import { isRecord } from "@starci/common"
import type { FailureClass } from "@starci/nest-kit"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import type { BusMetrics, BusRun, DeliveryReport, DomainEventEnvelope, EventAlerts, MessageDelivery } from "../types.ts"
import { ledgerKey, parseRecord } from "./delivery-ledger.ts"
import type { DeliveryLedger, DeliveryRecord, EventPark } from "./delivery-ledger.ts"
import { failureClassOf, failureTextOf, outagePauseMs, pauseAfter } from "./redelivery.policy.ts"
import type { EventLadder } from "./redelivery.policy.ts"

const codec = StringCodec()

/** How long a delivery waits whose failure could not be written down, in milliseconds, and the spread that keeps the waiting ones from coming back at once. */
const UNRECORDED_WAIT_MS = 5_000
const UNRECORDED_SPREAD_MS = 10_000

/** How long the delivery of an event waits that was set aside and whose alert could not be raised, in milliseconds, and its spread. */
const ALERT_WAIT_MS = 30_000
const ALERT_SPREAD_MS = 30_000

/** Minimal JetStream message contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsMessageLike {
    readonly data: Uint8Array
    /** True when the server handed the message out before. */
    readonly redelivered?: boolean
    /** The durable name of the one consumer a message handed back is for. */
    readonly onlyFor?: string | undefined
    /** How many times the event of a message handed back was handed back, this one included. */
    readonly resumeCount?: number | undefined
    /** Where the relay that sent it hears how its consumers left it. */
    readonly reportTo?: string | undefined
    ack(): void
    nak(millis?: number): void
    term(): void
}

/** What one consumer needs to take its deliveries. */
export interface NatsDeliveryOptions {
    readonly consumer: string
    readonly durable: string
    readonly topic: string
    readonly handler: (delivery: MessageDelivery) => Promise<void>
    readonly ledger: () => Promise<DeliveryLedger>
    readonly ladder: EventLadder
    readonly alerts: EventAlerts
    readonly build: string
    readonly onError: ((error: unknown) => void) | undefined
    /** Sends a report on its way; what becomes of it is not waited for. */
    readonly report: (reportTo: string, report: DeliveryReport) => void
    readonly metrics?: BusMetrics | undefined
}

/** A record and the revision it was read at. */
interface Held {
    readonly record: DeliveryRecord
    readonly revision: number
}

/** How the handler left the delivery. */
type Outcome =
    | { readonly kind: "done" }
    | { readonly kind: "dropped" }
    | { readonly kind: "failed"; readonly cause: unknown }

/** A failed run: what it failed with and how long it took. */
interface Failure {
    readonly cause: unknown
    readonly seconds: number
}

/** Reads the envelope of a message; anything that is no record is refused. */
export const parseEnvelope = (raw: Uint8Array, fallbackTopic: string): DomainEventEnvelope<Record<string, unknown>> => {
    const decoded: unknown = JSON.parse(codec.decode(raw))
    if (!isRecord(decoded)) {
        throw new BusError(BUS_ERROR_CODES.PayloadInvalid, { params: { topic: fallbackTopic } })
    }
    const payload = isRecord(decoded.payload) ? decoded.payload : { value: decoded.payload }
    return {
        id: typeof decoded.id === "string" ? decoded.id : "",
        topic: typeof decoded.topic === "string" ? decoded.topic : fallbackTopic,
        version: typeof decoded.version === "number" ? decoded.version : 1,
        payload,
        dedupeKey: typeof decoded.dedupeKey === "string" ? decoded.dedupeKey : "",
        correlationId: typeof decoded.correlationId === "string" ? decoded.correlationId : "",
        occurredAt: typeof decoded.occurredAt === "string" ? decoded.occurredAt : "",
    }
}

/**
 * Hands the messages of one consumer to its handler, and is the one place that judges a failure. An event that failed comes back after a pause and holds up none behind it. After its last
 * try it is set aside: its record says so and that nobody was told yet in one write, the alert follows, and the message ends only once the alert is out. Whatever breaks in between, the
 * message comes again and finds an event that was set aside and not told. An event that never failed costs the ledger nothing.
 */
export class NatsDelivery {
    readonly #options: NatsDeliveryOptions

    constructor(options: NatsDeliveryOptions) {
        this.#options = options
    }

    /** Takes one message to its end: acknowledged, dropped, or waiting for its next try. It never rejects. */
    async take(msg: NatsMessageLike): Promise<void> {
        let envelope: DomainEventEnvelope<Record<string, unknown>>
        try {
            envelope = parseEnvelope(msg.data, this.#options.topic)
        } catch (error) {
            msg.term()
            this.#options.onError?.(error)
            return
        }
        if (typeof msg.onlyFor === "string" && msg.onlyFor !== this.#options.durable) {
            msg.ack()
            return
        }
        try {
            await this.#deliver(msg, envelope)
        } catch (error) {
            // What could not be written down has not ended, and uses up no try.
            this.#options.onError?.(error)
            msg.nak(UNRECORDED_WAIT_MS + randomInt(UNRECORDED_SPREAD_MS))
        }
    }

    async #deliver(msg: NatsMessageLike, envelope: DomainEventEnvelope<Record<string, unknown>>): Promise<void> {
        const key = ledgerKey(this.#options.durable, envelope.id === "" ? codec.decode(msg.data) : envelope.id)
        const resumeCount = typeof msg.resumeCount === "number" ? msg.resumeCount : 0
        // The count of the server is none of tries: it also counts what a process that stopped still held unread.
        // One that was sent again to this consumer alone may find the event set aside, or be tried already.
        const again = msg.redelivered === true || resumeCount > 0 || typeof msg.onlyFor === "string"
        const held = again ? await this.#begin(msg, key, envelope, resumeCount) : null
        if (again && held === null) return
        const startedAt = performance.now()
        const outcome = await this.#run(msg, envelope)
        const seconds = (performance.now() - startedAt) / 1_000
        if (outcome.kind === "failed") {
            await this.#fail(msg, key, envelope, held, { cause: outcome.cause, seconds })
            return
        }
        this.#measure(envelope, { outcome: outcome.kind, seconds })
        this.#report(msg.reportTo, { eventId: envelope.id, consumer: this.#options.consumer, outcome: outcome.kind === "dropped" ? "dropped" : "handled" })
        if (held !== null) await (await this.#options.ledger()).remove(key).catch((error: unknown) => { this.#options.onError?.(error) })
    }

    /** Counts the start of a delivery that came again before its work runs, so that a process that dies in it has used up a try. Null when the event is not to run. */
    async #begin(msg: NatsMessageLike, key: string, envelope: DomainEventEnvelope<Record<string, unknown>>, resumeCount: number): Promise<Held | null> {
        const before = await this.#read(key)
        const parked = before.record.parked
        if (parked !== null && resumeCount <= before.record.resumeCount) {
            await this.#tell(msg, key, before, parked)
            return null
        }
        const record: DeliveryRecord = parked === null
            ? { ...before.record, tries: before.record.tries + 1, resumeCount: Math.max(before.record.resumeCount, resumeCount) }
            : { ...before.record, tries: 1, outages: 0, resumeCount, parked: null }
        if (record.tries > this.#options.ladder.tries) {
            await this.#park(msg, key, { ...before, record: { ...before.record, reportTo: msg.reportTo } }, envelope, "code",
                { cause: new Error("every try ended with its process, before the event could settle"), seconds: 0 })
            return null
        }
        return { record, revision: await this.#write(key, record, before.revision) }
    }

    async #run(msg: NatsMessageLike, envelope: DomainEventEnvelope<Record<string, unknown>>): Promise<Outcome> {
        const state: { settled: "ack" | "drop" | "again" | null } = { settled: null }
        const delivery: MessageDelivery = {
            envelope,
            ack: (): Promise<void> => {
                if (state.settled === null) {
                    state.settled = "ack"
                    msg.ack()
                }
                return Promise.resolve()
            },
            // A refusal waits for the end of the handler: only what it throws says whether the failure passes by itself.
            nack: (requeue = true): Promise<void> => {
                if (state.settled === null) {
                    state.settled = requeue ? "again" : "drop"
                    if (!requeue) msg.term()
                }
                return Promise.resolve()
            },
        }
        try {
            await this.#options.handler(delivery)
        } catch (cause) {
            this.#options.onError?.(cause)
            if (state.settled === null || state.settled === "again") return { kind: "failed", cause }
        }
        if (state.settled === "again") return { kind: "failed", cause: new Error("the consumer handed the event back") }
        if (state.settled === "drop") return { kind: "dropped" }
        await delivery.ack()
        return { kind: "done" }
    }

    async #fail(msg: NatsMessageLike, key: string, envelope: DomainEventEnvelope<Record<string, unknown>>, begun: Held | null, failure: Failure): Promise<void> {
        const { cause } = failure
        const held = begun ?? (await this.#firstFailure(key))
        if (held.record.parked !== null) {
            await this.#tell(msg, key, held, held.record.parked)
            return
        }
        const { record } = held
        const failureClass = failureClassOf(cause)
        if (failureClass === "transient") {
            const outages = record.outages + 1
            await this.#write(key, { ...record, tries: record.tries - 1, outages }, held.revision)
            msg.nak(outagePauseMs(this.#options.ladder, outages))
            this.#measure(envelope, { outcome: "retried", ...failure })
            return
        }
        const pause = pauseAfter(this.#options.ladder, record.tries)
        if (pause === null) {
            await this.#park(msg, key, { ...held, record: { ...record, reportTo: msg.reportTo } }, envelope, failureClass, failure)
            return
        }
        await this.#write(key, { ...record, outages: 0 }, held.revision)
        msg.nak(pause)
        this.#measure(envelope, { outcome: "retried", ...failure })
    }

    /** The first delivery of a message is not counted before its work, so its record begins with its failure. A second copy of the event may have a record already. */
    async #firstFailure(key: string): Promise<Held> {
        const held = await this.#read(key)
        return held.record.parked === null ? { ...held, record: { ...held.record, tries: held.record.tries + 1 } } : held
    }

    async #park(
        msg: NatsMessageLike,
        key: string,
        held: Held,
        envelope: DomainEventEnvelope<Record<string, unknown>>,
        failureClass: FailureClass,
        failure: Failure,
    ): Promise<void> {
        const parked: EventPark = { failureClass, reason: failureTextOf(failure.cause), build: this.#options.build, parkedAt: new Date().toISOString(), alertedAt: null, envelope }
        const record: DeliveryRecord = { ...held.record, parked }
        const revision = await this.#write(key, record, held.revision)
        this.#measure(envelope, { outcome: "parked", ...failure })
        await this.#tell(msg, key, { record, revision }, parked)
    }

    /** Raises the alert that is still due, writes that it was raised, and only then ends the message. */
    async #tell(msg: NatsMessageLike, key: string, { record, revision }: Held, parked: EventPark): Promise<void> {
        const { envelope, failureClass, reason, build } = parked
        if (parked.alertedAt === null) {
            try {
                await this.#options.alerts.raise({
                    kind: "event-parked",
                    eventId: envelope.id,
                    topic: envelope.topic,
                    consumer: record.consumer,
                    failureClass,
                    reason,
                    correlationId: envelope.correlationId,
                    payload: envelope.payload,
                    attempt: record.tries,
                    resumeCount: record.resumeCount,
                    build,
                    action: "resume",
                })
                await this.#write(key, { ...record, parked: { ...parked, alertedAt: new Date().toISOString() } }, revision)
            } catch (error) {
                this.#options.onError?.(error)
                msg.nak(ALERT_WAIT_MS + randomInt(ALERT_SPREAD_MS))
                return
            }
        }
        msg.term()
        // Said again for every copy that comes: the first report may be lost.
        this.#report(msg.reportTo ?? record.reportTo, { eventId: envelope.id, consumer: record.consumer, outcome: "parked", failureClass, reason, resumeCount: record.resumeCount })
    }

    /** What the metrics do is theirs: a failure of them is reported and changes nothing here. */
    #measure({ topic, correlationId }: DomainEventEnvelope, run: Pick<BusRun, "outcome" | "seconds" | "cause">): void {
        try {
            this.#options.metrics?.settled({ event: topic, consumer: this.#options.consumer, correlationId, ...run })
        } catch (error) {
            this.#options.onError?.(error)
        }
    }

    #report(reportTo: string | undefined, report: DeliveryReport): void {
        if (reportTo !== undefined) this.#options.report(reportTo, report)
    }

    async #read(key: string): Promise<Held> {
        const found = await (await this.#options.ledger()).read(key)
        const none: DeliveryRecord = { consumer: this.#options.consumer, topic: this.#options.topic, tries: 0, outages: 0, resumeCount: 0, parked: null }
        return found === null ? { record: none, revision: 0 } : { record: parseRecord(found.text), revision: found.revision }
    }

    async #write(key: string, record: DeliveryRecord, revision: number): Promise<number> {
        return (await this.#options.ledger()).write(key, JSON.stringify(record), revision)
    }
}
