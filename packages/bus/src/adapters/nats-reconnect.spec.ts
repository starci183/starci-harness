import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { TestContext } from "node:test"
import { Logger } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { BUS_ERROR_CODES, BusConsumerRegistry, BusError, BusModule, InboxDeduplicator, OutboxRelayService } from "../index.ts"
import type { BusOutboxRow, BusStorePort } from "../index.ts"
import { NatsJetStreamTransportAdapter, RECONNECT_FIRST_WAIT_MS, RECONNECT_LONGEST_WAIT_MS, reconnectWaitMs } from "./nats-jetstream.adapter.ts"
import { MemoryOwedEvents } from "../testing/index.ts"
import { NatsStandIn } from "./nats-stand-in.ts"

/** Longer than the 20 seconds after which the client gives up by its own defaults. */
const OUTAGE_MS = 23_000
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const until = async (what: string, done: () => boolean, ms: number): Promise<void> => {
    for (const end = Date.now() + ms; !done();) {
        assert.ok(Date.now() < end, `${what}: not within ${String(ms)} ms`)
        await sleep(50)
    }
}

/** The outbox and the inbox of an app, in memory. */
class MemoryStore implements BusStorePort {
    readonly rows: BusOutboxRow[] = []
    readonly owed = new MemoryOwedEvents()
    #written = 0
    readonly #claimed = new Set<string>()

    /** Writes one event and answers its id. */
    add(): string {
        this.#written += 1
        const id = `e${String(this.#written)}`
        this.rows.push({ id, topic: "orders.paid", version: 1, payload: { id }, dedupeKey: id, correlationId: "c", occurredAt: "2026-12-24T00:00:00.000Z", consumers: ["reactor.orders.paid"] })
        return id
    }

    writeOutbox(_tx: unknown, row: BusOutboxRow): Promise<void> { this.rows.push(row); return Promise.resolve() }
    readPending(limit: number): Promise<readonly BusOutboxRow[]> { return Promise.resolve(this.rows.slice(0, limit)) }
    markSent(ids: readonly string[]): Promise<void> {
        this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => !ids.includes(row.id)))
        return Promise.resolve()
    }
    claimInbox(_tx: unknown, consumer: string, dedupeKey: string): Promise<boolean> {
        const key = `${consumer}:${dedupeKey}`
        if (this.#claimed.has(key)) return Promise.resolve(false)
        this.#claimed.add(key)
        return Promise.resolve(true)
    }
}

const startServer = async (t: TestContext): Promise<NatsStandIn> => {
    const server = new NatsStandIn()
    await server.start()
    t.after(() => server.stop())
    return server
}

const isCode = (code: string) => (error: unknown): boolean => error instanceof BusError && error.code === code

