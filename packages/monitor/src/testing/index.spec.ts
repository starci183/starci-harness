import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { counter, gauge, histogram } from "../metrics/definition.ts"
import type { Monitor } from "../ports.ts"
import { createTestMonitor } from "./index.ts"

const UNLOCK = histogram({ name: "next_purchase_unlock_seconds", help: "From the money to the course", labels: { outcome: ["ok", "failed"] }, buckets: [1, 5] })
const GAMES = counter({ name: "arcade_games_ended_total", help: "Games that ended", labels: { end: ["normal", "cut"] } })
const DAYS = gauge({ name: "shop_license_days_remaining", help: "Days left" })
const PLACES = gauge({ name: "shop_seats_taken", help: "Seats", labels: { plan: ["dev", "pro"] } })

describe("createTestMonitor", () => {
    it("answers what the code recorded", async () => {
        const monitor = createTestMonitor()
        const port: Monitor = monitor
        port.observe(UNLOCK, { outcome: "ok" }, 3)
        port.count(GAMES, { end: "cut" })
        port.count(GAMES, { end: "cut" }, 2)
        port.count(GAMES, { end: "normal" })
        const cause = new Error("mail")
        port.report(cause, { event: "purchase.receipt-failed" })
        assert.deepEqual(monitor.observed(UNLOCK), [{ labels: { outcome: "ok" }, value: 3 }])
        assert.equal(monitor.counted(GAMES, { end: "cut" }), 3)
        assert.equal(monitor.counted(GAMES), 4)
        assert.deepEqual(monitor.reported(), [{ cause, event: "purchase.receipt-failed" }])
        assert.equal(await port.outbound("payments", "create", () => Promise.resolve(7)), 7)
    })

    it("scrapes what was set last and what the reads answer", async () => {
        const monitor = createTestMonitor()
        monitor.set(DAYS, {}, 9)
        monitor.set(DAYS, {}, 8)
        assert.deepEqual(await monitor.scrape(DAYS), [{ labels: {}, value: 8 }])
        monitor.read(PLACES, () => [{ labels: { plan: "pro" }, value: 2 }])
        monitor.read(PLACES, () => Promise.resolve([{ labels: { plan: "pro" }, value: 3 }]))
        monitor.read(PLACES, () => undefined)
        assert.deepEqual(await monitor.scrape(PLACES), [{ labels: { plan: "pro" }, value: 5 }])
    })

    it("refuses what the real one would record as other", () => {
        const monitor = createTestMonitor([UNLOCK])
        assert.throws(() => { monitor.observe(UNLOCK, JSON.parse("{\"outcome\":\"maybe\"}") as { outcome: "ok" }, 1) }, /not in the list of label outcome/u)
        assert.throws(() => { monitor.observe(UNLOCK, {} as { outcome: "ok" }, 1) }, /label outcome is missing/u)
        assert.throws(() => { monitor.observe(UNLOCK, { outcome: "ok", id: "7" } as { outcome: "ok" }, 1) }, /label id is not declared/u)
        assert.throws(() => { monitor.observe(UNLOCK, { outcome: "ok" }, Number.NaN) }, /no number/u)
        assert.throws(() => { monitor.count(GAMES, { end: "cut" }) }, /not among the metrics/u)
        assert.throws(() => { createTestMonitor().count(GAMES, { end: "cut" }, -1) }, /only grows/u)
    })
})
