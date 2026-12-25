import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { InboxDeduplicator, NatsJetStreamTransportAdapter, OutboxRelayService } from "../src/index.ts"
import type { EventAlert, NatsJetStreamAdapterOptions, ParkedEventAlert } from "../src/index.ts"
import { startWorld, until } from "./world.ts"
import type { ProofWorld } from "./world.ts"

/** The ladder of the package, sixty times faster. */
const LADDER = { tries: 5, pausesMs: [200, 400, 800, 1_600], outageFirstMs: 200, outageLongestMs: 2_000 }

type Work = (eventId: string, attempt: number) => Promise<void> | void

/** One process of an app: a relay and one consumer on the real servers, with the inbox and the work in one transaction. */
class ProofProcess {
    readonly alerts: ParkedEventAlert[] = []
    readonly errors: unknown[] = []
    /** When each delivery began, by event. */
    readonly began = new Map<string, number[]>()
    readonly adapter: NatsJetStreamTransportAdapter
    readonly #relay: OutboxRelayService
    readonly #world: ProofWorld

    constructor(world: ProofWorld, stream: string, options: Partial<NatsJetStreamAdapterOptions> = {}) {
        this.#world = world
        this.adapter = new NatsJetStreamTransportAdapter({
            servers: [world.server],
            stream,
            ladder: LADDER,
            alerts: { raise: (alert: EventAlert) => { if (alert.kind === "event-parked") this.alerts.push(alert); return Promise.resolve() } },
            onError: (error) => { this.errors.push(error) },
            onClosed: () => undefined,
            ...options,
        })
        this.#relay = new OutboxRelayService(world.store, this.adapter, { sender: "proof", pollIntervalMs: 100 })
    }

