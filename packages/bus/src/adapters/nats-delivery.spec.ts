import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Logger } from "@nestjs/common"
import { DomainError } from "@starci/common"
import { BUS_ERROR_CODES, BusError } from "../errors.ts"
import type { BusRun, DeliveryReport, EventAlert, MessageDelivery } from "../types.ts"
import { ledgerKey, ledgerName, MemoryDeliveryLedger, parseRecord } from "./delivery-ledger.ts"
import type { DeliveryLedger, DeliveryRecord } from "./delivery-ledger.ts"
import { LoggedEventAlerts } from "./event-alerts.ts"
import { NatsDelivery } from "./nats-delivery.ts"
import type { NatsDeliveryOptions, NatsMessageLike } from "./nats-delivery.ts"
import { EVENT_LADDER } from "./redelivery.policy.ts"

class OrdersError extends DomainError<"ORDERS_MISSING"> {}

const away = (): Error => Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })

/** One consumer over a ledger in memory; `send` hands it a message and answers what became of it. */
const consumerOf = (handler: (delivery: MessageDelivery) => Promise<void>, options: Partial<NatsDeliveryOptions> = {}) => {
    const ledger = new MemoryDeliveryLedger()
    const alerts: EventAlert[] = []
    const reports: { readonly reportTo: string; readonly report: DeliveryReport }[] = []
    const errors: unknown[] = []
    const delivery = new NatsDelivery({
        consumer: "reactor.orders",
        durable: "reactor-orders",
        topic: "orders.paid",
        handler,
        ledger: () => Promise.resolve(ledger),
        ladder: EVENT_LADDER,
        alerts: { raise: (alert) => { alerts.push(alert); return Promise.resolve() } },
        build: "build-1",
        onError: (error) => { errors.push(error) },
        report: (reportTo, report) => { reports.push({ reportTo, report }) },
        ...options,
    })
    const send = async (message: Partial<Pick<NatsMessageLike, "redelivered" | "onlyFor" | "resumeCount" | "reportTo">> = {}, id = "e1"): Promise<string> => {
        const said: string[] = []
        const body = { id, topic: "orders.paid", version: 1, payload: { id }, dedupeKey: `paid:${id}`, correlationId: "c", occurredAt: "2026-12-25T00:00:00.000Z" }
        await delivery.take({
            data: new TextEncoder().encode(JSON.stringify(body)),
            ...message,
            ack: () => { said.push("ack") },
            nak: (millis) => { said.push(`nak ${String(millis)}`) },
            term: () => { said.push("term") },
        })
        return said.join(", ")
    }
    const record = async (id = "e1"): Promise<DeliveryRecord | null> => {
        const held = await ledger.read(ledgerKey("reactor-orders", id))
        return held === null ? null : parseRecord(held.text)
    }
    return { send, record, alerts, reports, errors, ledger }
}

const failing = (cause: unknown) => (): Promise<void> => Promise.reject(cause instanceof Error ? cause : new Error(String(cause)))

const again = { redelivered: true }

