import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { describe, it } from "node:test"
import { specSeams } from "../../test/fixtures/seams.ts"
import { loadTracer } from "./tracer.ts"
import { parseTraceparent } from "./traceparent.ts"

const APP = { app: "shop", env: "test", version: "1.2.3" }
const TRACE = "0af7651916cd43dd8448eb211c80319c"
const PARENT = `00-${TRACE}-b7ad6b7169203331-00`

/** A collector that keeps what it was sent; the answer is read as JSON, since the exporter of the package speaks it. */
const collector = async (status = 200): Promise<{ readonly url: string; readonly texts: string[]; close(): void }> => {
    const texts: string[] = []
    const server = createServer((request, response) => {
        let text = ""
        request.setEncoding("utf8").on("data", (piece: string) => { text += piece }).on("end", () => {
            texts.push(`${request.url ?? ""} ${text}`)
            response.writeHead(status, { "content-type": "application/json" }).end("{}")
        })
    })
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    const { port } = server.address() as AddressInfo
    return { url: `http://127.0.0.1:${String(port)}`, texts, close: () => { server.close() } }
}

describe("a tracer without a collector", () => {
    it("does nothing", async () => {
        const tracer = await loadTracer(APP, specSeams())
        const span = tracer.start({ name: "GET /", kind: "server" })
        assert.equal(tracer.run(span, () => tracer.fields()), undefined)
        assert.equal(span.traceparent, "")
        await tracer.shutdown(10)
    })
})

describe("a tracer with a collector", () => {
    it("puts request, database and job under one id, across what waits in between", async () => {
        const away = await collector()
        const seams = specSeams()
        const tracer = await loadTracer({ ...APP, endpoint: `${away.url}/`, ratio: 1 }, seams)
        const request = tracer.start({ name: "GET", kind: "server", parent: PARENT })
        await tracer.run(request, async () => {
            await new Promise(setImmediate)
            assert.equal(tracer.fields()?.traceId, TRACE)
            tracer.start({ name: "select", kind: "client", attributes: { db: "core", rows: 3 } }).end()
        })
        request.rename("GET /orders/:id")
        request.end(true)
        tracer.start({ name: "ship", kind: "consumer", parent: request.traceparent }).end()
        assert.equal(tracer.fields(), undefined)
        await tracer.shutdown(2000)
        away.close()
        const sent = away.texts.join("\n")
        assert.ok(sent.startsWith("/v1/traces "))
        for (const word of ["GET /orders/:id", "select", "ship", "shop", "1.2.3"]) assert.ok(sent.includes(word), word)
        assert.deepEqual(seams.counts, { "traces.sent": 3 })
    })

    it("enters a scope no callback can be wrapped around", async () => {
        const tracer = await loadTracer({ ...APP, endpoint: "http://127.0.0.1:9", ratio: 1 }, specSeams())
        const span = tracer.start({ name: "GET", kind: "server", parent: PARENT })
        await new Promise<void>((resolve) => {
            setImmediate(() => {
                tracer.enter(span)
                setImmediate(() => {
                    assert.equal(tracer.traceparent(), span.traceparent)
                    resolve()
                })
            })
        })
        assert.equal(tracer.fields(), undefined)
        await tracer.shutdown(10)
    })

    it("decides by the id alone, whatever flag came in", async () => {
        const tracer = await loadTracer({ ...APP, endpoint: "http://127.0.0.1:9", ratio: 0 }, specSeams())
        const asked = tracer.start({ name: "GET", kind: "server", parent: `00-${TRACE}-b7ad6b7169203331-01` })
        assert.match(asked.traceparent, new RegExp(`^00-${TRACE}-[0-9a-f]{16}-00$`, "u"))
        await tracer.shutdown(10)
    })

    it("sends names of the code only", async () => {
        const away = await collector()
        const tracer = await loadTracer({ ...APP, endpoint: away.url, ratio: 1 }, specSeams())
        tracer.start({ name: "GET /u?mail=lan@example.com", kind: "client", attributes: { peer: "lan@example.com" } }).end()
        await tracer.shutdown(2000)
        away.close()
        assert.ok(!away.texts.join("").includes("example.com"))
    })

    it("drops what a dead collector does not take, and says so", async () => {
        const seams = specSeams()
        const tracer = await loadTracer({ ...APP, endpoint: "http://127.0.0.1:9", ratio: 1 }, seams)
        for (let index = 0; index < 5000; index += 1) tracer.start({ name: "GET", kind: "server" }).end()
        const started = performance.now()
        await tracer.shutdown(300)
        assert.ok(performance.now() - started < 2000)
        assert.equal(seams.counts["traces.dropped"], 5000 - 2048)
    })
})

describe("parseTraceparent", () => {
    it("reads one and nothing else", () => {
        assert.deepEqual(parseTraceparent(PARENT), { traceId: TRACE, spanId: "b7ad6b7169203331" })
        for (const text of [undefined, "", "x", `00-${"0".repeat(32)}-b7ad6b7169203331-01`, `${PARENT}-x`]) assert.equal(parseTraceparent(text), undefined)
    })
})
