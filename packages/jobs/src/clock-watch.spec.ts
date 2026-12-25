import assert from "node:assert/strict"
import { test } from "node:test"
import type { EntityManager } from "typeorm"
import { RecordingHost } from "../proof/queue-doubles.ts"
import { ClockWatch } from "./clock-watch.ts"
import { JOBS_LOG_EVENTS } from "./jobs/jobs.log-events.ts"

/** A watch on a database whose clock is `behindMs` behind that of the worker; undefined: it is away. */
const world = (behindMs: number | undefined) => {
    const host = new RecordingHost()
    const clock = { behindMs }
    const manager = { query: () => (clock.behindMs === undefined ? Promise.reject(new Error("away")) : Promise.resolve([{ at: new Date(host.at.getTime() - clock.behindMs) }])) } as unknown as EntityManager
    const looked = async (): Promise<void> => { host.waits.at(-1)?.callback(); await new Promise((resolve) => { setImmediate(resolve) }) }
    return { host, clock, looked, watch: new ClockWatch({ manager, schema: "app_jobs" }, host) }
}

test("a clock far from that of the database is told of at the start, ahead or behind", async () => {
    for (const [behindMs, told] of [[0, false], [20_000, false], [3_600_000, true], [-3_600_000, true]] as const) {
        const { host, watch } = world(behindMs)
        await watch.onApplicationBootstrap()
        assert.deepEqual(host.lines, told ? [{ level: "error", event: JOBS_LOG_EVENTS.ClockSkewed, fields: { schema: "app_jobs", skewMs: behindMs } }] : [])
        watch.onApplicationShutdown()
    }
})

test("one that drifts later is told of by the next look, also after a look the database did not answer", async () => {
    const { host, clock, looked, watch } = world(0)
    await watch.onApplicationBootstrap()
    clock.behindMs = undefined
    await looked()
    clock.behindMs = 60_000
    await looked()
    assert.deepEqual(host.lines.map(({ fields }) => fields?.skewMs), [60_000])
    assert.deepEqual(host.waits.map(({ delayMs }) => delayMs), [900_000, 900_000, 900_000])
    watch.onApplicationShutdown()
    assert.equal(host.waits.at(-1)?.cancelled, true)
})
