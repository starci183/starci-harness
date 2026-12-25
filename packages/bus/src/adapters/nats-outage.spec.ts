import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createServer } from "node:net"
import { describe, it } from "node:test"
import type { TestContext } from "node:test"
import { connect } from "nats"
import type { NatsConnection } from "nats"
import { BUS_ERROR_CODES } from "../errors.ts"
import type { BusError } from "../errors.ts"
import { InboxDeduplicator } from "../inbox-deduplicator.ts"
import { OutboxRelayService } from "../outbox-relay.service.ts"
import { MemoryOwedEvents } from "../testing/index.ts"
import type { BusOutboxRow, BusStorePort } from "../types.ts"
import { NatsJetStreamTransportAdapter } from "./nats-jetstream.adapter.ts"

const docker = (...args: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync("docker", args, { encoding: "utf8" })
const skip = docker("version", "--format", "{{.Server.Version}}").status === 0 ? false : "docker does not answer"
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const OUTAGE_MS = 60_000

/** A free port the container keeps over a stop and a start (a port docker picks changes). */
const freePort = (): Promise<number> => new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
        const address = server.address()
        server.close(() => { resolve(typeof address === "object" && address !== null ? address.port : 0) })
    })
})

/** A real NATS with a file store that survives `docker stop`. */
const startNats = async (t: TestContext): Promise<{ container: string; server: string }> => {
    const container = `starci-bus-outage-${String(process.pid)}-${String(Date.now())}`
    const port = await freePort()
    const run = docker("run", "-d", "--name", container, "-p", `127.0.0.1:${String(port)}:4222`, "nats:2.11-alpine", "-js", "-sd", "/data")
    assert.equal(run.status, 0, run.stderr)
    t.after(() => docker("rm", "-f", "-v", container))
    const server = `nats://127.0.0.1:${String(port)}`
    const probe: NatsConnection = await connect({ servers: server, waitOnFirstConnect: true, maxReconnectAttempts: 60, reconnectTimeWait: 500 })
    await probe.close()
    return { container, server }
}

const until = async (done: () => boolean, ms: number): Promise<void> => {
    for (const end = Date.now() + ms; !done() && Date.now() < end;) await sleep(100)
}

/** The outbox and the inbox of an app, in memory. */
class MemoryStore implements BusStorePort {
    readonly rows: BusOutboxRow[] = []
    readonly owed = new MemoryOwedEvents()
    readonly #claimed = new Set<string>()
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

describe("a NATS outage", { skip }, () => {
    it("of 60 seconds loses no event and handles none twice", { timeout: 240_000 }, async (t) => {
        const { container, server } = await startNats(t)
        const lost: BusError[] = []
        const adapter = new NatsJetStreamTransportAdapter({ servers: [server], stream: "SPEC", onClosed: (error) => lost.push(error) })
        const store = new MemoryStore()
        const relay = new OutboxRelayService(store, adapter, { sender: "orders", pollIntervalMs: 500 })
        const inbox = new InboxDeduplicator(store)
        const handled: string[] = []
        let next = 0
        const publish = async (count: number): Promise<void> => {
            for (let index = 0; index < count; index += 1) {
                next += 1
                const id = `e${String(next)}`
                await store.writeOutbox(undefined, { id, topic: "orders.paid", version: 1, payload: { id }, dedupeKey: id, correlationId: "c", occurredAt: new Date().toISOString(), consumers: ["reactor.orders.paid"] })
            }
        }
        await relay.onModuleInit()
        t.after(() => relay.onModuleDestroy())
        await adapter.subscribe("orders.paid", "reactor.orders.paid", async (delivery) => {
            await inbox.runOnce({}, "reactor.orders.paid", delivery.envelope.id, () => {
                handled.push(delivery.envelope.id)
                return Promise.resolve()
            })
            await delivery.ack()
        })

        await publish(5)
        await until(() => handled.length === 5, 10_000)
        assert.equal(handled.length, 5, "before the outage")

        await publish(5)
        assert.equal(docker("stop", "-t", "2", container).status, 0)
        for (const end = Date.now() + OUTAGE_MS; Date.now() < end;) { await publish(1); await sleep(5_000) }
        assert.equal(docker("start", container).status, 0)
        await until(() => handled.length >= next, 60_000)
        await publish(5)
        await until(() => handled.length >= next, 20_000)

        // Longer than the 30 seconds after which NATS delivers an unacknowledged event again.
        await sleep(35_000)
        assert.deepEqual([...handled].sort(), Array.from({ length: next }, (_, index) => `e${String(index + 1)}`).sort())
        assert.equal(store.rows.length, 0, "the outbox is empty")
        assert.deepEqual(await store.owed.close(), [], "every report arrived")
        assert.deepEqual(lost, [])
    })

    it("a consumer that is gone for good is reported once, and a shutdown is not", { timeout: 120_000 }, async (t) => {
        const { server } = await startNats(t)
        const lost: BusError[] = []
        const open = async (): Promise<NatsJetStreamTransportAdapter> => {
            const adapter = new NatsJetStreamTransportAdapter({ servers: [server], stream: "SPEC", onClosed: (error) => lost.push(error) })
            await adapter.connect()
            await adapter.subscribe("orders.paid", "one", () => Promise.resolve())
            return adapter
        }
        const quiet = await open()
        const extra = await quiet.subscribe("orders.paid", "two", () => Promise.resolve())
        await extra.unsubscribe()
        await quiet.close()
        await sleep(500)
        assert.equal(lost.length, 0)

        const adapter = await open()
        const admin = await connect({ servers: server })
        await (await admin.jetstreamManager()).streams.delete("SPEC")
        await admin.close()
        await until(() => lost.length > 0, 60_000)
        await sleep(500)
        assert.deepEqual(lost.map((error) => error.code), [BUS_ERROR_CODES.TransportClosed])
        assert.equal(lost[0]?.params.consumer, "one")
        await adapter.close()
    })
})
