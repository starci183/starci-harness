import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { vitalsBody } from "../src/browser/vitals.contract.ts"
import { BUS_CATALOG, CATALOG, JOBS_CATALOG } from "../src/metrics/catalog.ts"
import { docker, network, start, sweep, until } from "./containers.ts"
import { startShop } from "./shop.ts"
import type { Shop } from "./shop.ts"

/** The pin of `contexts/package/stack/pins.yaml`. */
const PROMETHEUS = "prom/prometheus:v3.15.1@sha256:fa3302279710be2f21a8301ec17a8b4f2301fd829bd113839b3b6b02b6f191a2"

let shop: Shop
let metrics = ""
let prometheus = ""
let folder = ""
let settings: Readonly<Record<string, string>> = {}

const freePort = async (): Promise<number> => {
    const server = createServer()
    await new Promise<void>((resolve) => { server.listen(0, () => { resolve() }) })
    const { port } = server.address() as AddressInfo
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    return port
}

/** The value Prometheus holds for an expression; undefined when it knows no such series. */
const ask = async (expression: string): Promise<number | undefined> => {
    const response = await fetch(`${prometheus}/api/v1/query?query=${encodeURIComponent(expression)}`)
    const body = await response.json() as { readonly data: { readonly result: readonly { readonly value: readonly [number, string] }[] } }
    const [first] = body.data.result
    return first === undefined ? undefined : Number(first.value[1])
}

const holds = (expression: string, value: number): Promise<void> => until(`${expression} = ${String(value)} in Prometheus`, async () => (await ask(expression)) === value, 30_000)

const visit = async (path: string, init?: RequestInit): Promise<number> => {
    const response = await fetch(`${shop.url}${path}`, init)
    await response.text()
    return response.status
}

before(async () => {
    await sweep()
    folder = await mkdtemp(join(tmpdir(), "monitor-prometheus-"))
    const net = await network()
    const password = randomBytes(16).toString("hex")
    const postgres = await start({ image: "postgres:17-alpine", network: net, alias: "db", port: 5432, env: { POSTGRES_PASSWORD: password } })
    await until("Postgres", () => docker("exec", "--env", `PGPASSWORD=${password}`, postgres.id, "psql", "-h", "127.0.0.1", "-U", "postgres", "-c", "select 1").then(() => true, () => false))
    const port = String(await freePort())
    settings = { SHOP_DATABASE: `postgres://postgres:${password}@127.0.0.1:${String(postgres.port)}/postgres`, METRICS_PORT: port }
    shop = await startShop(settings)
    metrics = `http://127.0.0.1:${port}/metrics`
    const config = { global: { scrape_interval: "1s", scrape_timeout: "1s" }, scrape_configs: [{ job_name: "shop", static_configs: [{ targets: [`host.docker.internal:${port}`] }] }] }
    await writeFile(join(folder, "prometheus.yml"), JSON.stringify(config))
    const server = await start({ image: PROMETHEUS, network: net, alias: "prometheus", port: 9090, flags: ["--add-host", "host.docker.internal:host-gateway", "--volume", `${folder}:/etc/prometheus:ro`] })
    prometheus = `http://127.0.0.1:${String(server.port)}`
    await until("Prometheus", () => fetch(`${prometheus}/-/ready`).then(({ ok }) => ok, () => false), 60_000)
}, { timeout: 300_000 })

after(async () => {
    await shop.stop()
    await sweep(process.pid)
    await rm(folder, { recursive: true, force: true })
})

describe("a real Prometheus and Postgres", () => {
    it("hold what the app did, under the templates of its code", async () => {
        for (const id of ["lan.nguyen@example.com", "3f2504e0-4f89-41d3-9a0c-0305e82c3301", "0912345678"]) assert.equal(await visit(`/order/${id}`), 200)
        assert.equal(await visit("/shop/broken"), 500)
        assert.equal(await visit("/people/lan.nguyen@example.com?phone=0912345678"), 404)
        assert.equal(await visit("/monitor/vitals", { method: "POST", body: vitalsBody("web", [{ name: "lcp", web: "web", page: "/orders/[id]", value: 1.2 }]) }), 204)
        shop.child.send("job")
        await holds("up", 1)
        await holds("http_server_request_duration_seconds_count{method=\"GET\",route=\"/order/:id\",status_code=\"200\"}", 3)
        await holds("http_server_request_duration_seconds_count{route=\"/shop/:what\",status_code=\"500\"}", 1)
        await holds("http_server_request_duration_seconds_count{route=\"unmatched\",status_code=\"404\"}", 1)
        await holds("db_client_operation_duration_seconds_count{db=\"default\",operation=\"select\"} >= bool 3", 1)
        await holds("shop_orders_placed_total{outcome=\"ok\"}", 3)
        await holds("shop_shelves_free", 12)
        await holds("starci_errors_total{source=\"request\"}", 1)
        await holds("starci_jobs_duration_seconds_count{queue=\"orders\",job_type=\"ship\",outcome=\"parked\"}", 1)
        await holds("web_vitals_lcp_seconds_count{web=\"web\",page=\"/orders/[id]\"}", 1)
        await holds("starci_app_build_info{app=\"shop\",env=\"proof\",version=\"1.2.3\",commit=\"abc1234\"}", 1)
        await holds("db_client_connection_pending_requests{db=\"default\"}", 0)
    })

    it("keep every label as the app wrote it", async () => {
        const response = await fetch(`${prometheus}/api/v1/labels`)
        const { data } = await response.json() as { readonly data: readonly string[] }
        assert.deepEqual(data.filter((label) => label.startsWith("exported_")), [])
    })

    it("hold nobody's name, address, number or id in any label of any series", async () => {
        const response = await fetch(`${prometheus}/api/v1/series?match[]=${encodeURIComponent("{job=\"shop\"}")}`)
        const { data } = await response.json() as { readonly data: readonly Readonly<Record<string, string>>[] }
        assert.ok(data.length > 100)
        const text = JSON.stringify(data)
        for (const personal of ["lan.nguyen", "example.com", "0912345678", "3f2504e0", "/people"]) assert.ok(!text.includes(personal), personal)
    })
})

describe("the page of the metrics", () => {
    it("shows exactly the catalogue, what the app declares, and Node's own", async () => {
        const text = await (await fetch(metrics)).text()
        const shown = [...text.matchAll(/^# TYPE (\S+) /gmu)].map(([, name = ""]) => name).filter((name) => !/^(?:nodejs|process)_/u.test(name)).sort()
        const catalogue = [...Object.values(CATALOG), ...Object.values(JOBS_CATALOG), ...Object.values(BUS_CATALOG)].map(({ definition }) => definition.name)
        assert.deepEqual(shown, [...catalogue, "shop_orders_placed_total", "shop_shelves_free"].sort())
    })

    it("is not on the port the public reaches", async () => {
        assert.equal(await visit("/metrics"), 404)
    })

    it("keeps an app with an open label, or with the metrics on its own port, from starting", async () => {
        await assert.rejects(startShop({ ...settings, METRICS_PORT: "", SHOP_OPEN_LABEL: "visitor" }), /MONITOR_METRIC_INVALID/u)
        await assert.rejects(startShop({ ...settings, PORT: "9464", METRICS_PORT: "9464" }), /MONITOR_CONFIG_INVALID/u)
    })
})
