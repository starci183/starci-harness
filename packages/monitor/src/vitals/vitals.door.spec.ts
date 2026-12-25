import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { it } from "node:test"
import { vitalsBody } from "../browser/vitals.contract.ts"
import { QuietLog } from "../host.ts"
import { CATALOG } from "../metrics/catalog.ts"
import { MetricsRegistry } from "../metrics/registry.ts"
import { vitalsDoor } from "./vitals.door.ts"

it("takes what a browser sends under the listed names only, and no more than its share of a minute", async (t) => {
    const registry = new MetricsRegistry({ unknown: () => undefined, readFailed: () => undefined }, () => 0)
    registry.addCatalog(CATALOG)
    const settled: string[] = []
    let now = 0
    const log = new QuietLog({ info: () => undefined, warn: () => undefined }, () => now)
    const server = createServer(vitalsDoor({ web: ["/orders/[id]"] }, { registry, log, now: () => now, settled: (outcome) => { settled.push(outcome) } }))
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", () => { resolve() }) })
    t.after(() => { server.close() })
    const send = async (web: string, page: string, value: number): Promise<number> => {
        const answer = await fetch(`http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`, { method: "POST", body: vitalsBody(web, [{ name: "lcp", web, page, value }]) })
        return answer.status
    }
    assert.equal(await send("web", "/orders/[id]", 1.2), 204)
    assert.equal(await send("web", "/orders/a@b.vn", 1), 204)
    assert.equal(await send("someone", "/orders/[id]", 9999), 204)
    const lines = (await registry.text()).split("\n")
    assert.deepEqual(lines.filter((line) => line.startsWith("web_vitals_lcp_seconds_count")), [
        "web_vitals_lcp_seconds_count{web=\"web\",page=\"/orders/[id]\"} 1",
        "web_vitals_lcp_seconds_count{web=\"web\",page=\"other\"} 1",
        "web_vitals_lcp_seconds_count{web=\"other\",page=\"other\"} 1",
    ])
    for (let sent = 3; sent < 305; sent += 1) await send("web", "/orders/[id]", 1)
    assert.equal(settled.filter((outcome) => outcome === "sent").length, 300)
    now = 60_000
    await send("web", "/orders/[id]", 1)
    assert.equal(settled.filter((outcome) => outcome === "sent").length, 301)
})
