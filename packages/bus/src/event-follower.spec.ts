import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Logger } from "@nestjs/common"
import { BUS_ERROR_CODES, BUS_SCHEMA_VERSION, BusError, EVENT_LADDER, FOLLOW_WAITS_MS, databaseOwedEvents } from "./index.ts"
import type { BusOutboxRow, DeliveryReport, EventAlert, MessageTransportAdapter, RepeatedEvent } from "./index.ts"
import { EventFollower } from "./event-follower.ts"
import type { EventFollowerOptions } from "./event-follower.ts"
import { LoggedEventAlerts } from "./adapters/event-alerts.ts"
import { MemoryOwedEvents, verifyOwedEventsContract } from "./testing/index.ts"

const rowOf = (id: string, consumers: readonly string[] = ["access"]): BusOutboxRow =>
    ({ id, topic: "orders.paid", version: 1, payload: { id }, dedupeKey: `paid:${id}`, correlationId: "c", occurredAt: "2026-12-25T00:00:00.000Z", consumers })

/** A follower over rows in memory, on a clock that only moves when it is told to. */
const following = async (options: EventFollowerOptions = {}) => {
    const clock = { now: Date.now() }
    const owed = new MemoryOwedEvents(() => new Date(clock.now))
    const sent: RepeatedEvent[] = []
    const alerts: EventAlert[] = []
    const errors: unknown[] = []
    const state: { hear: (report: DeliveryReport) => Promise<void>; away: boolean; down: boolean; refused: string | null } =
        { hear: () => Promise.resolve(), away: false, down: false, refused: null }
    const transport: MessageTransportAdapter = {
        probe: () => (state.down ? Promise.reject(new BusError(BUS_ERROR_CODES.TransportNotConnected)) : Promise.resolve()),
        publishBatch: () => Promise.resolve(),
        subscribe: () => Promise.resolve({ unsubscribe: () => Promise.resolve() }),
        hearReports: (_sender, hear) => { state.hear = hear; return Promise.resolve() },
        sendAgain: (event) => {
            if (state.away || event.envelope.id === state.refused) return Promise.reject(new BusError(BUS_ERROR_CODES.TransportNotConnected))
            sent.push(event)
            return Promise.resolve()
        },
    }
    const follower = new EventFollower(owed, transport, {
        build: "build-1", alerts: { raise: (alert) => { alerts.push(alert); return Promise.resolve() } }, onError: (error) => { errors.push(error) }, now: () => clock.now, ...options,
    })
    await follower.start("commerce")
    /** Looks after `ms`. */
    const after = async (ms: number): Promise<void> => {
        clock.now += ms
        await follower.look(100)
    }
    return { owed, sent, alerts, errors, state, follower, after }
}

