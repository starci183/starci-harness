import { randomInt } from "node:crypto"
import { isRecord } from "@starci/common"
import type { ErrorParams } from "@starci/common"
import { AckPolicy, DebugEvents, Events, StorageType, StringCodec, connect as natsConnect } from "nats"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import { endProcess } from "../end-process.ts"
import { assertValidTopic } from "../events.ts"
import { natsDurableName } from "./nats-durable-name.ts"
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
    ensureStream?(stream: string, subject: string): Promise<void>
    ensureConsumer?(stream: string, consumerName: string, filterSubject: string): Promise<void>
}

/** Minimal NATS connection contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsConnectionLike {
    jetstream(): NatsJetStreamLike
    close(): Promise<void>
    /** Settles when the connection is closed for good, with the reason when it was not asked for. */
    closed?(): Promise<unknown>
    /** Every loss (`false`) and every return (`true`) of the connection; it ends when the connection is closed. */
    changes?(): AsyncIterable<boolean>
}

/** Injectable connector function used by `NatsJetStreamTransportAdapter` (defaults to `nats.connect`). */
export type NatsConnectFn = (options: { readonly servers: string[] }) => Promise<NatsConnectionLike>

/** Options for `NatsJetStreamTransportAdapter`. */
export interface NatsJetStreamAdapterOptions {
    readonly servers: readonly string[]
    readonly stream?: string | undefined
    readonly connectFn?: NatsConnectFn | undefined
    readonly onError?: ((error: unknown) => void) | undefined
    /**
     * Called once when the transport can deliver nothing more in this process: the connection closed for good, or a consumer ended, without `close()` or
     * `unsubscribe()`. Without it the adapter logs the reason and ends the process; an app that gives its own must stop reporting itself ready.
     */
    readonly onClosed?: ((error: BusError) => void) | undefined
    /** Called at every loss (`false`) and every return (`true`) of the connection; the client reconnects by itself. */
    readonly onConnection?: ((connected: boolean) => void) | undefined
}

const DEFAULT_STREAM = "STARCI_BUS"
/** The first wait before the client dials again; every failed attempt doubles it, up to the longest. */
export const RECONNECT_FIRST_WAIT_MS = 500
export const RECONNECT_LONGEST_WAIT_MS = 15_000
/** A server that vanished without closing the connection is noticed after two of these without an answer (the client's own default is two minutes). */
const PING_INTERVAL_MS = 20_000
const codec = StringCodec()

/** A part of one, for a wait only. */
const part = (): number => randomInt(1_000) / 1_000

/** The wait before the next dial after `failed` failed ones: doubled each time, bounded, up to a fifth longer so that services do not dial in step. */
export const reconnectWaitMs = (failed: number, random: () => number = part): number =>
    Math.round(Math.min(RECONNECT_FIRST_WAIT_MS * 2 ** failed, RECONNECT_LONGEST_WAIT_MS) * (1 + random() / 5))

