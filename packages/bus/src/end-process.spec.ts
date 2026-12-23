import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { describe, it } from "node:test"

const run = (body: string): { status: number | null; signal: string | null; output: string } => {
    const module = JSON.stringify(new URL("./end-process.ts", import.meta.url).href)
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `const { endProcess } = await import(${module}); setInterval(() => {}, 1000); ${body}`], { encoding: "utf8", timeout: 30_000 })
    return { status: child.status, signal: child.signal, output: `${child.stdout}${child.stderr}` }
}

describe("endProcess", () => {
    it("ends a process that open handles keep alive, with the reason logged", () => {
        const child = run('endProcess(new Error("stream gone"))')
        assert.ok(child.status === 1 || child.signal === "SIGTERM", `status ${String(child.status)}, signal ${String(child.signal)}`)
        assert.match(child.output, /the message transport is lost, the process ends: stream gone/)
    })

    it("lets the shutdown hooks run and ends the process when they do not", { skip: process.platform === "win32" ? "Windows ends a process at SIGTERM without its handlers" : false }, () => {
        const child = run('process.on("SIGTERM", () => { console.log("hook ran") }); endProcess(new Error("stream gone"))')
        assert.equal(child.status, 1)
        assert.match(child.output, /hook ran/)
    })
})

describe("an adapter an app builds itself", () => {
    const adapterModule = JSON.stringify(new URL("./adapters/nats-jetstream.adapter.ts", import.meta.url).href)
    // A connection whose one consumer ends by itself, as when its stream is deleted.
    const lose = (options: string): ReturnType<typeof run> =>
        run(`const { NatsJetStreamTransportAdapter } = await import(${adapterModule})
            const ended = { stop() {}, async *[Symbol.asyncIterator]() {} }
            const jetstream = () => ({ publish: async () => {}, getConsumer: async () => ({ consume: async () => ended }) })
            const adapter = new NatsJetStreamTransportAdapter({ servers: ["nats://x"], connectFn: async () => ({ jetstream, close: async () => {} }), ${options} })
            await adapter.connect(); await adapter.subscribe("orders.paid", "one", async () => {}); setTimeout(() => process.exit(0), 3000)`)

    it("ends its process when the transport is lost for good and it gave no onClosed", () => {
        const child = lose("")
        assert.ok(child.status === 1 || child.signal === "SIGTERM", `status ${String(child.status)}, signal ${String(child.signal)}`)
        assert.match(child.output, /the message transport is lost, the process ends/)
    })

    it("keeps running with its own onClosed", () => {
        const child = lose('onClosed: (error) => console.log("own " + error.code)')
        assert.equal(child.status, 0, child.output)
        assert.match(child.output, /own BUS_TRANSPORT_CLOSED/)
    })
})
