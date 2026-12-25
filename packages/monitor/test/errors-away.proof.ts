import assert from "node:assert/strict"
import { createServer } from "node:net"
import type { AddressInfo, Server, Socket } from "node:net"
import { after, before, describe, it } from "node:test"
import { startShop } from "./shop.ts"
import type { Shop } from "./shop.ts"

/** Rounds of one after the other, so that what else this machine does falls on all of them alike. */
const ROUNDS = 8
const PER_ROUND = 250

const sockets = new Set<Socket>()
let silent: Server

const listen = async (server: Server): Promise<number> => {
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    return (server.address() as AddressInfo).port
}

/** A port nobody listens on. */
const closedPort = async (): Promise<number> => {
    const server = createServer()
    const port = await listen(server)
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    return port
}

const shops = new Map<string, Shop>()
const addresses = new Map<string, Readonly<Record<string, string>>>()

before(async () => {
    silent = createServer((socket) => {
        sockets.add(socket)
        socket.on("error", () => undefined)
    })
    const silentPort = String(await listen(silent))
    const deadPort = String(await closedPort())
    const settings = (port: string): Readonly<Record<string, string>> => ({ GLITCHTIP_DSN: `http://${"a".repeat(32)}@127.0.0.1:${port}/1`, OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`, OTEL_TRACES_SAMPLER_ARG: "1" })
    addresses.set("off", {}).set("refused", settings(deadPort)).set("silent", settings(silentPort))
    for (const [name, address] of addresses) shops.set(name, await startShop(address))
}, { timeout: 60_000 })

after(async () => {
    for (const shop of shops.values()) await shop.stop()
    for (const socket of sockets) socket.destroy()
    silent.close()
})

const quantile = (sorted: readonly number[], share: number): number => sorted[Math.floor(sorted.length * share)] ?? Number.NaN

describe("a tracker and a collector that are away", () => {
    it("cost a request nothing", async (context) => {
        const times = new Map([...shops.keys()].map((name) => [name, [] as number[]]))
        for (const [, shop] of shops) for (let index = 0; index < 300; index += 1) await fetch(`${shop.url}/shop/broken`).then((response) => response.text())
        for (let round = 0; round < ROUNDS; round += 1) {
            for (const [name, shop] of shops) {
                for (let index = 0; index < PER_ROUND; index += 1) {
                    const started = performance.now()
                    await fetch(`${shop.url}/shop/broken`).then((response) => response.text())
                    times.get(name)?.push(performance.now() - started)
                }
            }
        }
        const found = new Map([...times].map(([name, list]) => {
            const sorted = list.toSorted((a, b) => a - b)
            return [name, { p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), p99: quantile(sorted, 0.99) }]
        }))
        for (const [name, { p50, p95, p99 }] of found) context.diagnostic(`${name}: ${String(ROUNDS * PER_ROUND)} failing requests, p50 ${p50.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms`)
        const off = found.get("off")
        assert.ok(off)
        // a send that waited for the tracker would cost its whole timeout of 5 s
        for (const name of ["refused", "silent"]) assert.ok((found.get(name)?.p50 ?? Infinity) < off.p50 + 2, `${name} slows a request`)
    })

    it("do not hold up the end of the process longer than its limit", async (context) => {
        for (const name of ["refused", "silent"]) {
            // a process of its own, whose error and span are still under way when it is told to stop
            const shop = await startShop(addresses.get(name) ?? {})
            const connected = sockets.size
            await fetch(`${shop.url}/shop/broken`).then((response) => response.text())
            const started = performance.now()
            assert.equal(await shop.stop(), 0)
            if (name === "silent") assert.ok(sockets.size > connected, "nothing was under way")
            const took = performance.now() - started
            context.diagnostic(`${name}: ended in ${took.toFixed(0)} ms`)
            assert.ok(took < 4000)
        }
    })
})
