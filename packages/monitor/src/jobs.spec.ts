import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { MonitorBus } from "./bus.ts"
import { QuietLog } from "./host.ts"
import { MonitorJobs } from "./jobs.ts"
import type { JobRun, JobsState } from "./jobs.ts"
import { BUS_CATALOG, JOBS_CATALOG } from "./metrics/catalog.ts"
import { MetricsRegistry } from "./metrics/registry.ts"
import type { ErrorContext, SpanStart, Tracer } from "./ports.ts"
import { correlationIdOf, currentScope } from "./scope.ts"
import { NO_TRACER } from "./traces/index.ts"
import { parentOf } from "./traces/parent.ts"

const world = () => {
    const captured: (readonly [unknown, ErrorContext])[] = []
    const spans: (SpanStart & { failed?: boolean | undefined })[] = []
    const tracer: Tracer = { ...NO_TRACER, start: (input) => {
        const span: SpanStart & { failed?: boolean | undefined } = { ...input }
        spans.push(span)
        return { ...NO_TRACER.start(input), end: (failed) => { span.failed = failed ?? false } }
    } }
    const registry = new MetricsRegistry({ unknown: () => undefined, readFailed: () => undefined }, () => 0)
    registry.addCatalog(JOBS_CATALOG)
    registry.addCatalog(BUS_CATALOG)
    const log = new QuietLog({ info: () => undefined, warn: () => undefined }, () => 0)
    const capture = (cause: unknown, context: ErrorContext): void => { captured.push([cause, context]) }
    const series = async (name: string): Promise<readonly string[]> => (await registry.text()).split("\n").filter((line) => line.startsWith(name))
    return { jobs: new MonitorJobs(registry, tracer, log, capture, () => 0), bus: new MonitorBus(registry, log, capture), captured, spans, series }
}

describe("the jobs", () => {
    it("tell a fault of the code at once, one that may pass only when it did not, and count each", async () => {
        const { jobs, captured, series } = world()
        const cause = new Error("no")
        const run: JobRun = { queue: "mail", job: "receipt", outcome: "retried", seconds: 1, correlationId: "req-1", failureClass: "transient", cause }
        jobs.settled(run)
        assert.equal(captured.length, 0)
        jobs.settled({ ...run, failureClass: "code" })
        jobs.settled({ ...run, outcome: "parked" })
        jobs.settled({ queue: "mail", job: "receipt", outcome: "lost", seconds: 1 })
        jobs.settled({ queue: "mail", job: "receipt", outcome: "put-back", seconds: 1 })
        jobs.pickedUp("mail", 3)
        assert.deepEqual(captured, [[cause, { source: "job", name: "receipt", queue: "mail", correlationId: "req-1" }], [cause, { source: "job", name: "receipt", queue: "mail", correlationId: "req-1" }]])
        assert.deepEqual(await series("starci_jobs_retries_total"), ["starci_jobs_retries_total{queue=\"mail\"} 2"])
        assert.deepEqual(await series("starci_jobs_lease_lost_total"), ["starci_jobs_lease_lost_total{queue=\"mail\"} 1"])
        assert.deepEqual((await series("starci_jobs_duration_seconds_count")).filter((line) => line.includes("put-back")).length, 1)
        assert.deepEqual(await series("starci_jobs_pickup_seconds_count"), ["starci_jobs_pickup_seconds_count{queue=\"mail\"} 1"])
    })

    it("run in the trace and under the id of the request that wrote them, and pass answer and failure on", async () => {
        const { jobs, spans } = world()
        const start = { queue: "mail", job: "receipt", correlationId: "req-1" }
        assert.equal(await jobs.running(start, () => Promise.resolve(correlationIdOf(currentScope()))), "req-1")
        await assert.rejects(jobs.running({ queue: "mail", job: "receipt" }, () => Promise.reject(new Error("no"))), /no/u)
        assert.deepEqual(spans.map(({ name, parent, failed }) => [name, parent, failed]), [["mail receipt", parentOf("req-1"), false], ["mail receipt", undefined, true]])
    })

    it("that run very long are one sample a kind, and a queue without them is 0", async () => {
        const { jobs, series } = world()
        jobs.longRunning(() => [{ queue: "mail", job: "receipt", seconds: 1500 }, { queue: "orders", seconds: 0 }])
        assert.deepEqual(await series("starci_jobs_long_running_seconds"), [
            "starci_jobs_long_running_seconds{queue=\"mail\",job_type=\"receipt\"} 1500",
            "starci_jobs_long_running_seconds{queue=\"orders\",job_type=\"none\"} 0",
        ])
    })

    it("stand in the database as one read says, shared by all gauges of a scrape", async () => {
        const { jobs, series } = world()
        let reads = 0
        const state: JobsState = {
            queues: [{ queue: "mail", parked: 2, putBack: 3, putBackOldestSeconds: 1200, outboxPending: 1, outboxOldestSeconds: 9 }, { queue: "old", parked: 0, outboxPending: 0 }],
            schedules: [{ schedule: "night", lastSuccessAt: new Date(5000), everySeconds: 60 }, { schedule: "never" }],
        }
        jobs.state(() => { reads += 1; return Promise.resolve(state) })
        jobs.backlog(() => Promise.resolve([{ queue: "mail", count: 4 }]))
        const all = (await Promise.all(["starci_jobs_parked{", "starci_jobs_put_back", "starci_outbox_", "starci_jobs_oldest_waiting_seconds{", "starci_schedule_", "starci_jobs_backlog{"].map((name) => series(name)))).flat()
        assert.deepEqual(all, [
            "starci_jobs_parked{queue=\"mail\"} 2",
            "starci_jobs_parked{queue=\"old\"} 0",
            "starci_jobs_put_back{queue=\"mail\"} 3",
            "starci_jobs_put_back_oldest_seconds{queue=\"mail\"} 1200",
            "starci_outbox_pending{queue=\"mail\"} 1",
            "starci_outbox_pending{queue=\"old\"} 0",
            "starci_outbox_oldest_seconds{queue=\"mail\"} 9",
            "starci_schedule_last_success_timestamp_seconds{schedule=\"night\"} 5",
            "starci_schedule_interval_seconds{schedule=\"night\"} 60",
            "starci_jobs_backlog{queue=\"mail\"} 4",
        ])
        assert.equal(reads, 1)
    })
})

describe("the bus", () => {
    it("counts what comes again and tells what was set aside", async () => {
        const { bus, captured, series } = world()
        const cause = new Error("no")
        const run = { event: "order.placed", consumer: "receipts", seconds: 1, correlationId: null, cause }
        for (const outcome of ["done", "retried", "dropped", "parked"] as const) bus.settled({ ...run, outcome })
        bus.settled({ ...run, outcome: "parked", correlationId: "req-1" })
        assert.deepEqual(captured, [[cause, { source: "event", name: "order.placed" }], [cause, { source: "event", name: "order.placed", correlationId: "req-1" }]])
        bus.state(() => Promise.resolve([{ consumer: "receipts", parked: 3 }, { consumer: "bills", parked: 0, pending: 5 }]))
        assert.deepEqual([...await series("starci_bus_redelivered_total"), ...await series("starci_bus_pending"), ...await series("starci_bus_parked")], [
            "starci_bus_redelivered_total{consumer=\"receipts\"} 1",
            "starci_bus_pending{consumer=\"bills\"} 5",
            "starci_bus_parked{consumer=\"receipts\"} 3",
            "starci_bus_parked{consumer=\"bills\"} 0",
        ])
    })
})
