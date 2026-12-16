import { isRecord } from "@starci/common"
import { StringCodec, connect as natsConnect } from "nats"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import { assertValidTopic } from "../events.ts"
import type { DomainEventEnvelope, MessageDelivery, MessageSubscription, MessageTransportAdapter } from "../types.ts"

/** Minimal JetStream message contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsMessageLike {
    readonly data: Uint8Array
    ack(): void
    nak(millis?: number): void
    term(): void
}

/** Minimal JetStream consumer iterator contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsSubscriptionLike extends AsyncIterable<NatsMessageLike> {
    stop(): void
}

/** Minimal JetStream consumer contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsConsumerLike {
    consume(): Promise<NatsSubscriptionLike>
}

/** Minimal JetStream client contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsJetStreamLike {
    publish(subject: string, payload?: Uint8Array, options?: { readonly msgID?: string }): Promise<unknown>
    getConsumer(stream: string, consumerName: string): Promise<NatsConsumerLike>
}

/** Minimal NATS connection contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsConnectionLike {
    jetstream(): NatsJetStreamLike
    close(): Promise<void>
}

/** Injectable connector function used by `NatsJetStreamTransportAdapter` (defaults to `nats.connect`). */
export type NatsConnectFn = (options: { readonly servers: string[] }) => Promise<NatsConnectionLike>

/** Options for `NatsJetStreamTransportAdapter`. */
export interface NatsJetStreamAdapterOptions {
    readonly servers: readonly string[]
    readonly stream?: string | undefined
    readonly connectFn?: NatsConnectFn | undefined
    readonly onError?: ((error: unknown) => void) | undefined
}

const DEFAULT_STREAM = "STARCI_BUS"
const codec = StringCodec()

const defaultConnectFn: NatsConnectFn = async (options): Promise<NatsConnectionLike> => {
    const nc = await natsConnect({ servers: options.servers })
    return {
        jetstream: (): NatsJetStreamLike => {
            const js = nc.jetstream()
            return {
                publish: (subject, payload, publishOptions) => js.publish(subject, payload, publishOptions),
                getConsumer: async (stream, consumerName): Promise<NatsConsumerLike> => {
                    const consumer = await js.consumers.get(stream, consumerName)
                    return {
                        consume: () => consumer.consume(),
                    }
                },
            }
        },
        close: () => nc.close(),
    }
}

const parseEnvelope = (raw: Uint8Array, fallbackTopic: string): DomainEventEnvelope<Record<string, unknown>> => {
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

/** `MessageTransportAdapter` over NATS JetStream with injectable connector for deterministic unit tests. */
export class NatsJetStreamTransportAdapter implements MessageTransportAdapter {
    readonly #servers: readonly string[]
    readonly #stream: string
    readonly #connectFn: NatsConnectFn
    readonly #onError: ((error: unknown) => void) | undefined
    #connection: NatsConnectionLike | null = null
    #jetstream: NatsJetStreamLike | null = null
    readonly #subscriptions = new Set<NatsSubscriptionLike>()

    constructor(options: NatsJetStreamAdapterOptions) {
        if (options.servers.length === 0 || options.servers.some((server) => server.trim().length === 0)) {
            throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "servers" } })
        }
        if (options.stream?.trim().length === 0) {
            throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "stream" } })
        }
        this.#servers = [...options.servers]
        this.#stream = options.stream ?? DEFAULT_STREAM
        this.#connectFn = options.connectFn ?? defaultConnectFn
        this.#onError = options.onError
    }

    /** Configured NATS JetStream stream name. */
    get stream(): string {
        return this.#stream
    }

    async connect(): Promise<void> {
        if (this.#connection !== null) return
        const connection = await this.#connectFn({ servers: [...this.#servers] })
        this.#connection = connection
        this.#jetstream = connection.jetstream()
    }

    async close(): Promise<void> {
        for (const sub of this.#subscriptions) {
            sub.stop()
        }
        this.#subscriptions.clear()
        const connection = this.#connection
        this.#connection = null
        this.#jetstream = null
        if (connection !== null) {
            await connection.close()
        }
    }

    async publishBatch(envelopes: readonly DomainEventEnvelope[]): Promise<void> {
        const js = this.#requireJetStream()
        for (const envelope of envelopes) {
            const topic = assertValidTopic(envelope.topic)
            const encoded = codec.encode(JSON.stringify(envelope))
            try {
                await js.publish(topic, encoded, { msgID: envelope.dedupeKey })
            } catch (cause) {
                if (cause instanceof BusError) throw cause
                throw new BusError(BUS_ERROR_CODES.TransportPublishFailed, { params: { topic }, cause })
            }
        }
    }

    async subscribe(
        topic: string,
        consumerName: string,
        handler: (delivery: MessageDelivery) => Promise<void>,
    ): Promise<MessageSubscription> {
        const validTopic = assertValidTopic(topic)
        if (consumerName.trim().length === 0) {
            throw new BusError(BUS_ERROR_CODES.ConfigInvalid, { params: { field: "consumerName" } })
        }
        const js = this.#requireJetStream()

        let sub: NatsSubscriptionLike
        try {
            const consumer = await js.getConsumer(this.#stream, consumerName)
            sub = await consumer.consume()
        } catch (cause) {
            if (cause instanceof BusError) throw cause
            throw new BusError(BUS_ERROR_CODES.TransportSubscribeFailed, { params: { topic: validTopic, consumer: consumerName }, cause })
        }

        this.#subscriptions.add(sub)
        void this.#pump(sub, validTopic, handler)

        return {
            unsubscribe: (): Promise<void> => {
                this.#subscriptions.delete(sub)
                sub.stop()
                return Promise.resolve()
            },
        }
    }

    #requireJetStream(): NatsJetStreamLike {
        if (this.#jetstream === null) {
            throw new BusError(BUS_ERROR_CODES.TransportNotConnected)
        }
        return this.#jetstream
    }

    async #pump(
        sub: NatsSubscriptionLike,
        topic: string,
        handler: (delivery: MessageDelivery) => Promise<void>,
    ): Promise<void> {
        try {
            for await (const msg of sub) {
                const envelope = parseEnvelope(msg.data, topic)
                const delivery: MessageDelivery = {
                    envelope,
                    ack: (): Promise<void> => {
                        msg.ack()
                        return Promise.resolve()
                    },
                    nack: (requeue = true): Promise<void> => {
                        if (requeue) {
                            msg.nak()
                        } else {
                            msg.term()
                        }
                        return Promise.resolve()
                    },
                }
                await handler(delivery)
            }
        } catch (error) {
            this.#onError?.(error)
        }
    }
}
