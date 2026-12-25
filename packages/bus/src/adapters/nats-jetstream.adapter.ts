import { randomInt, randomUUID } from "node:crypto"
import { eachInOrder } from "@starci/common"
import type { ErrorParams } from "@starci/common"
import { AckPolicy, DebugEvents, Events, headers as natsHeaders, StorageType, StringCodec, connect as natsConnect } from "nats"
import type { JsMsg, KV } from "nats"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import { endProcess } from "../end-process.ts"
import { assertValidTopic } from "../events.ts"
import type { DomainEventEnvelope, EventAlerts, MessageDelivery, MessageSubscription, MessageTransportAdapter, ParkedEvent } from "../types.ts"
import { isKeyOf, ledgerName, MemoryDeliveryLedger, parseRecord } from "./delivery-ledger.ts"
import type { DeliveryLedger, DeliveryRecord, EventPark } from "./delivery-ledger.ts"
import { LoggedEventAlerts } from "./event-alerts.ts"
import { NatsDelivery } from "./nats-delivery.ts"
import type { NatsMessageLike } from "./nats-delivery.ts"
import { natsDurableName } from "./nats-durable-name.ts"
import { EVENT_LADDER } from "./redelivery.policy.ts"
import type { EventLadder } from "./redelivery.policy.ts"

/** Minimal JetStream consumer iterator contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsSubscriptionLike extends AsyncIterable<NatsMessageLike> {
    stop(): void
}

/** Minimal JetStream consumer contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsConsumerLike {
    consume(): Promise<NatsSubscriptionLike>
}

/** What a publish carries beside its payload. */
export interface NatsPublishOptions {
    readonly msgID?: string
    /** The durable name of the one consumer the message is for; every other one of the topic passes it by. */
    readonly onlyFor?: string
    /** How many times the event was handed back, this one included. */
    readonly resumeCount?: number
}

/** Minimal JetStream client contract consumed by `NatsJetStreamTransportAdapter`. */
export interface NatsJetStreamLike {
    publish(subject: string, payload?: Uint8Array, options?: NatsPublishOptions): Promise<unknown>
    getConsumer(stream: string, consumerName: string): Promise<NatsConsumerLike>
    ensureStream?(stream: string, subject: string): Promise<void>
    ensureConsumer?(stream: string, consumerName: string, filterSubject: string): Promise<void>
    /** Opens the ledger of failed deliveries, made when it is missing; a client without it keeps them in the memory of the process. */
    ledger?(name: string): Promise<DeliveryLedger>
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
    /** Called for every delivery that failed and every message nobody can read. */
    readonly onError?: ((error: unknown) => void) | undefined
    /** Whom to tell of an event that was set aside; without it the log. */
    readonly alerts?: EventAlerts | undefined
    /** The build this process runs: an event another build set aside is handed back at the start. Without it every new process counts as another build. */
    readonly build?: string | undefined
    /** The tries and pauses of an event a consumer fails on; for a spec, an app keeps `EVENT_LADDER`. */
    readonly ladder?: EventLadder | undefined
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
const ONLY_FOR_HEADER = "Starci-Only-For"
const RESUME_COUNT_HEADER = "Starci-Resume-Count"

/** A part of one, for a wait only. */
const part = (): number => randomInt(1_000) / 1_000

/** The wait before the next dial after `failed` failed ones: doubled each time, bounded, up to a fifth longer so that services do not dial in step. */
export const reconnectWaitMs = (failed: number, random: () => number = part): number =>
    Math.round(Math.min(RECONNECT_FIRST_WAIT_MS * 2 ** failed, RECONNECT_LONGEST_WAIT_MS) * (1 + random() / 5))

const messageOf = (msg: JsMsg): NatsMessageLike => {
    const onlyFor = msg.headers?.get(ONLY_FOR_HEADER) ?? ""
    const resumeCount = Number(msg.headers?.get(RESUME_COUNT_HEADER) ?? "")
    return {
        data: msg.data,
        redelivered: msg.redelivered,
        onlyFor: onlyFor === "" ? undefined : onlyFor,
        resumeCount: resumeCount > 0 ? resumeCount : undefined,
        ack: () => { msg.ack() },
        nak: (millis) => { msg.nak(millis) },
        term: () => { msg.term() },
    }
}

/** The ledger in a key-value bucket of the server: it lies in the same store as the stream and is reached by every process. */
const bucketLedger = (bucket: KV): DeliveryLedger => ({
    read: async (key) => {
        const entry = await bucket.get(key)
        return entry?.operation === "PUT" ? { text: entry.string(), revision: entry.revision } : null
    },
    write: (key, text, revision) => (revision === 0 ? bucket.create(key, codec.encode(text)) : bucket.update(key, codec.encode(text), revision)),
    remove: (key) => bucket.purge(key),
    keys: async () => {
        const keys: string[] = []
        for await (const key of await bucket.keys()) keys.push(key)
        return keys
    },
})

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
                publish: (subject, payload, { msgID, onlyFor, resumeCount } = {}) => {
                    const headers = natsHeaders()
                    if (onlyFor !== undefined) headers.set(ONLY_FOR_HEADER, onlyFor)
                    if (resumeCount !== undefined) headers.set(RESUME_COUNT_HEADER, String(resumeCount))
                    return js.publish(subject, payload, { headers, ...(msgID === undefined ? {} : { msgID }) })
                },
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
                        consume: async (): Promise<NatsSubscriptionLike> => {
                            // A stream or consumer that is gone ends the iterator instead of being asked for without end.
                            const messages = await consumer.consume({ abort_on_missing_resource: true })
                            return {
                                stop: () => { messages.stop() },
                                async *[Symbol.asyncIterator](): AsyncIterator<NatsMessageLike> {
                                    for await (const msg of messages) yield messageOf(msg)
                                },
                            }
                        },
                    }
                },
                ledger: async (name) => bucketLedger(await js.views.kv(name, { history: 1, storage: StorageType.File })),
            }
        },
        close: () => nc.close(),
        closed: () => nc.closed(),
        changes,
    }
}

