import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { CATALOG } from "./catalog.ts"
import { counter, gauge, histogram } from "./definition.ts"
import { MetricsRegistry } from "./registry.ts"

const ORDERS = counter({ name: "shop_orders_total", help: "Orders.", labels: { outcome: ["ok", "failed"] } })
const DAYS = gauge({ name: "shop_license_days", help: "Days left." })
const PLACES = gauge({ name: "shop_places_free", help: "Free places.", labels: { hall: ["north", "south"] } })
const WAIT = histogram({ name: "shop_wait_seconds", help: "Wait.", buckets: [1, 5] })

const make = (): { registry: MetricsRegistry; unknown: string[]; failed: string[]; clock: { now: number } } => {
    const unknown: string[] = []
    const failed: string[] = []
    const clock = { now: 0 }
    const registry = new MetricsRegistry({ unknown: (name) => { unknown.push(name) }, readFailed: (name) => { failed.push(name) } }, () => clock.now, 50)
    for (const metric of [ORDERS, DAYS, PLACES, WAIT]) registry.add(metric)
    return { registry, unknown, failed, clock }
}

const lines = (text: string, name: string): readonly string[] => text.split("\n").filter((line) => line.startsWith(name))

describe("the registry", () => {
    it("records a value outside its list as other, and a label that is missing too", async () => {
        const { registry } = make()
        registry.count(ORDERS.name, { outcome: "ok" }, 2)
        registry.count(ORDERS.name, { outcome: "someone@example.com" }, 1)
        registry.count(ORDERS.name, {}, 1)
        assert.deepEqual(lines(await registry.text(), "shop_orders_total"), ["shop_orders_total{outcome=\"ok\"} 2", "shop_orders_total{outcome=\"other\"} 2"])
    })

    it("names an unknown metric and refuses a second of one name", () => {
        const { registry, unknown } = make()
        registry.count("shop_ghosts_total", {}, 1)
        assert.deepEqual(unknown, ["shop_ghosts_total"])
        assert.throws(() => { registry.add(ORDERS) }, /two metrics have this name/u)
    })

    it("takes no number that is none, and no step back of a counter", async () => {
        const { registry } = make()
        registry.count(ORDERS.name, { outcome: "ok" }, -1)
        registry.set(DAYS.name, {}, Number.NaN)
        registry.observe(WAIT.name, {}, Number.POSITIVE_INFINITY)
        const text = await registry.text()
        assert.deepEqual(lines(text, "shop_orders_total"), [])
        assert.match(text, /shop_wait_seconds_count 0/u)
    })

    it("adds up the reads of one gauge and leaves out what could not be read", async () => {
        const { registry, failed, clock } = make()
        registry.read(PLACES.name, () => [{ labels: { hall: "north" }, value: 3 }])
        registry.read(PLACES.name, () => Promise.resolve([{ labels: { hall: "north" }, value: 2 }, { labels: { hall: "south" }, value: 1 }]))
        let broken = false
        registry.read(DAYS.name, () => {
            if (broken) throw new Error("the database is away")
            return [{ labels: {}, value: 12 }]
        })
        const first = await registry.text()
        assert.deepEqual(lines(first, "shop_places_free"), ["shop_places_free{hall=\"north\"} 5", "shop_places_free{hall=\"south\"} 1"])
        assert.deepEqual(lines(first, "shop_license_days"), ["shop_license_days 12"])
        broken = true
        assert.deepEqual(lines(await registry.text(), "shop_license_days"), ["shop_license_days 12"], "within ten seconds nothing is read again")
        clock.now += 10_000
        assert.deepEqual(lines(await registry.text(), "shop_license_days"), [], "an old number would say that all is well")
        assert.deepEqual(failed, ["shop_license_days"])
    })

    it("does not wait for a read that never answers", async () => {
        const { registry, failed } = make()
        registry.read(DAYS.name, () => new Promise(() => undefined))
        await registry.text()
        assert.deepEqual(failed, ["shop_license_days"])
    })

    it("stops taking new names of a label at the most its rule grants", async () => {
        const { registry } = make()
        registry.addCatalog({ peers: CATALOG.outboundDuration })
        for (let at = 0; at < 60; at += 1) registry.observe(CATALOG.outboundDuration.definition.name, { peer: `peer-${String(at)}`, operation: "get", outcome: "ok" }, 0.1)
        const counted = lines(await registry.text(), "starci_http_client_duration_seconds_count")
        assert.equal(counted.length, 51)
        assert.ok(counted.includes("starci_http_client_duration_seconds_count{peer=\"other\",operation=\"get\",outcome=\"ok\"} 10"))
    })
})