describe("a NATS outage, on a stand-in server", () => {
    it("longer than the client's own patience: the connection returns, what waited is sent once and handled once, and the readiness follows", { timeout: 120_000 }, async (t) => {
        const server = await startServer(t)
        const store = new MemoryStore()
        const connection: boolean[] = []
        const lost: BusError[] = []
        const relayed: string[] = []
        const adapter = new NatsJetStreamTransportAdapter({ servers: [server.url], stream: "SPEC", onClosed: (error) => lost.push(error), onConnection: (up) => connection.push(up) })
        const relay = new OutboxRelayService(store, adapter, { sender: "orders", pollIntervalMs: 100, onFailing: () => relayed.push("failing"), onRecovered: () => relayed.push("recovered") })
        const inbox = new InboxDeduplicator(store)
        const handled: string[] = []
        await assert.rejects(relay.probe(), isCode(BUS_ERROR_CODES.TransportNotConnected))
        await relay.onModuleInit()
        t.after(() => relay.onModuleDestroy())
        await adapter.subscribe("orders.paid", "reactor.orders.paid", async (delivery) => {
            await inbox.runOnce({}, "reactor.orders.paid", delivery.envelope.id, () => { handled.push(delivery.envelope.id); return Promise.resolve() })
            await delivery.ack()
        })
        await relay.probe()
        const written = [store.add(), store.add()]
        await until("before the outage", () => handled.length === 2, 5_000)

        await server.stop()
        await until("the loss is seen", () => connection.length === 1, 5_000)
        const asked = server.requests.length
        for (const end = Date.now() + OUTAGE_MS; Date.now() < end;) {
            written.push(store.add())
            await assert.rejects(relay.probe(), isCode(BUS_ERROR_CODES.TransportNotConnected))
            await sleep(2_000)
        }
        const waited = store.rows.length
        await server.start()
        await until("what waited is handled", () => handled.length === written.length, 2 * RECONNECT_LONGEST_WAIT_MS)
        await relay.probe()
        written.push(store.add())
        await until("an event after the outage", () => handled.length === written.length, 5_000)
        await until("the outbox is empty", () => store.rows.length === 0, 5_000)
        await sleep(500)
        assert.deepEqual(await store.owed.close(), [], "every report arrived")

        assert.ok(waited >= 10, `only ${String(waited)} events waited`)
        assert.deepEqual(server.published, written)
        assert.deepEqual(handled, written)
        assert.deepEqual(connection, [false, true])
        assert.deepEqual(relayed, ["failing", "recovered"])
        assert.deepEqual(lost, [])
        // The passes of the outage left nothing for the client to send at the return: three requests for each event relayed, and those of the consumer.
        assert.ok(server.requests.length - asked <= 3 * (waited + 2) + 10, `${String(server.requests.length - asked)} requests after the return`)
    })

    it("is logged by BusModule at the loss and at the return, once each, and a shutdown is not", { timeout: 60_000 }, async (t) => {
        const server = await startServer(t)
        const lines: string[] = []
        const note = (level: string) => (message: unknown, ...rest: unknown[]): void => { if (rest.at(-1) === "BusModule") lines.push(`${level} ${String(message)}`) }
        Logger.overrideLogger({ log: note("log"), warn: note("warn"), error: note("error") })
        t.after(() => { Logger.overrideLogger(["error", "warn", "log"]) })
        const store = new MemoryStore()
        const app = await Test.createTestingModule({
            imports: [BusModule.register({ store, sender: "orders", adapter: { kind: "nats", servers: [server.url], stream: "SPEC" }, pollIntervalMs: 50 })],
        }).setLogger({ log: note("log"), warn: note("warn"), error: note("error") }).compile()
        t.after(() => app.close())
        await app.init()
        const handled: string[] = []
        await app.get(BusConsumerRegistry).register({ name: "audit", topic: "orders.paid", handle: (delivery) => { handled.push(delivery.envelope.id); return Promise.resolve() } })
        await server.stop()
        await until("the loss is logged", () => lines.length === 1, 5_000)
        store.add()
        await until("the relay is logged", () => lines.length === 2, 5_000)
        await server.start()
        await until("the event is handled", () => handled.length === 1, 10_000)
        await until("the return is logged", () => lines.length === 4, 10_000)
        await app.close()
        await sleep(200)
        assert.deepEqual([...lines].sort(), [
            "error the outbox relay failed and tries again; events wait in the outbox: BUS_TRANSPORT_NOT_CONNECTED",
            "log the message transport is connected again",
            "log the outbox relay works again",
            "warn the message transport lost its connection and reconnects until it returns; events wait in the outbox",
        ])
    })

    it("is dialled again ever more slowly, up to a bound", () => {
        const waits = [0, 1, 2, 3, 4, 5, 6, 1_000].map((failed) => reconnectWaitMs(failed, () => 0))
        assert.deepEqual(waits, [500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000])
        assert.equal(reconnectWaitMs(0, () => 1), RECONNECT_FIRST_WAIT_MS * 1.2)
    })
})