/** Which event that was set aside to hand back: the one a person names, for one consumer or for each that set it aside. */
export interface EventResumeFilter {
    readonly eventId: string
    readonly consumer?: string | undefined
}

/** An event that was set aside, as its record says it. */
interface ParkedRecord {
    readonly record: DeliveryRecord
    readonly parked: EventPark
}

/** `MessageTransportAdapter` over NATS JetStream with injectable connector for deterministic unit tests. */
export class NatsJetStreamTransportAdapter implements MessageTransportAdapter {
    readonly #servers: readonly string[]
    readonly #stream: string
    readonly #connectFn: NatsConnectFn
    readonly #onError: ((error: unknown) => void) | undefined
    readonly #onClosed: (error: BusError) => void
    readonly #onConnection: ((connected: boolean) => void) | undefined
    readonly #alerts: EventAlerts
    readonly #build: string
    readonly #ladder: EventLadder
    #ledger: Promise<DeliveryLedger> | null = null
    /** The losses of the connection so far: a request that spans one failed by it, and is made again at the return. */
    #losses = 0
    /** The consumers, by durable name, whose events of another build were not handed back yet. */
    readonly #toHandBack = new Map<string, string>()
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
        this.#alerts = options.alerts ?? new LoggedEventAlerts()
        this.#build = options.build ?? randomUUID()
        this.#ladder = options.ladder ?? EVENT_LADDER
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
        this.#toHandBack.clear()
        const connection = this.#connection
        this.#connection = null
        this.#jetstream = null
        this.#ledger = null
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
        const delivery = new NatsDelivery({
            consumer: consumerName,
            durable: durableName,
            topic: validTopic,
            handler,
            ledger: () => this.#openLedger(),
            ladder: this.#ladder,
            alerts: this.#alerts,
            build: this.#build,
            onError: this.#onError,
        })
        void this.#pump(sub, delivery).then((cause) => {
            // `close()` and `unsubscribe()` take the subscription out before they stop it: one that ends while it is still held ended by itself.
            if (this.#subscriptions.delete(sub)) this.#reportLost({ topic: validTopic, consumer: consumerName }, cause)
        })
        this.#toHandBack.set(durableName, consumerName)
        void this.#handBackOtherBuilds()

        return {
            unsubscribe: (): Promise<void> => {
                this.#subscriptions.delete(sub)
                this.#toHandBack.delete(durableName)
                sub.stop()
                return Promise.resolve()
            },
        }
    }

    /** The events that were set aside and nobody handed back yet, the oldest first. */
    async awaitingFix(): Promise<readonly ParkedEvent[]> {
        const records = await this.#parkedRecords(() => true)
        return records
            .map(({ record, parked }) => ({
                eventId: parked.envelope.id,
                topic: record.topic,
                consumer: record.consumer,
                failureClass: parked.failureClass,
                reason: parked.reason,
                parkedAt: new Date(parked.parkedAt),
                parkedBuild: parked.build,
                resumeCount: record.resumeCount,
            }))
            .sort((one, other) => one.parkedAt.getTime() - other.parkedAt.getTime())
    }

    /** Hands an event that was set aside to its consumer again, at a person's word, and answers how many consumers get it. Another call before it arrived sends nothing twice. */
    resume({ eventId, consumer }: EventResumeFilter): Promise<number> {
        return this.#handBack(({ record, parked }) => parked.envelope.id === eventId && (consumer === undefined || record.consumer === consumer))
    }

    /** Hands back what another build set aside, once for each consumer of this process. The consumers run meanwhile, and whether it succeeds or not. */
    async #handBackOtherBuilds(): Promise<void> {
        await eachInOrder([...this.#toHandBack], async ([durable, consumer]) => {
            const losses = this.#losses
            try {
                await this.#handBack(({ record, parked }) => record.consumer === consumer && parked.build !== this.#build, durable)
                this.#toHandBack.delete(durable)
            } catch (error) {
                if (this.#connection !== null && this.#losses === losses) this.#onError?.(error)
            }
        })
    }

    async #handBack(wanted: (parked: ParkedRecord) => boolean, durable?: string): Promise<number> {
        const records = await this.#parkedRecords(wanted, durable)
        await eachInOrder(records, async ({ record, parked: { envelope } }) => {
            const onlyFor = natsDurableName(record.consumer)
            const resumeCount = record.resumeCount + 1
            await this.#requireJetStream().publish(record.topic, codec.encode(JSON.stringify(envelope)), {
                msgID: `${envelope.id}:${onlyFor}.r${String(resumeCount)}`,
                onlyFor,
                resumeCount,
            })
        })
        return records.length
    }

    async #parkedRecords(wanted: (parked: ParkedRecord) => boolean, durable?: string): Promise<readonly ParkedRecord[]> {
        const ledger = await this.#openLedger()
        const keys = await ledger.keys()
        const records: ParkedRecord[] = []
        await eachInOrder(keys.filter((key) => durable === undefined || isKeyOf(durable, key)), async (key) => {
            const held = await ledger.read(key)
            if (held === null) return
            const record = parseRecord(held.text)
            if (record.parked !== null && wanted({ record, parked: record.parked })) records.push({ record, parked: record.parked })
        })
        return records
    }

    #openLedger(): Promise<DeliveryLedger> {
        if (this.#ledger !== null) return this.#ledger
        const js = this.#requireJetStream()
        const opening: Promise<DeliveryLedger> = js.ledger === undefined ? Promise.resolve(new MemoryDeliveryLedger()) : js.ledger(ledgerName(this.#stream))
        this.#ledger = opening
        // One that could not be opened is opened anew by whoever asks next.
        opening.catch(() => { if (this.#ledger === opening) this.#ledger = null })
        return opening
    }

    async #follow(connection: NatsConnectionLike): Promise<void> {
        for await (const connected of connection.changes?.() ?? []) {
            if (this.#connection !== connection) return
            this.#connected = connected
            this.#onConnection?.(connected)
            if (connected) void this.#handBackOtherBuilds()
            else this.#losses += 1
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

    async #pump(sub: NatsSubscriptionLike, delivery: NatsDelivery): Promise<unknown> {
        try {
            for await (const msg of sub) await delivery.take(msg)
        } catch (error) {
            this.#onError?.(error)
            return error
        }
        return undefined
    }
}
