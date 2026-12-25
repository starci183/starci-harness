import eventemitter2 from "eventemitter2"
import type { EventEmitter2 } from "eventemitter2"
import { eachInOrder, isRecord } from "@starci/common"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import { assertValidTopic } from "../events.ts"
import type { DeliveryReport, DomainEventEnvelope, MessageDelivery, MessageSubscription, MessageTransportAdapter, RepeatedEvent } from "../types.ts"
import { failureClassOf, failureTextOf } from "./redelivery.policy.ts"

/** Options for `EventEmitterTransportAdapter`. */
export interface EventEmitterAdapterOptions {
    readonly emitter?: EventEmitter2 | undefined
    readonly wildcard?: boolean | undefined
    readonly maxListeners?: number | undefined
    /** Called for every delivery that failed and every report that could not be taken. */
    readonly onError?: ((error: unknown) => void) | undefined
}

/** One emission: the consumers of the topic run it, and leave how it ended. */
interface Emission {
    readonly envelope: DomainEventEnvelope<Record<string, unknown>>
    /** The one consumer it is for; every other one passes it by. */
    readonly onlyFor: string | undefined
    readonly ends: Promise<ConsumerEnd>[]
}

interface ConsumerEnd {
    readonly report: DeliveryReport
    readonly cause: unknown
}

const toRecordPayload = (payload: unknown): Record<string, unknown> => (isRecord(payload) ? payload : { value: payload })

/** Runs one consumer to its end; it never rejects. */
const runConsumer = async (envelope: Emission["envelope"], consumer: string, handler: (delivery: MessageDelivery) => Promise<void>): Promise<ConsumerEnd> => {
    const state: { settled: "ack" | "drop" | "again" | null } = { settled: null }
    const settle = (settled: "ack" | "drop" | "again"): Promise<void> => {
        state.settled ??= settled
        return Promise.resolve()
    }
    const word = { eventId: envelope.id, consumer }
    const failed = (cause: unknown): ConsumerEnd => ({ report: { ...word, outcome: "failed", failureClass: failureClassOf(cause), reason: failureTextOf(cause) }, cause })
    try {
        await handler({ envelope, ack: () => settle("ack"), nack: (requeue = true) => settle(requeue ? "again" : "drop") })
    } catch (cause) {
        if (state.settled === null || state.settled === "again") return failed(cause)
    }
    if (state.settled === "again") return failed(new Error("the consumer handed the event back"))
    return { report: { ...word, outcome: state.settled === "drop" ? "dropped" : "handled" }, cause: undefined }
}

/**
 * In-process `MessageTransportAdapter` backed by `eventemitter2`. Under a relay each consumer reports how it left an event, and the relay hands a failed one to that consumer again after a
 * pause; an adapter nobody listens to rejects the batch instead.
 */
export class EventEmitterTransportAdapter implements MessageTransportAdapter {
    readonly #emitter: EventEmitter2
    readonly #onError: ((error: unknown) => void) | undefined
    #hear: ((report: DeliveryReport) => Promise<void>) | null = null

    constructor(options: EventEmitterAdapterOptions = {}) {
        this.#onError = options.onError
        this.#emitter =
            options.emitter ??
            new eventemitter2.EventEmitter2({
                wildcard: options.wildcard ?? false,
                maxListeners: options.maxListeners ?? 50,
            })
    }

    connect(): Promise<void> {
        return Promise.resolve()
    }

    close(): Promise<void> {
        this.#emitter.removeAllListeners()
        this.#hear = null
        return Promise.resolve()
    }

    hearReports(_sender: string, hear: (report: DeliveryReport) => Promise<void>): Promise<void> {
        this.#hear = hear
        return Promise.resolve()
    }

    async sendAgain({ envelope, consumer }: RepeatedEvent): Promise<void> {
        await this.#emit(envelope, consumer)
    }

    async publishBatch(envelopes: readonly DomainEventEnvelope[]): Promise<void> {
        const publishedIds: string[] = []
        await eachInOrder(envelopes, async (envelope) => {
            const failure = (await this.#emit(envelope)).find(({ report }) => report.outcome === "failed")
            if (this.#hear === null && failure !== undefined) {
                throw new BusError(BUS_ERROR_CODES.TransportPublishFailed, { params: { topic: envelope.topic }, cause: failure.cause, publishedIds })
            }
            publishedIds.push(envelope.id)
        })
    }

    subscribe(
        topic: string,
        consumerName: string,
        handler: (delivery: MessageDelivery) => Promise<void>,
    ): Promise<MessageSubscription> {
        const validTopic = assertValidTopic(topic)
        if (consumerName.trim().length === 0) {
            return Promise.reject(new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "consumerName" } }))
        }
        const listener = ({ envelope, onlyFor, ends }: Emission): void => {
            if (onlyFor === undefined || onlyFor === consumerName) ends.push(runConsumer(envelope, consumerName, handler))
        }
        this.#emitter.on(validTopic, listener)
        return Promise.resolve({
            unsubscribe: (): Promise<void> => {
                this.#emitter.off(validTopic, listener)
                return Promise.resolve()
            },
        })
    }

    async #emit(envelope: DomainEventEnvelope, onlyFor?: string): Promise<readonly ConsumerEnd[]> {
        const topic = assertValidTopic(envelope.topic)
        const emission: Emission = { envelope: { ...envelope, payload: toRecordPayload(envelope.payload) }, onlyFor, ends: [] }
        this.#emitter.emit(topic, emission)
        const ends = await Promise.all(emission.ends)
        await eachInOrder(ends, async ({ report, cause }) => {
            if (report.outcome === "failed") this.#onError?.(cause)
            try {
                await this.#hear?.(report)
            } catch (error) {
                // The row stays open, so the event comes again and is reported again.
                this.#onError?.(error)
            }
        })
        return ends
    }
}
