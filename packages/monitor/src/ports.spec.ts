import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { counter, gauge, histogram } from "./metrics/definition.ts"
import type { Histogram } from "./metrics/definition.ts"
import type { CountArguments, Monitor } from "./ports.ts"
import { traceFields } from "./scope.ts"

const ENDED = counter({ name: "shop_ended_total", help: "Ended.", labels: { end: ["normal", "cut"] } })
const BARE = counter({ name: "shop_bare_total", help: "Bare." })
const DAYS = gauge({ name: "shop_days", help: "Days." })
const WAIT = histogram({ name: "shop_wait_seconds", help: "Wait.", labels: { outcome: ["ok"] }, buckets: [1] })

/** What the port must refuse, judged by the compiler: a value outside its list, missing labels, and a counter that is observed. */
type ValueOutsideTheList = [{ end: "lost" }] extends CountArguments<typeof ENDED.labels> ? "accepted" : "refused"
type LabelsMissing = [] extends CountArguments<typeof ENDED.labels> ? "accepted" : "refused"
type CounterObserved = typeof ENDED extends Histogram<typeof ENDED.labels> ? "accepted" : "refused"
const REFUSED = ["refused", "refused", "refused"] satisfies [ValueOutsideTheList, LabelsMissing, CounterObserved]

/** The calls the compiler accepts. */
const typed = (monitor: Monitor): void => {
    monitor.count(ENDED, { end: "cut" }, 2)
    monitor.count(BARE)
    monitor.set(DAYS, {}, 3)
    monitor.read(DAYS, () => [{ labels: {}, value: 3 }])
    monitor.observe(WAIT, { outcome: "ok" }, 3)
}

describe("the types of the port", () => {
    it("take the calls an app makes", () => { assert.equal(REFUSED.length, 3); typed({ count: () => undefined, set: () => undefined, observe: () => undefined, read: () => undefined, report: () => undefined, outbound: (_peer, _operation, work) => work() }) })
})

it("the ids of a trace fit the fields of any logger", () => {
    const fields: () => Readonly<Record<string, unknown>> = traceFields
    assert.deepEqual(fields(), {})
})