describe("the delivery of an event its consumer fails on", () => {
    it("pauses longer after each try, sets the event aside after the fifth and tells of it once", async () => {
        const { send, record, alerts, errors } = consumerOf(failing(new OrdersError({ code: "ORDERS_MISSING" })))
        assert.equal(await send(), "nak 1000")
        assert.equal(await send(again), "nak 10000")
        assert.equal(await send(again), "nak 60000")
        assert.equal(await send(again), "nak 600000")
        assert.equal(await send(again), "term")
        assert.deepEqual(alerts, [{
            kind: "event-parked", eventId: "e1", topic: "orders.paid", consumer: "reactor.orders", failureClass: "input", reason: "ORDERS_MISSING", correlationId: "c", payload: { id: "e1" },
            attempt: 5, resumeCount: 0, build: "build-1", action: "resume",
        }])
        assert.equal(errors.length, 5)
        assert.notEqual((await record())?.parked?.alertedAt, null)
        assert.equal(await send(again), "term", "a copy that comes late ends without a word")
        assert.equal(await send(), "term", "so does a second message of the same event")
        assert.equal(alerts.length, 1)
    })

    it("tells the metrics once how each delivery ended, with the cause of a failure", async () => {
        const runs: BusRun[] = []
        const metrics = { settled: (run: BusRun): void => { runs.push(run) }, state: (): void => undefined }
        const told = (): readonly unknown[] => runs.splice(0).map(({ event, consumer, outcome, correlationId, cause, seconds }) => {
            assert.equal(seconds >= 0, true)
            return [event, consumer, outcome, correlationId, cause]
        })
        const wrong = new Error("no")
        const failed = consumerOf(failing(wrong), { metrics, ladder: { ...EVENT_LADDER, tries: 2 } })
        await failed.send()
        await failed.send(again)
        assert.deepEqual(told(), [["orders.paid", "reactor.orders", "retried", "c", wrong], ["orders.paid", "reactor.orders", "parked", "c", wrong]])
        await failed.send(again)
        assert.deepEqual(told(), [], "an event that is set aside already is no delivery")
        const outage = away()
        await consumerOf(failing(outage), { metrics }).send()
        await consumerOf(() => Promise.resolve(), { metrics }).send()
        await consumerOf((delivery) => delivery.nack(false), { metrics }).send()
        assert.deepEqual(told().map((run) => (run as unknown[]).slice(2)), [["retried", "c", outage], ["done", "c", undefined], ["dropped", "c", undefined]])
    })

    it("goes on when the metrics fail", async () => {
        const broken = new Error("no metrics")
        const { send, errors } = consumerOf(() => Promise.resolve(), { metrics: { settled: () => { throw broken }, state: () => undefined } })
        assert.equal(await send(), "ack")
        assert.deepEqual(errors, [broken])
    })

    it("costs the ledger nothing while nothing fails, and forgets an event that worked in the end", async () => {
        const state = { fails: true }
        const { send, record, ledger } = consumerOf(() => (state.fails ? Promise.reject(new Error("not yet")) : Promise.resolve()))
        await send()
        assert.equal((await record())?.tries, 1)
        state.fails = false
        assert.equal(await send(again), "ack")
        assert.equal(await send({}, "e2"), "ack")
        assert.deepEqual(await ledger.keys(), [])
    })

    it("uses up no try when the failure passes by itself, also one the inbox reports", async () => {
        const causes = [away(), new BusError(BUS_ERROR_CODES.StoreFailed, { cause: away() })]
        for (const cause of causes) {
            const { send, record, alerts } = consumerOf(failing(cause))
            assert.equal(await send(), "nak 1000")
            const answers: string[] = []
            for (let count = 0; count < 11; count += 1) answers.push(await send(again))
            assert.deepEqual(answers, [2, 4, 8, 16, 32, 64, 128, 256, 512, 600, 600].map((seconds) => `nak ${String(seconds * 1_000)}`))
            assert.equal((await record())?.tries, 0)
            assert.equal(alerts.length, 0)
        }
    })

    it("reads the cause of a consumer that hands the event back before it throws", async () => {
        const { send, record } = consumerOf(async (delivery) => {
            await delivery.nack(true)
            throw away()
        })
        assert.equal(await send(), "nak 1000")
        assert.equal((await record())?.outages, 1)
        const silent = consumerOf((delivery) => delivery.nack(true))
        assert.equal(await silent.send(), "nak 1000")
        assert.equal((await silent.record())?.tries, 1)
    })

    it("drops an event the consumer refuses for good, and leaves one alone that it acknowledged before it threw", async () => {
        const refusing = consumerOf((delivery) => delivery.nack(false))
        assert.equal(await refusing.send(), "term")
        const late = consumerOf(async (delivery) => {
            await delivery.ack()
            throw new Error("after the end")
        })
        assert.equal(await late.send(), "ack")
        assert.equal(await late.record(), null)
        assert.equal(late.errors.length, 1)
    })

    it("counts a try whose process died, and sets the event aside when all of them did", async () => {
        const { send, record, alerts } = consumerOf(() => new Promise(() => undefined))
        for (let count = 0; count < 5; count += 1) {
            void send(again)
            await new Promise((resolve) => setImmediate(resolve))
        }
        assert.equal((await record())?.tries, 5)
        assert.equal(await send(again), "term")
        assert.deepEqual(alerts.map((alert) => (alert.kind === "event-parked" ? { failureClass: alert.failureClass, attempt: alert.attempt } : alert.kind)), [{ failureClass: "code", attempt: 5 }])
    })

    it("tells again of an event whose alert did not get out, and does not run it", async () => {
        const state = { runs: 0, reachable: false }
        const alerts: string[] = []
        const { send, errors } = consumerOf(() => { state.runs += 1; return Promise.reject(new Error("no")) }, {
            ladder: { ...EVENT_LADDER, tries: 1 },
            alerts: { raise: (alert) => (state.reachable ? Promise.resolve(void alerts.push(alert.kind === "event-parked" ? alert.eventId : alert.kind)) : Promise.reject(new Error("the mail is away"))) },
        })
        assert.match(await send(), /^nak (?:[345]\d{4})$/u)
        assert.match(await send(again), /^nak (?:[345]\d{4})$/u)
        state.reachable = true
        assert.equal(await send(again), "term")
        assert.equal(await send(again), "term")
        assert.deepEqual(alerts, ["e1"])
        assert.equal(state.runs, 1)
        assert.equal(errors.length, 3)
    })

    it("waits, without a try, while the ledger cannot be reached or another process wrote first", async () => {
        const unreachable: DeliveryLedger = { read: () => Promise.reject(new Error("no answer")), write: () => Promise.reject(new Error("no answer")), remove: () => Promise.resolve(), keys: () => Promise.resolve([]) }
        const { send, alerts, errors } = consumerOf(failing(new Error("no")), { ledger: () => Promise.resolve(unreachable), ladder: { ...EVENT_LADDER, tries: 1 } })
        assert.match(await send(), /^nak (?:[5-9]\d{3}|1[0-5]\d{3})$/u)
        assert.equal(errors.length, 2)
        const memory = new MemoryDeliveryLedger()
        const raced: DeliveryLedger = { read: () => Promise.resolve(null), write: async (key, text, revision) => { await memory.write(key, "other", 0); return memory.write(key, text, revision) }, remove: () => Promise.resolve(), keys: () => Promise.resolve([]) }
        const loser = consumerOf(failing(new Error("no")), { ledger: () => Promise.resolve(raced), ladder: { ...EVENT_LADDER, tries: 1 } })
        assert.match(await loser.send(), /^nak /u)
        assert.equal(alerts.length + loser.alerts.length, 0)
    })

    it("runs an event that was handed back from its first try on, and passes by one that is for another consumer", async () => {
        const state = { fails: true }
        const { send, record, alerts } = consumerOf(() => (state.fails ? Promise.reject(new Error("no")) : Promise.resolve()), { ladder: { ...EVENT_LADDER, tries: 1 } })
        await send()
        assert.equal(await send({ onlyFor: "reactor-orders", resumeCount: 1 }), "term")
        assert.deepEqual(alerts.map((alert) => (alert.kind === "event-parked" ? alert.resumeCount : alert.kind)), [0, 1])
        assert.equal(await send({ onlyFor: "reactor-orders", resumeCount: 1 }), "term", "a second copy of the same hand-back does not run")
        assert.equal(alerts.length, 2)
        state.fails = false
        assert.equal(await send({ onlyFor: "reactor-orders", resumeCount: 2 }), "ack")
        assert.equal(await record(), null)
        state.fails = true
        assert.equal(await send({ onlyFor: "reactor-mail", resumeCount: 1 }), "ack")
        assert.equal(await record(), null)
    })
})

