import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { counter, gauge, histogram } from "./metrics/definition.ts"
import type { Monitor } from "./ports.ts"
import { traceFields } from "./scope.ts"

const ENDED = counter({ name: "shop_ended_total", help: "Ended.", labels: { end: ["normal", "cut"] } })
const BARE = counter({ name: "shop_bare_total", help: "Bare." })
const DAYS = gauge({ name: "shop_days", help: "Days." })
const WAIT = histogram({ name: "shop_wait_seconds", help: "Wait.", labels: { outcome: ["ok"] }, buckets: [1] })

/** The compiler judges it: a value outside its list, and labels that are missing, do not compile. */
const typed = (monitor: Monitor): void => {
    monitor.count(ENDED, { end: "cut" }, 2)
    monitor.count(BARE)
    monitor.set(DAYS, {}, 3)
    monitor.read(DAYS, () => [{ labels: {}, value: 3 }])
    monitor.observe(WAIT, { outcome: "ok" }, 3)
    // @ts-expect-error the value is not in the list
    monitor.count(ENDED, { end: "lost" })
    // @ts-expect-error the labels are missing
    monitor.count(ENDED)
    // @ts-expect-error a counter is not observed
    monitor.observe(ENDED, { end: "cut" }, 1)
}

describe("the types of the port", () => {
    it("take the calls an app makes", () => { typed({ count: () => undefined, set: () => undefined, observe: () => undefined, read: () => undefined, report: () => undefined, outbound: (_peer, _operation, work) => work() }) })
})

it("the ids of a trace fit the fields of any logger", () => {
    const fields: () => Readonly<Record<string, unknown>> = traceFields
    assert.deepEqual(fields(), {})
})
