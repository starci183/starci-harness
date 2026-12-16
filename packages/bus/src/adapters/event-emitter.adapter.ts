import eventemitter2 from "eventemitter2"
import type { EventEmitter2 } from "eventemitter2"
import { isRecord } from "@starci/common"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import { assertValidTopic } from "../events.ts"
import type { DomainEventEnvelope, MessageDelivery, MessageSubscription, MessageTransportAdapter } from "../types.ts"

/** Options for `EventEmitterTransportAdapter`. */
export interface EventEmitterAdapterOptions {
    readonly emitter?: EventEmitter2 | undefined
    readonly wildcard?: boolean | undefined
    readonly maxListeners?: number | undefined
}

const toRecordPayload = (payload: unknown): Record<string, unknown> => (isRecord(payload) ? payload : { value: payload })

/** In-process `MessageTransportAdapter` backed by `eventemitter2`. */
export class EventEmitterTransportAdapter implements MessageTransportAdapter {
    readonly #emitter: EventEmitter2

    constructor(options: EventEmitterAdapterOptions = {}) {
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
        return Promise.resolve()
    }

    async publishBatch(envelopes: readonly DomainEventEnvelope[]): Promise<void> {
        const publishedIds: string[] = []
        for (const envelope of envelopes) {
            const topic = assertValidTopic(envelope.topic)
            const outcome = { requeueRequested: false }
            const delivery: MessageDelivery = {
                envelope: {
                    ...envelope,
                    payload: toRecordPayload(envelope.payload),
                },
                ack: () => Promise.resolve(),
                nack: (requeue = true) => {
                    if (requeue) outcome.requeueRequested = true
                    return Promise.resolve()
                },
            }
            const pending: Promise<void>[] = []
            try {
                this.#emitter.emit(topic, delivery, pending)
                await Promise.all(pending)
                if (outcome.requeueRequested) {
                    throw new BusError(BUS_ERROR_CODES.TransportPublishFailed, {
                        params: { topic },
                        publishedIds,
                    })
                }
                publishedIds.push(envelope.id)
            } catch (cause) {
                if (cause instanceof BusError) {
                    if (cause.publishedIds.length > 0 || publishedIds.length === 0) throw cause
                    throw new BusError(cause.code, { params: cause.params, cause, publishedIds })
                }
                throw new BusError(BUS_ERROR_CODES.TransportPublishFailed, {
                    params: { topic },
                    cause,
                    publishedIds,
                })
            }
        }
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
        const listener = (delivery: MessageDelivery, pending: Promise<void>[]): void => {
            pending.push(handler(delivery))
        }
        this.#emitter.on(validTopic, listener)
        return Promise.resolve({
            unsubscribe: (): Promise<void> => {
                this.#emitter.off(validTopic, listener)
                return Promise.resolve()
            },
        })
    }
}
