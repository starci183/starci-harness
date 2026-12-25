import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import { docker, network, start, sweep, until } from "./containers.ts"
import { startShop } from "./shop.ts"
import type { Shop } from "./shop.ts"

/** The pin of `contexts/package/stack/pins.yaml`. */
const TEMPO = "grafana/tempo:2.9.5@sha256:785fd6c81d7f26ff0973208cd7093ac6030e13946c288612ff32f02416941d3a"

interface Span { readonly name: string; readonly kind: string; readonly traceId: string; readonly spanId: string; readonly parentSpanId?: string }
interface Line { readonly traceId?: string; readonly spanId?: string; readonly correlationId?: string }

let shop: Shop
let query = ""
let folder = ""
const lines: Line[] = []

const spansOf = async (traceId: string): Promise<readonly Span[]> => {
    const response = await fetch(`${query}/api/traces/${traceId}`)
    if (!response.ok) return []
    const body = await response.json() as { readonly batches?: readonly { readonly scopeSpans: readonly { readonly spans: readonly Span[] }[] }[] }
    return (body.batches ?? []).flatMap(({ scopeSpans }) => scopeSpans.flatMap(({ spans }) => spans))
}

const lineOf = async (correlationId: string, count: number): Promise<readonly Line[]> => {
    const ofId = (): readonly Line[] => lines.filter((line) => line.correlationId === correlationId)
    await until(`${String(count)} lines of the log`, () => ofId().length >= count)
    return ofId()
}

before(async () => {
    await sweep()
    folder = await mkdtemp(join(tmpdir(), "monitor-tempo-"))
    const config = (await readFile(new URL("../../../infra/vps/monitor/tempo.yaml", import.meta.url), "utf8")).replace("{{retention.hours}}", "1").replace("grpc:\n          endpoint: 0.0.0.0:4317", "http:\n          endpoint: 0.0.0.0:4318")
    await writeFile(join(folder, "tempo.yaml"), config)
    const net = await network()
    const password = randomBytes(16).toString("hex")
    const postgres = await start({ image: "postgres:17-alpine", network: net, alias: "db", port: 5432, env: { POSTGRES_PASSWORD: password } })
    await until("Postgres", () => docker("exec", "--env", `PGPASSWORD=${password}`, postgres.id, "psql", "-h", "127.0.0.1", "-U", "postgres", "-c", "select 1").then(() => true, () => false))
    const tempo = await start({ image: TEMPO, network: net, alias: "tempo", port: 3200, flags: ["--user", "0", "--publish", "127.0.0.1::4318", "--volume", `${folder}:/etc/tempo:ro`], command: ["-config.file=/etc/tempo/tempo.yaml"] })
    const receiver = (await docker("port", tempo.id, "4318")).split("\n")[0]?.split(":").at(-1) ?? ""
    query = `http://127.0.0.1:${String(tempo.port)}`
    await until("Tempo", () => fetch(`${query}/ready`).then(({ ok }) => ok, () => false), 120_000)
    shop = await startShop({ SHOP_DATABASE: `postgres://postgres:${password}@127.0.0.1:${String(postgres.port)}/postgres`, OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${receiver}`, OTEL_TRACES_SAMPLER_ARG: "1" })
    shop.child.on("message", (message) => { if (typeof message === "object" && "line" in message) lines.push(message.line as Line) })
}, { timeout: 300_000 })

after(async () => {
    await shop.stop()
    await sweep(process.pid)
    await rm(folder, { recursive: true, force: true })
})

/** One request, then the job it left behind, as a worker takes it from the queue by the id alone. */
const orderAndShip = async (path: string, headers: Readonly<Record<string, string>>): Promise<{ readonly id: string; readonly spans: readonly Span[]; readonly lines: readonly Line[] }> => {
    const response = await fetch(`${shop.url}/order/${path}`, { headers })
    assert.equal(response.status, 200)
    const id = response.headers.get("x-request-id") ?? ""
    const [line] = await lineOf(path, 1)
    shop.child.send({ ship: id })
    const [job] = await lineOf(id, 1)
    const traceId = line?.traceId ?? ""
    await until("the spans in Tempo", async () => (await spansOf(traceId)).length >= 4)
    return { id, spans: await spansOf(traceId), lines: [line, job].filter((entry) => entry !== undefined) }
}

const assertOne = (spans: readonly Span[]): void => {
    const names = spans.map(({ name }) => name).sort()
    assert.deepEqual(names, ["GET /order/:id", "default select", "default select", "orders ship"])
    const byId = new Map(spans.map((span) => [span.spanId, span]))
    assert.equal(byId.size, 4)
    const parents = spans.filter(({ name }) => name === "default select").map(({ parentSpanId }) => byId.get(parentSpanId ?? "")?.name).sort()
    assert.deepEqual(parents, ["GET /order/:id", "orders ship"])
}

describe("a real Tempo", () => {
    it("holds the request, its statement, its job and the job's statement in one trace, whose id is the correlation id", async () => {
        const { id, spans, lines: logged } = await orderAndShip("first", {})
        assertOne(spans)
        assert.match(id, /^[0-9a-f]{32}$/u)
        assert.deepEqual(logged.map(({ traceId }) => traceId), [id, id])
        for (const { spanId } of logged) assert.match(spanId ?? "", /^[0-9a-f]{16}$/u)
    })

    it("holds them in one trace when the caller brought an id of its own", async () => {
        const { id, spans, lines: logged } = await orderAndShip("second", { "x-request-id": "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed" })
        assert.equal(id, "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")
        assertOne(spans)
        assert.deepEqual(logged.map(({ traceId }) => traceId), ["1b9d6bcdbbfd4b2d9b5dab8dfbbd4bed", "1b9d6bcdbbfd4b2d9b5dab8dfbbd4bed"])
    })

    it("holds nothing of the statement or the path", async () => {
        const [line] = lines
        const text = await (await fetch(`${query}/api/traces/${line?.traceId ?? ""}`)).text()
        for (const secret of ["pg_class", "/order/first", "127.0.0.1"]) assert.ok(!text.includes(secret), secret)
    })
})