describe("an event its consumer is owed", () => {
    it("is sent again to that consumer alone after each wait, then set aside, and the silence is told of once", async () => {
        const { sent, alerts, follower, after } = await following()
        await follower.open([rowOf("e1", ["access", "mail"]), rowOf("e2")])
        await follower.hear({ eventId: "e1", consumer: "mail", outcome: "handled" })
        await after((FOLLOW_WAITS_MS[0] ?? 0) - 1_000)
        assert.equal(sent.length, 0)
        await after(1_000)
        assert.deepEqual(sent.map(({ envelope, consumer, send }) => [envelope.id, consumer, send]), [["e1", "access", 2], ["e2", "access", 2]])
        for (const wait of FOLLOW_WAITS_MS.slice(1)) await after(wait)
        assert.equal(sent.length, 2 * (FOLLOW_WAITS_MS.length - 1))
        assert.deepEqual(alerts.map((alert) => (alert.kind === "consumer-silent" ? [alert.consumer, alert.events, alert.eventId] : alert.kind)), [["access", 2, "e1"]])
        await follower.open([rowOf("e3")])
        for (const wait of FOLLOW_WAITS_MS) await after(wait)
        assert.equal(alerts.length, 1)
    })

    it("waits longer for word than a consumer needs for all its tries", () => {
        assert.ok((FOLLOW_WAITS_MS[0] ?? 0) > EVENT_LADDER.pausesMs.reduce((sum, pause) => sum + pause, 0))
    })

    it("does not count a send that did not leave, and looks again after a minute", async () => {
        const { owed, sent, state, follower, after } = await following()
        await follower.open([rowOf("e1")])
        state.away = true
        await assert.rejects(after(FOLLOW_WAITS_MS[0] ?? 0), BusError)
        assert.equal((await owed.read("e1", "access"))?.sends, 1)
        state.away = false
        await after(59_000)
        assert.equal(sent.length, 0)
        await after(1_000)
        assert.deepEqual(sent.map(({ send }) => send), [2])
    })

    it("is not held up by another one that cannot be sent, and none is taken while the transport is away", async () => {
        const { owed, sent, state, follower, after } = await following()
        await follower.open([rowOf("e1"), rowOf("e2"), rowOf("e3")])
        state.refused = "e1"
        await assert.rejects(after(FOLLOW_WAITS_MS[0] ?? 0), BusError)
        await after(1_000)
        assert.deepEqual(sent.map(({ envelope }) => envelope.id), ["e2", "e3"])
        state.refused = null
        state.down = true
        await after(60_000)
        assert.equal((await owed.take(new Date(), 100)).length, 1, "it was taken during the outage")
    })

    it("refuses a row that names no consumer and follows nothing of its batch", async () => {
        const { owed, follower } = await following()
        await assert.rejects(follower.open([rowOf("e0"), rowOf("e1", [])]), (error: unknown) => (error as { code?: string }).code === "BUS_NO_CONSUMER")
        assert.deepEqual(await owed.close(), [])
    })

    it("pauses after a failure a consumer leaves to the relay, sets it aside after the last try, and an outage uses up none", async () => {
        const { sent, alerts, follower, after } = await following()
        await follower.open([rowOf("e1")])
        const fail = (failureClass: "code" | "transient"): Promise<void> => follower.hear({ eventId: "e1", consumer: "access", outcome: "failed", failureClass, reason: "Error: no" })
        for (let count = 0; count < 20; count += 1) {
            await fail("transient")
            await after(EVENT_LADDER.outageLongestMs)
        }
        assert.equal(sent.length, 20)
        assert.equal(alerts.length, 0)
        for (const pause of EVENT_LADDER.pausesMs) {
            await fail("code")
            await after(pause - 1)
            const before: number = sent.length
            await after(1)
            assert.equal(sent.length, before + 1)
        }
        await fail("code")
        await after(0)
        assert.deepEqual(alerts.map((alert) => (alert.kind === "event-parked" ? [alert.eventId, alert.attempt, alert.reason, alert.failureClass] : alert.kind)), [["e1", 5, "Error: no", "code"]])
        await fail("code")
        await after(0)
        assert.equal(alerts.length, 1)
    })

    it("raises an alert that did not get out again, and none for what the consumer told of itself", async () => {
        const state = { reachable: false }
        const raised: EventAlert[] = []
        const { errors, follower, after } = await following({
            waitsMs: [1_000], alerts: { raise: (alert) => (state.reachable ? Promise.resolve(void raised.push(alert)) : Promise.reject(new Error("the mail is away"))) },
        })
        await follower.open([rowOf("e1"), rowOf("e2", ["mail"])])
        await follower.hear({ eventId: "e2", consumer: "mail", outcome: "parked", failureClass: "input", reason: "ORDERS_MISSING", resumeCount: 1 })
        await after(1_000)
        assert.equal(errors.length, 1)
        state.reachable = true
        await after(60_000)
        assert.deepEqual(raised.map((alert) => (alert.kind === "consumer-silent" ? alert.consumer : alert.kind)), ["access"])
    })
})

describe("the rows of owed events", () => {
    it("in memory keep the contract the database keeps", async () => {
        await verifyOwedEventsContract(new MemoryOwedEvents())
    })

    it("are refused in a database without the migration or too new for the package, and an outage is no verdict", async () => {
        const versionOf = (answer: () => Promise<readonly unknown[]>): Promise<void> => databaseOwedEvents({ call: answer }).verify()
        const isCode = (code: string) => (error: unknown): boolean => error instanceof BusError && error.code === code
        const missing = Object.assign(new Error("query failed"), { driverError: Object.assign(new Error("no function"), { code: "42883" }) })
        await assert.rejects(versionOf(() => Promise.reject(missing)), isCode(BUS_ERROR_CODES.SchemaOutdated))
        await assert.rejects(versionOf(() => Promise.resolve([{ version: BUS_SCHEMA_VERSION + 1, runs_from: BUS_SCHEMA_VERSION + 1 }])), isCode(BUS_ERROR_CODES.SchemaTooNew))
        await assert.rejects(versionOf(() => Promise.reject(new Error("no connection"))), /no connection/u)
        await versionOf(() => Promise.resolve([{ version: BUS_SCHEMA_VERSION + 1, runs_from: BUS_SCHEMA_VERSION }]))
    })
})

describe("LoggedEventAlerts", () => {
    it("writes one line for a consumer that was never heard", async (t) => {
        const lines: string[] = []
        const note = (message: unknown): void => { lines.push(String(message)) }
        Logger.overrideLogger({ log: note, warn: note, error: note })
        t.after(() => { Logger.overrideLogger(["error", "warn", "log"]) })
        await new LoggedEventAlerts().raise({ kind: "consumer-silent", consumer: "access", events: 2, eventId: "e1", topic: "orders.paid", correlationId: "c", since: new Date(0), action: "resume" })
        assert.deepEqual(lines, [`bus.silent ${JSON.stringify({ consumer: "access", events: 2, eventId: "e1", topic: "orders.paid", correlationId: "c", since: new Date(0) })}`])
    })
})
