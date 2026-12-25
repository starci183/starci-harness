import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, afterEach, before, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { connect } from "nats"
import { databaseOwedEvents } from "../src/index.ts"
import { verifyOwedEventsContract } from "../src/testing/index.ts"
import { ProofProcess } from "./process.ts"
import type { ProofProcessOptions } from "./process.ts"
import { startWorld, until } from "./world.ts"
import type { ProofWorld } from "./world.ts"

const nothing = (): void => undefined

interface Names {
    readonly stream: string
    readonly topic: string
    readonly consumer: string
}

void describe("an event is followed until its consumer has handled it, on a real NATS and Postgres", () => {
    let world: ProofWorld
    const running = new Set<ProofProcess>()
    const names = (): Names => {
        const id = randomUUID().slice(0, 8)
        return { stream: `PROOF_${id}`, topic: `orders.paid-${id}`, consumer: `access-${id}` }
    }
    const open = (options: ProofProcessOptions): ProofProcess => {
        const made = new ProofProcess(world, options)
        running.add(made)
        return made
    }
    const close = async (app: ProofProcess): Promise<void> => {
        running.delete(app)
        await app.stop()
    }
    const publish = async (topic: string, consumers: readonly string[], payload: Record<string, unknown> = {}): Promise<string> => {
        const id = randomUUID()
        await world.store.writeOutbox(undefined, { id, topic, version: 1, payload, dedupeKey: `paid:${id}`, correlationId: "proof", occurredAt: new Date().toISOString(), consumers })
        return id
    }
    const sent = (id: string): Promise<void> =>
        until("NATS has the event", async () => (await world.store.pool.query("select 1 from outbox where id = $1 and sent", [id])).rowCount === 1)
    const settled = async (id: string): Promise<void> => {
        await sent(id)
        await until("nobody is owed the event any more", async () => (await world.store.owing(id)).length === 0, 20_000)
    }

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    afterEach(async () => {
        for (const app of [...running]) await close(app)
        // The rows of a case that failed would be sent by the relay of the next one, on another stream.
        await world.store.owed.close()
    })

    void it("NATS loses its data after the hand-over: the event arrives all the same, and has one effect", async () => {
        const { stream, topic, consumer } = names()
        const id = await publish(topic, [consumer])
        const old = await open({ stream }).relays()
        await sent(id)
        await close(old)
        await world.loseTransport()
        const app = await (await open({ stream }).relays()).consumes(topic, consumer, nothing)
        await until("the event is handled", async () => (await world.store.effects(consumer)).length === 1, 15_000)
        await settled(id)
        await sleep(2_000)
        assert.deepEqual(await world.store.effects(consumer), [id])
        assert.equal(app.count(consumer, id), 1)
    })

    void it("a consumer that is away gets the event once when it returns, and nothing is sent twice for it", async () => {
        const { stream, topic, consumer } = names()
        const relay = await open({ stream }).relays()
        const id = await publish(topic, [consumer])
        await sent(id)
        await sleep(2_000)
        assert.deepEqual(await world.store.owing(id), [{ consumer, sends: 1, parked: false }])
        const app = await (await open({ stream }).joins()).consumes(topic, consumer, nothing)
        await settled(id)
        assert.equal(app.count(consumer, id), 1)
        assert.equal(relay.alerts.length, 0)
    })

    void it("only the consumer that did not handle it gets it again", async () => {
        const { stream, topic, consumer } = names()
        const other = `${consumer}-other`
        const app = await (await open({ stream }).relays()).consumes(topic, other, nothing)
        const id = await publish(topic, [consumer, other])
        await until("one is done", async () => (await world.store.owing(id)).length === 1)
        await close(app)
        await world.loseTransport()
        const next = await (await (await open({ stream }).relays()).consumes(topic, other, nothing)).consumes(topic, consumer, nothing)
        await settled(id)
        assert.deepEqual([next.count(consumer, id), next.count(other, id)], [1, 0])
    })

    void it("a report that is lost only makes the event come a second time, with one effect", async () => {
        const { stream, topic, consumer } = names()
        const relay = await open({ stream }).relays()
        const app = await (await open({ stream }).joins()).consumes(topic, consumer, async () => { await sleep(500) })
        const id = await publish(topic, [consumer])
        await sent(id)
        await close(relay)
        await until("the event is handled", async () => (await world.store.effects(consumer)).length === 1)
        await sleep(500)
        const nats = await connect({ servers: world.server })
        const { purged } = await (await nats.jetstreamManager()).streams.purge(`${stream}_reports`)
        await nats.close()
        assert.equal(purged, 1)
        await open({ stream }).relays()
        await settled(id)
        assert.equal(app.count(consumer, id), 2)
        assert.deepEqual(await world.store.effects(consumer), [id])
    })

    void it("a consumer nobody runs is told of once, not once for each event, and gets all of them when it runs", async () => {
        const { stream, topic, consumer } = names()
        const relay = await open({ stream, build: "build-1" }).relays()
        const first = [await publish(topic, [consumer]), await publish(topic, [consumer])]
        await until("both are set aside", async () => (await relay.relay.awaitingFix()).length === 2, 20_000)
        const later = await publish(topic, [consumer])
        await until("the later one is set aside", async () => (await relay.relay.awaitingFix()).length === 3, 20_000)
        await sleep(1_000)
        assert.deepEqual(relay.alerts.map((alert) => (alert.kind === "consumer-silent" ? alert.consumer : alert.kind)), [consumer])
        assert.deepEqual((await world.store.owing(later)).map(({ sends }) => sends), [3])
        await close(relay)
        await world.loseTransport()
        const app = await (await open({ stream, build: "build-2" }).relays()).consumes(topic, consumer, nothing)
        for (const id of [...first, later]) await settled(id)
        assert.deepEqual([...(await world.store.effects(consumer))].sort(), [...first, later].sort())
        assert.equal(app.alerts.length, 0)
    })

    void it("an event its consumer set aside is told of once, survives a NATS that loses its data, and runs again under a new build", async () => {
        const { stream, topic, consumer } = names()
        const app = await (await open({ stream, build: "build-1" }).relays()).consumes(topic, consumer, () => { throw new Error("no such course") })
        const id = await publish(topic, [consumer])
        await until("the relay knows", async () => (await world.store.owing(id))[0]?.parked === true, 20_000)
        await sleep(2_000)
        assert.deepEqual(app.alerts.map(({ kind }) => kind), ["event-parked"])
        await close(app)
        await world.loseTransport()
        const mended = await (await open({ stream, build: "build-2" }).relays()).consumes(topic, consumer, nothing)
        await settled(id)
        assert.deepEqual(await world.store.effects(consumer), [id])
        assert.equal(mended.alerts.length, 0)
    })

    void it("a new build of the relay alone does not run again what a consumer holds set aside, and a person's word does", async () => {
        const { stream, topic, consumer } = names()
        const state = { mended: false }
        const app = await (await open({ stream, build: "build-1" }).joins()).consumes(topic, consumer, () => { if (!state.mended) throw new Error("no such course") })
        const relay = await open({ stream, build: "build-1" }).relays()
        const id = await publish(topic, [consumer])
        await until("the relay knows", async () => (await world.store.owing(id))[0]?.parked === true, 20_000)
        const tried = app.count(consumer, id)
        await close(relay)
        const next = await open({ stream, build: "build-2" }).relays()
        await until("the consumer said again that it holds it", async () => (await next.relay.awaitingFix()).some(({ eventId, parkedBuild }) => eventId === id && parkedBuild === "build-2"))
        assert.equal(app.count(consumer, id), tried)
        assert.equal(app.alerts.length, 1)
        state.mended = true
        assert.equal(await next.relay.resume({ eventId: id }), 1)
        await settled(id)
        assert.deepEqual(await world.store.effects(consumer), [id])
    })

    void it("access granted, then revoked: the grant that comes late does not open it again", async () => {
        const { stream, topic, consumer } = names()
        await world.store.pool.query("create table if not exists access (learner text primary key, open boolean not null, changed_at integer not null)")
        const learner = randomUUID()
        const held = { back: true }
        const app = await (await open({ stream }).relays()).consumes(topic, consumer, async ({ payload }) => {
            if (payload.open === true && held.back) throw new Error("not yet")
            await world.store.pool.query(
                "insert into access values ($1, $2, $3) on conflict (learner) do update set open = excluded.open, changed_at = excluded.changed_at where access.changed_at < excluded.changed_at",
                [learner, payload.open, payload.changedAt])
        })
        const granted = await publish(topic, [consumer], { open: true, changedAt: 1 })
        const revoked = await publish(topic, [consumer], { open: false, changedAt: 2 })
        await settled(revoked)
        held.back = false
        await settled(granted)
        assert.equal(app.count(consumer, granted) > 1, true)
        const { rows } = await world.store.pool.query<{ open: boolean }>("select open from access where learner = $1", [learner])
        assert.deepEqual(rows, [{ open: false }])
    })

    void it("in one process: a failing event pauses, holds up none behind it, and is set aside with one alert", async () => {
        const { topic, consumer } = names()
        const other = `${consumer}-other`
        const state = { mended: false }
        const app = await open({ build: "build-1" }).relays()
        await app.consumes(topic, other, nothing)
        const failing = { id: "" }
        await app.consumes(topic, consumer, ({ id }) => { if (id === failing.id && !state.mended) throw new Error("no such course") })
        failing.id = await publish(topic, [consumer, other])
        const fine = await publish(topic, [consumer, other])
        await settled(fine)
        await until("it is set aside", () => app.alerts.length > 0, 20_000)
        await sleep(1_000)
        assert.deepEqual(app.alerts.map((alert) => (alert.kind === "event-parked" ? [alert.eventId, alert.consumer, alert.attempt, alert.reason] : alert.kind)), [[failing.id, consumer, 5, "Error: no such course"]])
        assert.deepEqual([app.count(consumer, failing.id), app.count(other, failing.id)], [5, 1])
        state.mended = true
        assert.equal(await app.relay.resume({ eventId: failing.id }), 1)
        await settled(failing.id)
        assert.equal((await world.store.effects(consumer)).includes(failing.id), true)
    })

    void it("after a restore: what was under way is closed and listed, without its payload", async () => {
        const { stream, topic, consumer } = names()
        const relay = await open({ stream }).relays()
        const id = await publish(topic, [consumer], { secret: "x" })
        await sent(id)
        const closed = await world.store.owed.close(consumer)
        assert.deepEqual(closed.map(({ occurredAt, ...row }) => ({ ...row, dated: occurredAt !== "" })), [{ eventId: id, consumer, topic, correlationId: "proof", dated: true }])
        assert.deepEqual(await world.store.owing(id), [])
        assert.equal(relay.errors.length, 0)
    })

    void it("the functions of the migration keep the contract of the rows, as the role of the app", async () => {
        await verifyOwedEventsContract(world.store.owed)
    })

    void it("a database without the migration is refused at the start, with the file to add", async () => {
        const bare = databaseOwedEvents({ call: async (name) => (await world.store.pool.query<Record<string, unknown>>(`select * from public.${name}()`)).rows })
        await assert.rejects(bare.verify(), (error: Error) => {
            assert.equal(error.message, "BUS_CONFIG_SCHEMA_OUTDATED")
            assert.match(String(error.cause), /migrations\/0001_owed_events\.sql/u)
            return true
        })
    })
})
