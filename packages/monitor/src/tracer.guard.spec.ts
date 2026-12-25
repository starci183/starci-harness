import assert from "node:assert/strict"
import { it } from "node:test"
import { QuietLog } from "./host.ts"
import type { OpenSpan, Tracer } from "./ports.ts"
import { guardTracer } from "./tracer.guard.ts"
import { NO_TRACER } from "./traces/index.ts"

const broken = (): never => { throw new Error("the tracer is ill") }
const SPAN: OpenSpan = { traceparent: "00-a-b-01", rename: broken, set: broken, end: broken }
const START = { name: "GET", kind: "server" } as const

const world = (tracer: Partial<Tracer>): { tracer: Tracer; lines: string[] } => {
    const lines: string[] = []
    const log = new QuietLog({ info: () => undefined, warn: (event) => { lines.push(event) } }, () => 0)
    return { tracer: guardTracer({ ...NO_TRACER, ...tracer }, log, NO_TRACER), lines }
}

it("a tracer that fails everywhere is one line in the log and nothing to the work", async () => {
    const { tracer, lines } = world({ start: broken, enter: broken, fields: broken, shutdown: () => Promise.reject(new Error("no")) })
    const span = tracer.start(START)
    assert.equal(span.traceparent, "")
    assert.equal(tracer.run(span, () => 7), 7)
    tracer.enter(span)
    span.end()
    assert.equal(tracer.fields(), undefined)
    await tracer.shutdown(1)
    assert.deepEqual(lines, ["monitor.part-failed"])
})

it("a span that fails does not fail the work under it, and the tracer gets its own span back", () => {
    const given: OpenSpan[] = []
    const { tracer } = world({ start: () => SPAN, enter: (span) => { given.push(span) }, run: (span, work) => { given.push(span); return work() } })
    const span = tracer.start(START)
    assert.equal(span.traceparent, SPAN.traceparent)
    tracer.enter(span)
    assert.throws(() => tracer.run(span, () => { throw new Error("the work itself") }), /the work itself/u)
    span.rename("x")
    span.set("a", 1)
    span.end(true)
    assert.deepEqual(given, [SPAN, SPAN])
})