describe("the report of a consumer", () => {
    it("says how it left the event, only where a relay asks for it, and says nothing of a try that comes again", async () => {
        const state: { act: (delivery: MessageDelivery) => Promise<void> } = { act: () => Promise.resolve() }
        const { send, reports } = consumerOf((delivery) => state.act(delivery), { ladder: { ...EVENT_LADDER, tries: 2 } })
        await send()
        assert.equal(reports.length, 0)
        const reportTo = "SPEC_reports.commerce"
        await send({ reportTo })
        state.act = (delivery) => delivery.nack(false)
        await send({ reportTo }, "e2")
        state.act = () => Promise.reject(new OrdersError({ code: "ORDERS_MISSING" }))
        await send({ reportTo }, "e3")
        assert.equal(reports.length, 2)
        await send({ redelivered: true, reportTo }, "e3")
        const word = { eventId: "e3", consumer: "reactor.orders", outcome: "parked", failureClass: "input", reason: "ORDERS_MISSING", resumeCount: 0 }
        assert.deepEqual(reports, [
            { eventId: "e1", consumer: "reactor.orders", outcome: "handled" }, { eventId: "e2", consumer: "reactor.orders", outcome: "dropped" }, word,
        ].map((report) => ({ reportTo, report })))
        state.act = () => Promise.reject(new Error("it must not run"))
        assert.equal(await send({ onlyFor: "reactor-orders", reportTo }, "e3"), "term", "one that is sent again finds it set aside")
        assert.deepEqual(reports.at(-1)?.report, word)
    })
})

describe("the ledger of deliveries", () => {
    it("names a bucket and its keys with what NATS takes, and reads back only what it wrote", () => {
        assert.equal(ledgerName("STARCI_EVENTS"), "STARCI_EVENTS_deliveries")
        assert.equal(ledgerName("a b.c"), "a_b_c_deliveries")
        assert.equal(ledgerKey("reactor", "e1"), "reactor.e1")
        assert.match(ledgerKey("đơn hàng", "a b"), /^[0-9a-f]{64}\.[0-9a-f]{64}$/u)
        assert.throws(() => parseRecord("{}"), TypeError)
    })
})

describe("LoggedEventAlerts", () => {
    it("writes one line with the ids and without the payload", async (t) => {
        const lines: string[] = []
        const note = (message: unknown): void => { lines.push(String(message)) }
        Logger.overrideLogger({ log: note, warn: note, error: note })
        t.after(() => { Logger.overrideLogger(["error", "warn", "log"]) })
        const { send } = consumerOf(failing(new Error("no such course")), { alerts: new LoggedEventAlerts(), ladder: { ...EVENT_LADDER, tries: 1 } })
        assert.equal(await send(), "term")
        assert.deepEqual(lines, [`bus.parked ${JSON.stringify({ eventId: "e1", topic: "orders.paid", consumer: "reactor.orders", failureClass: "code", reason: "Error: no such course", correlationId: "c", attempt: 1, resumeCount: 0 })}`])
    })
})
