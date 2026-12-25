import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { EVENT_LADDER, FOLLOW_WAITS_MS } from "../src/index.ts"
import { ProofProcess } from "./process.ts"
import { startWorld, until } from "./world.ts"

const TEN_MINUTES_MS = 10 * 60_000

void it("a consumer that is down for ten real minutes, with the waits of the package: every event is handled once, and none is sent twice", { timeout: 15 * 60_000 }, async (t) => {
    const world = await startWorld()
    t.after(() => world.stop())
    const options = { stream: "PROOF_LONG", waitsMs: FOLLOW_WAITS_MS, ladder: EVENT_LADDER }
    const [topic, consumer] = ["orders.paid", "access"]
    const relay = await new ProofProcess(world, options).relays()
    t.after(() => relay.stop())
    const publish = async (): Promise<string> => {
        const id = randomUUID()
        await world.store.writeOutbox(undefined, { id, topic, version: 1, payload: { id }, dedupeKey: `paid:${id}`, correlationId: "proof", occurredAt: new Date().toISOString(), consumers: [consumer] })
        return id
    }
    const before = await (await new ProofProcess(world, options).joins()).consumes(topic, consumer, () => undefined)
    const ids = [await publish()]
    await until("the first event is handled", async () => (await world.store.effects(consumer)).length === 1)
    await before.stop()
    const stopped = Date.now()
    while (Date.now() - stopped < TEN_MINUTES_MS) {
        ids.push(await publish())
        await sleep(60_000)
    }
    for (const id of ids.slice(1)) assert.deepEqual(await world.store.owing(id), [{ consumer, sends: 1, parked: false }])
    const back = await (await new ProofProcess(world, options).joins()).consumes(topic, consumer, () => undefined)
    t.after(() => back.stop())
    await until("nobody is owed an event any more", async () => (await world.store.pool.query("select 1 from bus.owed_events")).rowCount === 0)
    assert.deepEqual([...(await world.store.effects(consumer))].sort(), [...ids].sort())
    assert.deepEqual([...back.handed].sort(), ids.slice(1).map((id) => `${consumer} ${id}`).sort())
    assert.deepEqual([relay.alerts.length, back.alerts.length], [0, 0])
})
