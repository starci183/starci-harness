import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import type { OwedEvents } from "../owed-events.ts"
import type { DomainEventEnvelope } from "../types.ts"

const LIMIT = 1_000
const past = (): Date => new Date(Date.now() - 60_000)
const later = (): Date => new Date(Date.now() + 60_000)

/**
 * Verifies that a store of an app follows events as the package needs it: run it against the real database of the outbox. It uses consumers and events of its own and closes them.
 */
export const verifyOwedEventsContract = async (owed: OwedEvents): Promise<void> => {
    const run = randomUUID()
    const [one, two] = [`contract-one-${run}`, `contract-two-${run}`]
    const envelopeOf = (name: string): DomainEventEnvelope =>
        ({ id: `${name}-${run}`, topic: "contract.owed", version: 1, payload: { name }, dedupeKey: `contract:${name}-${run}`, correlationId: run, occurredAt: "2026-01-01T00:00:00.000Z" })
    const [first, second] = [envelopeOf("first"), envelopeOf("second")]
    const taken = async (): Promise<readonly string[]> =>
        (await owed.take(later(), LIMIT)).filter(({ consumer }) => consumer === one || consumer === two).map(({ envelope, consumer }) => `${envelope.id} ${consumer}`).sort()
    const untold = async (): Promise<readonly { readonly id: string; readonly known: boolean }[]> =>
        (await owed.untold(later(), LIMIT)).filter(({ consumer }) => consumer === one || consumer === two).map(({ envelope, known }) => ({ id: envelope.id, known }))
    const parkedBuilds = async (): Promise<readonly string[]> => (await owed.parked()).filter(({ consumer }) => consumer === one).map(({ parkedBuild }) => parkedBuild)

    await owed.verify()

    // One row for each consumer, once; a row that was taken is held.
    await owed.open([{ envelope: first, consumers: [one, two] }], past())
    await owed.open([{ envelope: first, consumers: [one, two] }], past())
    assert.deepEqual(await taken(), [`${first.id} ${one}`, `${first.id} ${two}`].sort())
    assert.deepEqual(await taken(), [])
    assert.deepEqual(await owed.read(first.id, one), { envelope: first, consumer: one, sends: 1, tries: 0, outages: 0, resumeCount: 0 })

    // The end of one consumer leaves the other's row; the counts and the next look are kept.
    await owed.end(first.id, two)
    await owed.end(first.id, two)
    assert.equal(await owed.read(first.id, two), null)
    await owed.wait({ envelope: first, consumer: one, sends: 2, tries: 1, outages: 3, resumeCount: 0 }, past())
    assert.deepEqual(await owed.read(first.id, one), { envelope: first, consumer: one, sends: 2, tries: 1, outages: 3, resumeCount: 0 })

    // Set aside for silence: the alert is due in the same write, is held by who takes it, and a later silence of that consumer is known.
    const silent = { by: "relay", failureClass: null, reason: "no word", build: "build-1", tries: 0, resumeCount: 0 } as const
    await owed.park(first.id, one, silent)
    assert.equal(await owed.read(first.id, one), null)
    assert.deepEqual(await taken(), [])
    assert.deepEqual(await untold(), [{ id: first.id, known: false }])
    assert.deepEqual(await untold(), [])
    await owed.told(first.id, one)
    await owed.open([{ envelope: second, consumers: [one] }], past())
    await owed.park(second.id, one, silent)
    assert.deepEqual(await untold(), [{ id: second.id, known: true }])

    // What stands for each consumer: here one row under way for the second, and both events of the first set aside.
    await owed.open([{ envelope: second, consumers: [two] }], past())
    assert.deepEqual((await owed.state()).filter(({ consumer }) => consumer === one || consumer === two), [{ consumer: one, pending: 0, parked: 2 }, { consumer: two, pending: 1, parked: 0 }])
    await owed.end(second.id, two)

    // The word of the consumer replaces its silence, and needs no alert of the relay.
    await owed.park(second.id, one, { by: "consumer", failureClass: "code", reason: "Error: no", build: "build-1", tries: 0, resumeCount: 2 })
    assert.deepEqual((await owed.parked()).filter(({ eventId }) => eventId === second.id).map(({ failureClass, resumeCount }) => ({ failureClass, resumeCount })), [{ failureClass: "code", resumeCount: 2 }])

    // The same build hands nothing back; another one does, and only asks for what the consumer holds.
    assert.deepEqual(await parkedBuilds(), ["build-1", "build-1"])
    assert.equal(await owed.handBack({ eventId: first.id, consumer: two }), 0)
    assert.equal(await owed.handBack({ eventId: first.id }), 1)
    assert.deepEqual(await owed.read(first.id, one), { envelope: first, consumer: one, sends: 0, tries: 0, outages: 0, resumeCount: 1 })
    await owed.handBack({ build: "build-1" })
    assert.deepEqual(await parkedBuilds(), ["build-1"])
    await owed.handBack({ build: `build-${run}` })
    assert.equal((await owed.read(second.id, one))?.resumeCount, 2)
    await owed.park(second.id, one, silent)
    assert.equal(await owed.handBack({ consumer: one }), 1)
    assert.equal((await owed.read(second.id, one))?.resumeCount, 3)

    // Closed and listed without the payload.
    assert.deepEqual([...(await owed.close(one))].sort((left, right) => left.eventId.localeCompare(right.eventId)),
        [first, second].map(({ id, topic, correlationId, occurredAt }) => ({ eventId: id, consumer: one, topic, correlationId, occurredAt })).sort((left, right) => left.eventId.localeCompare(right.eventId)))
    assert.deepEqual(await owed.close(one), [])
}
