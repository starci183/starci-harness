import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { describe, it } from "node:test"
import { connect } from "nats"
import type { DomainEventEnvelope } from "../types.ts"
import { natsDurableName } from "./nats-durable-name.ts"
import { NatsJetStreamTransportAdapter } from "./nats-jetstream.adapter.ts"

const docker = (...args: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync("docker", args, { encoding: "utf8" })
const hasDocker = docker("version", "--format", "{{.Server.Version}}").status === 0
const IMAGE = "nats:2.11-alpine"

const envelope = (id: string): DomainEventEnvelope => ({
    id, topic: "orders.paid", version: 1, payload: { id }, dedupeKey: id, correlationId: "c", occurredAt: "2026-12-23T00:00:00.000Z",
})

describe("natsDurableName", () => {
    it("keeps every name NATS accepts", () => {
        for (const name of ["orders", "orders-paid", "orders_paid:v1", "Đơn-hàng", "a".repeat(255)]) assert.equal(natsDurableName(name), name)
    })

    it("gives a refused name one stable accepted name, and names that read alike different ones", () => {
        const refused = ["a.b", "a b", "a*b", "a>b", "a/b", "a\\b", "a\tb", "a\u0000b", "a..b", "a".repeat(256), "a".repeat(257)]
        const names = refused.map(natsDurableName)
        for (const name of names) {
            assert.match(name, /^[\w-]{1,255}$/u)
            assert.equal(natsDurableName(name), name)
        }
        assert.equal(new Set([...names, "a_b"]).size, refused.length + 1)
        assert.equal(natsDurableName("reactor.orders.paid"), "reactor_orders_paid-" + natsDurableName("reactor.orders.paid").slice(-32))
        assert.deepEqual(refused.map(natsDurableName), names)
    })
})

it("a real NATS delivers to a dotted consumer, resumes it, and keeps an existing dotless durable", { skip: hasDocker ? false : "docker does not answer", timeout: 180_000 }, async (t) => {
    const container = `starci-bus-spec-${String(process.pid)}-${String(Date.now())}`
    const run = docker("run", "-d", "--rm", "--name", container, "-p", "127.0.0.1::4222", IMAGE, "-js")
    assert.equal(run.status, 0, run.stderr)
    t.after(() => docker("rm", "-f", container))
    const port = /:(\d+)\s*$/mu.exec(docker("port", container, "4222/tcp").stdout)?.[1] ?? ""
    const server = `nats://127.0.0.1:${port}`
    const admin = await connect({ servers: server, waitOnFirstConnect: true, maxReconnectAttempts: 60, reconnectTimeWait: 500 })
    t.after(() => admin.close())
    const jsm = await admin.jetstreamManager()

    const received = async (names: readonly string[], publish: string, expected: number): Promise<string[]> => {
        const adapter = new NatsJetStreamTransportAdapter({ servers: [server], stream: "SPEC" })
        await adapter.connect()
        const got: string[] = []
        for (const name of names) {
            await adapter.subscribe("orders.paid", name, async (delivery) => {
                got.push(`${name}:${delivery.envelope.id}`)
                await delivery.ack()
            })
        }
        await adapter.publishBatch([envelope(publish)])
        for (let turn = 0; turn < 100 && got.length < expected; turn += 1) await new Promise((resolve) => setTimeout(resolve, 100))
        await new Promise((resolve) => setTimeout(resolve, 300))
        await adapter.close()
        return got.sort()
    }

    const names = ["plain", "reactor.orders.paid", "reactor_orders_paid"]
    assert.deepEqual(await received(names, "1", 3), names.map((name) => `${name}:1`).sort())
    // The second start finds its durables again: nothing is delivered twice.
    assert.deepEqual(await received(names, "2", 3), names.map((name) => `${name}:2`).sort())
    const durables = (await jsm.consumers.list("SPEC").next()).map((consumer) => consumer.name).sort()
    assert.deepEqual(durables, ["plain", natsDurableName("reactor.orders.paid"), "reactor_orders_paid"].sort())
    await assert.rejects(jsm.consumers.add("SPEC", { durable_name: "reactor.orders.paid" }), /durable name|invalid/iu)
})