    async start(topic: string, consumer: string, work: Work): Promise<this> {
        const inbox = new InboxDeduplicator(this.#world.store)
        await this.#relay.onModuleInit()
        await this.adapter.subscribe(topic, consumer, async ({ envelope: { id } }) => {
            const began = this.began.get(id) ?? []
            this.began.set(id, [...began, Date.now()])
            await inbox.runOnce(undefined, consumer, id, async (tx) => {
                await this.#world.store.effect(tx, consumer, id)
                await work(id, began.length + 1)
            })
        })
        return this
    }

    count(id: string): number {
        return this.began.get(id)?.length ?? 0
    }

    stop(): Promise<void> {
        return this.#relay.onModuleDestroy()
    }
}

void describe("an event its consumer cannot handle, on a real NATS and Postgres", () => {
    let world: ProofWorld
    const running: ProofProcess[] = []
    const names = (): { readonly stream: string; readonly topic: string; readonly consumer: string } => {
        const id = randomUUID().slice(0, 8)
        return { stream: `PROOF_${id}`, topic: `orders.paid-${id}`, consumer: `reactor-${id}` }
    }
    const open = (stream: string, options: Partial<NatsJetStreamAdapterOptions> = {}): ProofProcess => {
        const made = new ProofProcess(world, stream, options)
        running.push(made)
        return made
    }
    const publish = async (topic: string, consumer: string, id: string = randomUUID()): Promise<string> => {
        await world.store.writeOutbox(undefined, { id, topic, version: 1, payload: { id }, dedupeKey: `paid:${id}`, correlationId: "proof", occurredAt: new Date().toISOString(), consumers: [consumer] })
        return id
    }

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    afterEach(async () => { for (const app of running.splice(0)) await app.stop() })

    void it("one that always fails is tried five times with growing pauses, set aside, and told once; those behind it go on", async () => {
        const { stream, topic, consumer } = names()
        const failing = await publish(topic, consumer)
        const fine = await publish(topic, consumer)
        const app = await open(stream).start(topic, consumer, (id) => { if (id === failing) throw new Error("no such course") })
        await until("the event behind it is handled", async () => (await world.store.effects(consumer)).includes(fine), 5_000)
        await until("the event is set aside", () => app.alerts.length > 0, 15_000)
        await sleep(3_000)
        assert.equal(app.count(failing), 5)
        assert.deepEqual(app.alerts.map(({ eventId, consumer: name, attempt, reason }) => ({ eventId, name, attempt, reason })), [{ eventId: failing, name: consumer, attempt: 5, reason: "Error: no such course" }])
        const began = app.began.get(failing) ?? []
        const pauses = began.slice(1).map((at, index) => at - (began[index] ?? 0))
        for (const [index, pause] of LADDER.pausesMs.entries()) assert.ok((pauses[index] ?? 0) >= pause - 20, `pause ${String(index + 1)} was ${String(pauses[index])} ms`)
        assert.deepEqual(await world.store.effects(consumer), [fine])
    })

    void it("one that fails twice and then works has one effect and no alert", async () => {
        const { stream, topic, consumer } = names()
        const id = await publish(topic, consumer)
        const app = await open(stream).start(topic, consumer, (_id, attempt) => { if (attempt < 3) throw new Error("not yet") })
        await until("the event is handled", async () => (await world.store.effects(consumer)).length === 1, 10_000)
        await sleep(1_500)
        const began = app.began.get(id) ?? []
        assert.equal(began.length, 3)
        assert.ok((began[1] ?? 0) - (began[0] ?? 0) >= 180, "it came back without a pause")
        assert.deepEqual(await world.store.effects(consumer), [id])
        assert.equal(app.alerts.length, 0)
        assert.deepEqual(await app.adapter.awaitingFix(), [])
    })

    void it("a database that is away uses up no try and is not asked in a tight loop", async () => {
        const { stream, topic, consumer } = names()
        const app = await open(stream).start(topic, consumer, () => undefined)
        const first = await publish(topic, consumer)
        await until("the first event is handled", async () => (await world.store.effects(consumer)).length === 1)
        const second = await publish(topic, consumer)
        // the relay hands the event over, then the database goes
        await until("the event is on its way", async () => (await world.store.pool.query("select 1 from outbox where not sent")).rowCount === 0)
        await until("the second event is handled", async () => (await world.store.effects(consumer)).length === 2)
        const waiting = randomUUID()
        await world.database("stop")
        await app.adapter.publishBatch([{ id: waiting, topic, version: 1, payload: { id: waiting }, dedupeKey: `paid:${waiting}`, correlationId: "proof", occurredAt: new Date().toISOString() }])
        await sleep(12_000)
        const during = app.count(waiting)
        await world.database("start")
        await until("the event is handled after the outage", async () => (await world.store.effects(consumer)).includes(waiting), 20_000)
        assert.ok(during > 5, `it was tried ${String(during)} times, not more often than the limit`)
        assert.ok(during < 20, `it was tried ${String(during)} times in twelve seconds`)
        assert.equal(app.alerts.length, 0)
        assert.deepEqual([...(await world.store.effects(consumer))].sort(), [first, second, waiting].sort())
    })

    void it("the process that dies between setting aside and the alert: the next one tells it, once, and does not run it again", async () => {
        const { stream, topic, consumer } = names()
        const id = await publish(topic, consumer)
        const build = "build-1"
        const dying = open(stream, { build, alerts: { raise: () => new Promise(() => undefined) } })
        await dying.start(topic, consumer, () => { throw new Error("no such course") })
        await until("the event is set aside", async () => (await dying.adapter.awaitingFix()).length === 1, 15_000)
        await dying.adapter.close()
        const next = await open(stream, { build }).start(topic, consumer, () => { throw new Error("no such course") })
        await until("the alert comes", () => next.alerts.length > 0, 60_000)
        await sleep(2_000)
        assert.deepEqual(next.alerts.map(({ eventId }) => eventId), [id])
        assert.equal(next.count(id), 0)
    })

    void it("a process of another build hands it back, to that consumer alone", async () => {
        const { stream, topic, consumer } = names()
        const id = await publish(topic, consumer)
        const old = await open(stream, { build: "build-1" }).start(topic, consumer, () => { throw new Error("no such course") })
        await until("the event is set aside", () => old.alerts.length === 1, 15_000)
        await old.stop()
        const other = await open(stream, { build: "build-1" }).start(topic, `${consumer}-other`, () => undefined)
        await until("the other consumer handled it", () => other.count(id) === 1)
        const same = await open(stream, { build: "build-1" }).start(topic, consumer, () => undefined)
        await sleep(2_000)
        assert.equal(same.count(id), 0, "the same build tried it again")
        await same.stop()
        const mended = await open(stream, { build: "build-2" }).start(topic, consumer, () => undefined)
        await until("the event is handled", async () => (await world.store.effects(consumer)).length === 1)
        await sleep(1_000)
        assert.deepEqual(await world.store.effects(consumer), [id])
        assert.equal(other.count(id), 1, "the other consumer got it a second time")
        assert.deepEqual(await mended.adapter.awaitingFix(), [])
    })

    void it("a person hands it back, twice in a row, and it has one effect", async () => {
        const { stream, topic, consumer } = names()
        const id = await publish(topic, consumer)
        const state = { mended: false }
        const app = await open(stream).start(topic, consumer, () => { if (!state.mended) throw new Error("no such course") })
        await until("the event is set aside", () => app.alerts.length === 1, 15_000)
        state.mended = true
        assert.equal(await app.adapter.resume({ eventId: id }), 1)
        assert.equal(await app.adapter.resume({ eventId: id }).then(() => true), true)
        await until("the event is handled", async () => (await world.store.effects(consumer)).length === 1)
        await sleep(1_000)
        assert.deepEqual(await world.store.effects(consumer), [id])
        assert.equal(await app.adapter.resume({ eventId: id }), 0)
        assert.equal(app.alerts.length, 1)
    })

    void it("an event sent twice has one effect", async () => {
        const { stream, topic, consumer } = names()
        const app = await open(stream).start(topic, consumer, () => undefined)
        const id = randomUUID()
        const envelope = { id, topic, version: 1, payload: { id }, correlationId: "proof", occurredAt: new Date().toISOString() }
        await app.adapter.publishBatch([{ ...envelope, dedupeKey: `first:${id}` }, { ...envelope, dedupeKey: `second:${id}` }])
        await until("both arrive", () => app.count(id) === 2)
        assert.deepEqual(await world.store.effects(consumer), [id])
    })
})
