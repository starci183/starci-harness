import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { StringCodec } from "nats"
import { BUS_ERROR_CODES, BusError, EventEmitterTransportAdapter, NatsJetStreamTransportAdapter } from "../index.ts"
import type { DomainEventEnvelope, NatsConnectFn, NatsMessageLike, NatsSubscriptionLike } from "../index.ts"
import { verifyTransportAdapterContract } from "../testing/index.ts"

const codec = StringCodec()

const sampleEnvelope = (overrides: Partial<DomainEventEnvelope> = {}): DomainEventEnvelope => ({
    id: "env-1",
    topic: "users.created",
    version: 1,
    payload: { userId: "u-1" },
    dedupeKey: "user:u-1",
    correlationId: "corr-1",
    occurredAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
})

describe("EventEmitterTransportAdapter", () => {
    it("delivers envelopes to subscribers, wraps non-record payloads, and supports unsubscribe and close", async () => {
        const adapter = new EventEmitterTransportAdapter()
        await adapter.connect()

        const received: DomainEventEnvelope[] = []
        const sub = await adapter.subscribe("users.created", "welcome-mailer", async (delivery) => {
            received.push(delivery.envelope)
            await delivery.ack()
            await delivery.nack(false)
        })

        await adapter.publishBatch([sampleEnvelope(), sampleEnvelope({ id: "env-2", payload: "raw-string" })])
        assert.equal(received.length, 2)
        assert.deepEqual(received[0]?.payload, { userId: "u-1" })
        assert.deepEqual(received[1]?.payload, { value: "raw-string" })

        await sub.unsubscribe()
        await adapter.publishBatch([sampleEnvelope({ id: "env-3" })])
        assert.equal(received.length, 2)

        await adapter.close()
    })

    it("rejects blank consumer name and wraps listener failures", async () => {
        const adapter = new EventEmitterTransportAdapter()

        await assert.rejects(
            () => adapter.subscribe("users.created", "   ", () => Promise.resolve()),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        await adapter.subscribe("users.created", "broken", () => Promise.reject(new Error("boom")))
        await assert.rejects(
            () => adapter.publishBatch([sampleEnvelope()]),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportPublishFailed,
        )
    })
})

describe("NatsJetStreamTransportAdapter", () => {
    it("validates options and rejects operations when disconnected", async () => {
        assert.throws(
            () => new NatsJetStreamTransportAdapter({ servers: [] }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        assert.throws(
            () => new NatsJetStreamTransportAdapter({ servers: ["nats://localhost:4222"], stream: "  " }),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        const adapter = new NatsJetStreamTransportAdapter({ servers: ["nats://localhost:4222"], stream: "ORDERS" })
        assert.equal(adapter.stream, "ORDERS")

        await assert.rejects(
            () => adapter.publishBatch([sampleEnvelope()]),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportNotConnected,
        )

        await assert.rejects(
            () => adapter.subscribe("users.created", "worker", () => Promise.resolve()),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportNotConnected,
        )
    })

    it("publishes batches and consumes messages with ack, nak, term, and clean shutdown via mock connector", async () => {
        const published: { readonly subject: string; readonly msgID: string | undefined; readonly raw: string }[] = []
        const actions: string[] = []
        let closed = false
        let stopped = false

        const makeMsg = (body: unknown): NatsMessageLike => ({
            data: codec.encode(JSON.stringify(body)),
            ack: () => {
                actions.push("ack")
            },
            nak: () => {
                actions.push("nak")
            },
            term: () => {
                actions.push("term")
            },
        })

        const queuedMessages: NatsMessageLike[] = [
            makeMsg(sampleEnvelope({ id: "m-1" })),
            makeMsg(sampleEnvelope({ id: "m-2" })),
            makeMsg(sampleEnvelope({ id: "m-3", payload: 42 })),
        ]

        const fakeSub: NatsSubscriptionLike = {
            stop: () => {
                stopped = true
            },
            async *[Symbol.asyncIterator](): AsyncIterator<NatsMessageLike> {
                for (const msg of queuedMessages) {
                    yield msg
                }
                await Promise.resolve()
            },
        }

        let connectCalls = 0
        const connectFn: NatsConnectFn = () => {
            connectCalls += 1
            return Promise.resolve({
                jetstream: () => ({
                    publish: (subject, payload, options) => {
                        published.push({
                            subject,
                            msgID: options?.msgID,
                            raw: payload ? codec.decode(payload) : "",
                        })
                        return Promise.resolve()
                    },
                    getConsumer: () =>
                        Promise.resolve({
                            consume: () => Promise.resolve(fakeSub),
                        }),
                }),
                close: () => {
                    closed = true
                    return Promise.resolve()
                },
            })
        }

        const adapter = new NatsJetStreamTransportAdapter({
            servers: ["nats://127.0.0.1:4222"],
            connectFn,
            onClosed: () => undefined,
        })

        await adapter.connect()
        await adapter.connect()
        assert.equal(connectCalls, 1)

        await adapter.publishBatch([sampleEnvelope()])
        assert.equal(published.length, 1)
        const firstPublished = published[0]
        assert.ok(firstPublished !== undefined)
        assert.equal(firstPublished.subject, "users.created")
        assert.equal(firstPublished.msgID, "user:u-1")

        const seenIds: string[] = []
        const sub = await adapter.subscribe("users.created", "user-projector", async (delivery) => {
            seenIds.push(delivery.envelope.id)
            if (delivery.envelope.id === "m-1") await delivery.ack()
            else if (delivery.envelope.id === "m-2") await delivery.nack(true)
            else await delivery.nack(false)
        })

        await new Promise((resolve) => setTimeout(resolve, 25))
        assert.deepEqual(seenIds, ["m-1", "m-2", "m-3"])
        assert.deepEqual(actions, ["ack", "nak", "term"])

        await sub.unsubscribe()
        assert.equal(stopped, true)

        await adapter.close()
        assert.equal(closed, true)
    })

    it("wraps publish/subscribe failures and forwards pump errors to onError", async () => {
        const pumpErrors: unknown[] = []
        const badMsg: NatsMessageLike = {
            data: codec.encode(JSON.stringify("not-a-record")),
            ack: () => undefined,
            nak: () => undefined,
            term: () => undefined,
        }

        const badSub: NatsSubscriptionLike = {
            stop: () => undefined,
            async *[Symbol.asyncIterator](): AsyncIterator<NatsMessageLike> {
                yield badMsg
                await Promise.resolve()
            },
        }

        let failSubscribe = true
        const connectFn: NatsConnectFn = () =>
            Promise.resolve({
                jetstream: () => ({
                    publish: () => Promise.reject(new Error("jetstream unavailable")),
                    getConsumer: () => {
                        if (failSubscribe) {
                            return Promise.reject(new Error("consumer missing"))
                        }
                        return Promise.resolve({
                            consume: () => Promise.resolve(badSub),
                        })
                    },
                }),
                close: () => Promise.resolve(),
            })

        const adapter = new NatsJetStreamTransportAdapter({
            servers: ["nats://127.0.0.1:4222"],
            connectFn,
            onClosed: () => undefined,
            onError: (err) => {
                pumpErrors.push(err)
            },
        })
        await adapter.connect()

        await assert.rejects(
            () => adapter.publishBatch([sampleEnvelope()]),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportPublishFailed,
        )

        await assert.rejects(
            () => adapter.subscribe("users.created", "   ", () => Promise.resolve()),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.ConfigInvalid,
        )

        await assert.rejects(
            () => adapter.subscribe("users.created", "missing", () => Promise.resolve()),
            (err: unknown) => err instanceof BusError && err.code === BUS_ERROR_CODES.TransportSubscribeFailed,
        )

        failSubscribe = false
        await adapter.subscribe("users.created", "bad-payload-consumer", () => Promise.resolve())
        await new Promise((resolve) => setTimeout(resolve, 25))
        assert.equal(pumpErrors.length, 1)
        assert.ok(pumpErrors[0] instanceof BusError)

        await adapter.close()
    })

    it("passes the shared zero-message-loss transport adapter contract for EventEmitter and NATS JetStream", async () => {
        await verifyTransportAdapterContract(() => new EventEmitterTransportAdapter())

        await verifyTransportAdapterContract(() => {
            const queues = new Map<string, NatsMessageLike[]>()
            const waiters = new Map<string, (() => void)[]>()
            const notify = (subject: string): void => {
                const list = waiters.get(subject)
                if (!list) return
                waiters.delete(subject)
                for (const wake of list) wake()
            }

            const connectFn: NatsConnectFn = () =>
                Promise.resolve({
                    jetstream: () => ({
                        ensureStream: () => Promise.resolve(),
                        ensureConsumer: () => Promise.resolve(),
                        publish: (subject, payload) => {
                            const data = payload ?? new Uint8Array()
                            const list = queues.get(subject) ?? []
                            list.push({
                                data,
                                ack: () => undefined,
                                nak: () => undefined,
                                term: () => undefined,
                            })
                            queues.set(subject, list)
                            notify(subject)
                            return Promise.resolve()
                        },
                        getConsumer: (_stream, consumerName) => {
                            const subject = consumerName === "contract-happy"
                                ? "contract.happy"
                                : consumerName === "contract-throw"
                                    ? "contract.throw"
                                    : "contract.nack"
                            let stopped = false
                            const sub: NatsSubscriptionLike = {
                                stop: () => {
                                    stopped = true
                                    notify(subject)
                                },
                                async *[Symbol.asyncIterator](): AsyncIterator<NatsMessageLike> {
                                    while (!stopped) {
                                        const list = queues.get(subject)
                                        const next = list?.shift()
                                        if (next !== undefined) {
                                            yield next
                                            continue
                                        }
                                        await new Promise<void>((resolve) => {
                                            const current = waiters.get(subject) ?? []
                                            current.push(resolve)
                                            waiters.set(subject, current)
                                        })
                                    }
                                },
                            }
                            return Promise.resolve({
                                consume: () => Promise.resolve(sub),
                            })
                        },
                    }),
                    close: () => Promise.resolve(),
                })

            return new NatsJetStreamTransportAdapter({
                servers: ["nats://127.0.0.1:4222"],
                connectFn,
                onClosed: () => undefined,
            })
        })
    })
})