const defaultConnectFn: NatsConnectFn = async (options): Promise<NatsConnectionLike> => {
    // An outage has no known length: the client reconnects until it succeeds, and the consumers go on where they stood. It asks for the wait more than once
    // per dial, so the wait changes only when a dial begins.
    let failed = 0
    let wait = reconnectWaitMs(0)
    const nc = await natsConnect({ servers: options.servers, maxReconnectAttempts: -1, pingInterval: PING_INTERVAL_MS, reconnectDelayHandler: () => wait })
    const changes = async function* (): AsyncGenerator<boolean> {
        for await (const status of nc.status()) {
            if (status.type === DebugEvents.Reconnecting) {
                failed += 1
                wait = reconnectWaitMs(failed)
            } else if (status.type === Events.Disconnect) {
                yield false
            } else if (status.type === Events.Reconnect) {
                failed = 0
                wait = reconnectWaitMs(0)
                yield true
            }
        }
    }
    return {
        jetstream: (): NatsJetStreamLike => {
            const js = nc.jetstream()
            return {
                publish: (subject, payload, publishOptions) => js.publish(subject, payload, publishOptions),
                ensureStream: async (stream, subject): Promise<void> => {
                    const jsm = await nc.jetstreamManager()
                    try {
                        const info = await jsm.streams.info(stream)
                        const subjects = info.config.subjects
                        if (!subjects.includes(subject) && !subjects.includes(">")) {
                            await jsm.streams.update(stream, { ...info.config, subjects: [...subjects, subject] })
                        }
                    } catch {
                        await jsm.streams.add({
                            name: stream,
                            subjects: [subject],
                            storage: StorageType.File,
                        })
                    }
                },
                ensureConsumer: async (stream, consumerName, filterSubject): Promise<void> => {
                    const jsm = await nc.jetstreamManager()
                    try {
                        await jsm.consumers.info(stream, consumerName)
                    } catch {
                        await jsm.consumers.add(stream, {
                            durable_name: consumerName,
                            filter_subject: filterSubject,
                            ack_policy: AckPolicy.Explicit,
                        })
                    }
                },
                getConsumer: async (stream, consumerName): Promise<NatsConsumerLike> => {
                    const consumer = await js.consumers.get(stream, consumerName)
                    return {
                        // A stream or consumer that is gone ends the iterator instead of being asked for without end.
                        consume: () => consumer.consume({ abort_on_missing_resource: true }),
                    }
                },
            }
        },
        close: () => nc.close(),
        closed: () => nc.closed(),
        changes,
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
    readonly #onClosed: (error: BusError) => void
    readonly #onConnection: ((connected: boolean) => void) | undefined
    #lost = false
    #connected = false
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
        this.#onClosed = options.onClosed ?? endProcess
        this.#onConnection = options.onConnection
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
        this.#lost = false
        this.#connected = true
        void this.#follow(connection)
        void connection.closed?.().then((cause) => {
            if (this.#connection === connection) this.#reportLost({}, cause)
        })
    }

    /** Answers while the connection stands and every consumer is held; an outage or a transport lost for good rejects. For the app's readiness. */
    probe(): Promise<void> {
        if (this.#connected && !this.#lost) return Promise.resolve()
        return Promise.reject(new BusError(this.#lost ? BUS_ERROR_CODES.TransportClosed : BUS_ERROR_CODES.TransportNotConnected))
    }

    async close(): Promise<void> {
        for (const sub of this.#subscriptions) {
            sub.stop()
        }
        this.#subscriptions.clear()
        const connection = this.#connection
        this.#connection = null
        this.#jetstream = null
        this.#connected = false
        if (connection !== null) {
            await connection.close()
        }
    }

    async publishBatch(envelopes: readonly DomainEventEnvelope[]): Promise<void> {
        const js = this.#requireJetStream()
        const publishedIds: string[] = []
        for (const envelope of envelopes) {
            const topic = assertValidTopic(envelope.topic)
            const encoded = codec.encode(JSON.stringify(envelope))
            try {
                // The client keeps what it is given during an outage and sends it at the return, when the outbox sends it too.
                if (!this.#connected) throw new BusError(BUS_ERROR_CODES.TransportNotConnected)
                await js.ensureStream?.(this.#stream, topic)
                await js.publish(topic, encoded, { msgID: envelope.dedupeKey })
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
        const durableName = natsDurableName(consumerName)

        let sub: NatsSubscriptionLike
        try {
            await js.ensureStream?.(this.#stream, validTopic)
            await js.ensureConsumer?.(this.#stream, durableName, validTopic)
            const consumer = await js.getConsumer(this.#stream, durableName)
            sub = await consumer.consume()
        } catch (cause) {
            if (cause instanceof BusError) throw cause
            throw new BusError(BUS_ERROR_CODES.TransportSubscribeFailed, { params: { topic: validTopic, consumer: consumerName }, cause })
        }

        this.#subscriptions.add(sub)
        void this.#pump(sub, validTopic, handler).then((cause) => {
            // `close()` and `unsubscribe()` take the subscription out before they stop it: one that ends while it is still held ended by itself.
            if (this.#subscriptions.delete(sub)) this.#reportLost({ topic: validTopic, consumer: consumerName }, cause)
        })

        return {
            unsubscribe: (): Promise<void> => {
                this.#subscriptions.delete(sub)
                sub.stop()
                return Promise.resolve()
            },
        }
    }

    async #follow(connection: NatsConnectionLike): Promise<void> {
        for await (const connected of connection.changes?.() ?? []) {
            if (this.#connection !== connection) return
            this.#connected = connected
            this.#onConnection?.(connected)
        }
    }

    #reportLost(params: ErrorParams, cause: unknown): void {
        if (this.#lost) return
        this.#lost = true
        this.#connected = false
        this.#onClosed(new BusError(BUS_ERROR_CODES.TransportClosed, { params, cause }))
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
    ): Promise<unknown> {
        try {
            for await (const msg of sub) {
                let envelope: DomainEventEnvelope<Record<string, unknown>>
                try {
                    envelope = parseEnvelope(msg.data, topic)
                } catch (error) {
                    msg.term()
                    this.#onError?.(error)
                    continue
                }
                const state = { settled: false }
                const delivery: MessageDelivery = {
                    envelope,
                    ack: (): Promise<void> => {
                        if (!state.settled) {
                            state.settled = true
                            msg.ack()
                        }
                        return Promise.resolve()
                    },
                    nack: (requeue = true): Promise<void> => {
                        if (!state.settled) {
                            state.settled = true
                            if (requeue) {
                                msg.nak()
                            } else {
                                msg.term()
                            }
                        }
                        return Promise.resolve()
                    },
                }
                try {
                    await handler(delivery)
                } catch (error) {
                    if (!state.settled) {
                        state.settled = true
                        msg.nak()
                    }
                    this.#onError?.(error)
                }
            }
        } catch (error) {
            this.#onError?.(error)
            return error
        }
        return undefined
    }
}
