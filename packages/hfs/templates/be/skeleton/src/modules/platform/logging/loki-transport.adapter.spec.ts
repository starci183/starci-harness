import type { LokiOptions } from "./logging.options"
import { BoundedLokiTransport } from "./loki-transport.adapter"

const MESSAGE = Symbol.for("message")
const LEVEL = Symbol.for("level")
const RECORD = Symbol.for("platform.logging.record")

/** A line as the logger hands it to a transport: the finished JSON under MESSAGE. */
const line = (index: number) => ({
    level: "info",
    message: "cart.opened",
    [LEVEL]: "info",
    [MESSAGE]: `{"n":${String(index)},"level":"info","event":"cart.opened"}`,
    [RECORD]: { n: index, level: "info", event: "cart.opened" },
})

/** A transport to a port that refuses every connection, so what it holds stays readable. */
const transportTo = (more: Partial<LokiOptions> = {}, onFailure: (cause: unknown) => void = () => undefined) =>
    new BoundedLokiTransport(
        {
            url: "http://127.0.0.1:1/",
            labels: { app: "shop", env: "dev", service: "shop_api" },
            timeoutMs: 300,
            ...more,
        },
        onFailure,
    )

describe("BoundedLokiTransport", () => {
    it("batches the cut line under the app, env, service, level and event labels, the ids left in the line", async () => {
        const transport = transportTo()
        transport.log({ ...line(1), labels: { event: "cart.opened" } }, () => undefined)
        // winston-loki's batch, read the way the bound reads it: what the next push sends
        const batch: unknown = Reflect.get(Reflect.get(transport, "batcher"), "batch")
        expect(batch).toMatchObject({
            streams: [
                {
                    labels: {
                        level: "info",
                        stack: "shop",
                        app: "shop",
                        env: "dev",
                        service: "shop_api",
                        event: "cart.opened",
                    },
                    entries: [{ line: '{"level":"info","event":"cart.opened"}' }],
                },
            ],
        })
        await transport.close()
    })

    it("holds at most maxBuffered lines and counts the ones it drops while Loki cannot take them", async () => {
        // port 1 refuses every connection: nothing leaves the batch before close
        const transport = transportTo({ maxBuffered: 2 })
        const next = jest.fn()
        for (const index of [1, 2, 3]) transport.log(line(index), next)
        expect(transport.dropped).toBe(1)
        expect(next).toHaveBeenCalledTimes(3)
        await expect(transport.close()).resolves.toBeUndefined()
    })

    it("reports a failed push to its owner instead of throwing", async () => {
        const failures: Array<unknown> = []
        const transport = transportTo({}, (cause) => failures.push(cause))
        transport.log(line(1), () => undefined)
        await transport.close()
        expect(failures).toHaveLength(1)
    })
})

describe("BoundedLokiTransport, what a push carries", () => {
    it("pushes of a line only what names no one, and leaves the line of the other transports whole", async () => {
        const transport = transportTo()
        const kept = {
            level: "error",
            event: "orders.import_failed",
            time: "2026-05-06T07:08:09.000Z",
            correlationId: "req-1",
            errorName: "QueryFailedError",
            errorCode: 23505,
        }
        const whole = { ...kept, errorMessage: "key (email)=(a@example.com) exists", stack: "Error", ip: "203.0.113.9" }
        const given = { level: "error", [LEVEL]: "error", [MESSAGE]: JSON.stringify(whole), [RECORD]: whole }
        transport.log(given, () => undefined)
        transport.log({ ...given, [RECORD]: undefined }, () => undefined)
        // a value without the shape of a code is left out too: a phone number for an id, a sentence for a name
        const shaped = { correlationId: "0912345678", errorName: "a name with spaces" }
        transport.log({ ...given, [RECORD]: shaped }, () => undefined)
        transport.log(
            { ...given, [RECORD]: { correlationId: "203.0.113.9", errorName: "0912.345.678" } },
            () => undefined,
        )
        const batch: unknown = Reflect.get(Reflect.get(transport, "batcher"), "batch")
        expect(batch).toMatchObject({
            streams: [{ entries: [{ line: JSON.stringify(kept) }, { line: "{}" }, { line: "{}" }, { line: "{}" }] }],
        })
        expect(given[MESSAGE]).toBe(JSON.stringify(whole))
        await transport.close()
    })
})
