import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES } from "./errors.ts"
import { reapReasonOf } from "./jobs.ts"
import { OffEngineTransport } from "./engine/off.ts"
import { DEADLINE_LABEL, JOB_LABEL } from "./spec.ts"
import type { SwarmJobSpec } from "./spec.ts"
import { jobStatusOf } from "./status.ts"
import type { SwarmJobStatus } from "./status.ts"
import { createSwarm } from "./swarm.providers.ts"
import { FakeSwarmEngine, createTestSwarm, settle } from "./testing/index.ts"
import type { FakeTask } from "./testing/index.ts"

const SPEC: SwarmJobSpec = { namePrefix: "report", image: `registry.example/report@sha256:${"b".repeat(64)}` }
const T0 = "2026-01-01T00:00:00.000Z"
const T1 = "2026-01-01T00:00:05.000Z"
const T2 = "2026-01-01T00:00:09.000Z"

describe("SwarmJobs.run", () => {
    it("creates one replicated-job service named from the prefix and answers its name and id", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        assert.deepEqual(job, { name: "report-abcd1234", id: "svc1" })
        const call = swarm.engine.calls.at(-1)
        assert.deepEqual([call?.method, call?.version, call?.path], ["POST", "v1.44", "/services/create"])
        assert.deepEqual(swarm.engine.service(job.name)?.Spec.Mode, { ReplicatedJob: { MaxConcurrent: 1, TotalCompletions: 1 } })
    })

    it("sends nothing when the spec is refused", async () => {
        const swarm = createTestSwarm()
        await assert.rejects(swarm.jobs.run({ ...SPEC, image: "alpine:latest" }), { code: SWARM_ERROR_CODES.SpecInvalid })
        assert.deepEqual(swarm.engine.calls, [])
    })

    it("maps a taken name to CONFLICT and an Engine outside a swarm to NOT_MANAGER", async () => {
        const swarm = createTestSwarm()
        await swarm.jobs.run(SPEC)
        await assert.rejects(swarm.jobs.run(SPEC), { code: SWARM_ERROR_CODES.Conflict })
        swarm.engine.fail({ path: /^\/services\/create$/u, status: 503, message: "This node is not a swarm manager." })
        await assert.rejects(swarm.jobs.run({ ...SPEC, namePrefix: "other" }), { code: SWARM_ERROR_CODES.NotManager })
    })
})

describe("SwarmJobs.status from task states", () => {
    const statusWith = async (tasks: readonly FakeTask[]): Promise<SwarmJobStatus> => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 60 })
        swarm.engine.setTasks(job.name, tasks)
        return swarm.jobs.status(job.name)
    }

    it("is pending before a task exists and while the task is being scheduled", async () => {
        assert.equal((await statusWith([])).phase, "pending")
        for (const state of ["new", "pending", "assigned", "preparing", "starting"] as const) assert.equal((await statusWith([{ state }])).phase, "pending", state)
    })

    it("is running while the task runs, with its start and deadline", async () => {
        const status = await statusWith([{ state: "running", createdAt: T1, timestamp: T1 }])
        assert.deepEqual([status.phase, status.createdAt, status.startedAt, status.finishedAt, status.deadlineAt, status.failure], ["running", new Date(T0), new Date(T1), null, new Date("2026-01-01T00:01:00.000Z"), null])
        assert.deepEqual([status.active, status.succeeded, status.failed, status.labels[JOB_LABEL]], [1, 0, 0, "true"])
    })

    it("succeeds on a complete task, with when it finished", async () => {
        const status = await statusWith([{ state: "complete", createdAt: T1, timestamp: T2, exitCode: 0 }])
        assert.deepEqual([status.phase, status.startedAt, status.finishedAt, status.failure, status.succeeded], ["succeeded", new Date(T1), new Date(T2), null, 1])
    })

    it("fails on a failed, rejected, shut down or orphaned task, with the Engine's reason and the exit code", async () => {
        const failed = await statusWith([{ state: "failed", createdAt: T1, timestamp: T2, err: "task: non-zero exit (3)", exitCode: 3 }])
        assert.deepEqual([failed.phase, failed.finishedAt, failed.failure, failed.failed], ["failed", new Date(T2), { reason: "TaskFailed", message: "task: non-zero exit (3)", exitCode: 3 }, 1])
        const rejected = await statusWith([{ state: "rejected", err: "No such image: registry.example/report" }])
        assert.deepEqual(rejected.failure, { reason: "TaskRejected", message: "No such image: registry.example/report", exitCode: null })
        assert.equal((await statusWith([{ state: "shutdown", message: "shutdown" }])).failure?.reason, "TaskShutdown")
        assert.equal((await statusWith([{ state: "orphaned" }])).failure?.reason, "TaskOrphaned")
        assert.equal((await statusWith([{ state: "failed", message: "x".repeat(900) }])).failure?.message.length, 500)
    })

    it("reads the latest task and lets a complete or active task win over an older failure", async () => {
        const replaced = await statusWith([{ state: "failed", timestamp: T1 }, { state: "running", timestamp: T2 }])
        assert.equal(replaced.phase, "running")
        const done = await statusWith([{ state: "rejected", timestamp: T1 }, { state: "complete", timestamp: T2 }])
        assert.equal(done.phase, "succeeded")
    })

    it("answers NOT_FOUND for a missing service and for a service that is not a job of this package", async () => {
        const swarm = createTestSwarm()
        await assert.rejects(swarm.jobs.status("report-gone"), { code: SWARM_ERROR_CODES.NotFound })
        swarm.engine.services.set("web", { ID: "web", Version: { Index: 1 }, CreatedAt: T0, Spec: { Name: "web", Labels: {}, Mode: { Replicated: { Replicas: 2 } } } })
        await assert.rejects(swarm.jobs.status("web"), { code: SWARM_ERROR_CODES.NotFound })
        assert.equal(await swarm.jobs.cancel("web"), false)
        assert.ok(swarm.engine.service("web"))
        await assert.rejects(swarm.jobs.status("../x"), { code: SWARM_ERROR_CODES.SpecInvalid })
    })

    it("keeps the service id as the name when the spec carries none", () => {
        const status = jobStatusOf({ ID: "svc9", Version: { Index: 1 }, CreatedAt: T0, Spec: {} }, [])
        assert.deepEqual([status.name, status.deadlineAt], ["svc9", null])
    })
})

describe("SwarmJobs.wait", () => {
    it("polls until the job finishes and answers its final status", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 1000 })
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        swarm.clock.onSleep = (now) => {
            if (now >= Date.parse(T0) + 3000) swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        }
        const status = await swarm.jobs.wait(job.name, { timeoutMs: 60_000 })
        assert.equal(status.phase, "succeeded")
        assert.deepEqual(swarm.clock.sleeps, [1000, 1000, 1000])
    })

    it("rejects with WAIT_TIMEOUT past timeoutMs and leaves the job running", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        await assert.rejects(swarm.jobs.wait(job.name, { timeoutMs: 5000 }), { code: SWARM_ERROR_CODES.WaitTimeout })
        assert.deepEqual(swarm.clock.sleeps, [2000, 2000, 1000])
        assert.ok(swarm.engine.service(job.name))
    })

    it("cancels a job past its deadline and answers it failed with DeadlineExceeded", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 3 })
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const status = await swarm.jobs.wait(job.name, { timeoutMs: 60_000 })
        assert.deepEqual([status.phase, status.failure?.reason, status.finishedAt?.toISOString()], ["failed", "DeadlineExceeded", "2026-01-01T00:00:03.000Z"])
        assert.deepEqual(swarm.clock.sleeps, [2000, 1000])
        assert.equal(swarm.engine.service(job.name), undefined)
        assert.deepEqual(swarm.engine.calls.at(-1)?.method, "DELETE")
    })

    it("refuses a timeout that is not a positive whole number", async () => {
        const swarm = createTestSwarm()
        await assert.rejects(swarm.jobs.wait("report-x", { timeoutMs: 0 }), { code: SWARM_ERROR_CODES.SpecInvalid })
    })
})

describe("SwarmJobs.wait through its watch", () => {
    it("opens one stream filtered to the job's service, since just before the first read, and closes it on every way out", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        await assert.rejects(swarm.jobs.wait(job.name, { timeoutMs: 3000 }), { code: SWARM_ERROR_CODES.WaitTimeout })
        const opened = swarm.engine.calls.filter((call) => call.path.startsWith("/events")).map((call) => decodeURIComponent(call.path))
        assert.deepEqual(opened, [`/events?since=${String((Date.parse(T0) - 5000) / 1000)}&filters={"type":["service"],"service":["svc1"]}`])
        assert.equal(swarm.engine.openStreams, 0)
        swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        assert.equal((await swarm.jobs.wait(job.name, { timeoutMs: 3000 })).phase, "succeeded")
        assert.equal(swarm.engine.calls.filter((call) => call.path.startsWith("/events")).length, 1)
    })

    it("answers at once when a service event shows the job finished, before the poll interval passes", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 60_000 })
        swarm.clock.holdSleeps = true
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const waiting = swarm.jobs.wait(job.name, { timeoutMs: 600_000 })
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        swarm.engine.emit({ action: "update", id: job.id })
        const status = await waiting
        assert.deepEqual([status.phase, swarm.clock.now().toISOString(), swarm.engine.openStreams, swarm.clock.pending()], ["succeeded", T0, 0, [60_000]])
    })

    it("rejects with NOT_FOUND when someone else removes the job while it is waited on", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 60_000 })
        swarm.clock.holdSleeps = true
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const waiting = swarm.jobs.wait(job.name, { timeoutMs: 600_000 })
        await settle()
        assert.equal(await swarm.jobs.cancel(job.name), true)
        await assert.rejects(waiting, { code: SWARM_ERROR_CODES.NotFound, context: { name: job.name, reason: "removed while waited on" } })
        assert.equal(swarm.engine.openStreams, 0)
    })

    it("ignores an update that changes nothing final and keeps polling", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 1000 })
        swarm.clock.holdSleeps = true
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "pending" }])
        const waiting = swarm.jobs.wait(job.name, { timeoutMs: 600_000 })
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        swarm.engine.emit({ action: "update", id: job.id })
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        await swarm.clock.tick(1000)
        assert.equal((await waiting).phase, "succeeded")
    })

    it("falls back to polling alone when the Engine or a proxy refuses the event stream", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 1000 })
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        swarm.engine.fail({ path: /^\/events$/u, status: 403, message: "endpoint not allowed" })
        swarm.clock.onSleep = (now) => {
            if (now >= Date.parse(T0) + 3000) swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        }
        assert.equal((await swarm.jobs.wait(job.name, { timeoutMs: 60_000 })).phase, "succeeded")
        assert.deepEqual([swarm.clock.sleeps, swarm.engine.openStreams], [[1000, 1000, 1000], 0])
    })

    it("answers a job already finished without opening a stream", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "failed", timestamp: T1 }])
        assert.equal((await swarm.jobs.wait(job.name, { timeoutMs: 1000 })).phase, "failed")
        assert.equal(swarm.engine.calls.some((call) => call.path.startsWith("/events")), false)
    })

    it("reconnects a dropped stream and reads the one job again, so a finish in the gap ends the wait", async () => {
        const swarm = createTestSwarm({ pollIntervalMs: 60_000 })
        swarm.clock.holdSleeps = true
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const waiting = swarm.jobs.wait(job.name, { timeoutMs: 600_000 })
        await settle()
        swarm.engine.endStreams({ broken: true })
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T1 }])
        await swarm.clock.tick(750)
        assert.deepEqual([(await waiting).phase, swarm.clock.now().toISOString()], ["succeeded", "2026-01-01T00:00:00.750Z"])
    })
})

describe("SwarmJobs.logs", () => {
    it("reads stdout and stderr, demultiplexed, with the tail asked for", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setLogs(job.name, [
            { stream: "stdout", text: "rows: 12" },
            { stream: "stderr", text: "warn: slow" },
        ])
        assert.deepEqual(await swarm.jobs.logs(job.name, { tailLines: 50 }), { text: "rows: 12\nwarn: slow\n", truncated: false })
        assert.match(swarm.engine.calls.at(-1)?.path ?? "", /^\/services\/svc1\/logs\?stdout=true&stderr=true&follow=false&timestamps=false&tail=50$/u)
    })

    it("cuts the log at limitBytes and says so", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setLogs(job.name, [{ stream: "stdout", text: "0123456789" }])
        assert.deepEqual(await swarm.jobs.logs(job.name, { limitBytes: 12 }), { text: "0123", truncated: true })
    })

    it("refuses limits outside their range before calling the Engine", async () => {
        const swarm = createTestSwarm()
        for (const options of [{ tailLines: 0 }, { tailLines: 10_001 }, { limitBytes: 0 }, { limitBytes: 16 * 1024 * 1024 + 1 }, { tailLines: 1.5 }]) {
            await assert.rejects(swarm.jobs.logs("report-x", options), { code: SWARM_ERROR_CODES.SpecInvalid })
        }
        assert.deepEqual(swarm.engine.calls, [])
    })
})

describe("SwarmJobs.cancel, list and reap", () => {
    it("cancels by removing the service, and answers false when there is none", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        assert.equal(await swarm.jobs.cancel(job.name), true)
        assert.equal(await swarm.jobs.cancel(job.name), false)
        swarm.engine.fail({ method: "GET", path: /^\/services\//u, status: 500, message: "boom" })
        await assert.rejects(swarm.jobs.cancel(job.name), { code: SWARM_ERROR_CODES.Unknown })
    })

    it("lists this package's jobs carrying the labels, newest first", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        await swarm.jobs.run({ ...SPEC, labels: { team: "a" } })
        swarm.clock.advance(1000)
        await swarm.jobs.run({ ...SPEC, labels: { team: "a" }, deadlineSeconds: 10 })
        await swarm.jobs.run({ ...SPEC, labels: { team: "b" } })
        swarm.engine.services.set("web", { ID: "web", Version: { Index: 1 }, CreatedAt: T2, Spec: { Name: "web", Labels: { [JOB_LABEL]: "true", team: "a" }, Mode: { Replicated: { Replicas: 1 } } } })
        const listed = await swarm.jobs.list({ labels: { team: "a" } })
        assert.deepEqual(
            listed.items.map((job) => [job.name, job.deadlineAt?.toISOString() ?? null]),
            [
                ["report-job2", "2026-01-01T00:00:11.000Z"],
                ["report-job1", null],
            ],
        )
        const filters = swarm.engine.calls.slice(-2).map((call) => JSON.parse(decodeURIComponent(call.path.split("filters=")[1] ?? "")) as unknown)
        assert.deepEqual(filters, [{ label: [`${JOB_LABEL}=true`, "team=a"] }, { service: ["report-job1", "report-job2"] }])
        assert.equal(listed.next, null)
        const none = createTestSwarm()
        assert.deepEqual(await none.jobs.list(), { items: [], next: null })
        assert.equal(none.engine.calls.length, 1)
    })

    it("reaps finished jobs old enough and jobs past their deadline, and keeps the rest", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const old = await swarm.jobs.run(SPEC)
        const recent = await swarm.jobs.run(SPEC)
        const overdue = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 60 })
        const running = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 7200 })
        const pending = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(old.name, [{ state: "failed", timestamp: "2026-01-01T00:10:00.000Z" }])
        swarm.engine.setTasks(recent.name, [{ state: "complete", timestamp: "2026-01-01T00:55:00.000Z" }])
        swarm.engine.setTasks(overdue.name, [{ state: "running" }])
        swarm.engine.setTasks(running.name, [{ state: "running" }])
        swarm.engine.setTasks(pending.name, [])
        swarm.clock.advance(3_600_000)
        const reaped = await swarm.jobs.reap({ olderThanMs: 30 * 60_000 })
        assert.deepEqual(
            reaped.map((job) => [job.name, job.phase, job.reason]).sort(),
            [
                [old.name, "failed", "finished"],
                [overdue.name, "running", "deadline"],
            ],
        )
        assert.deepEqual([...swarm.engine.services.values()].map((service) => service.Spec.Name).sort(), [pending.name, recent.name, running.name].sort())
        await assert.rejects(swarm.jobs.reap({ olderThanMs: -1 }), { code: SWARM_ERROR_CODES.SpecInvalid })
    })

    it("decides a reap from the status alone", () => {
        const at = (iso: string, plus = 0): Date => new Date(Date.parse(iso) + plus)
        const finished: SwarmJobStatus = { name: "j", id: "i", phase: "succeeded", createdAt: at(T0), startedAt: at(T0), finishedAt: at(T1), deadlineAt: null, failure: null, active: 0, succeeded: 1, failed: 0, labels: {} }
        assert.equal(reapReasonOf(finished, at(T1, 999), 1000), null)
        assert.equal(reapReasonOf(finished, at(T1, 1000), 1000), "finished")
        assert.equal(reapReasonOf({ ...finished, finishedAt: null }, at(T0), 0), "finished")
        assert.equal(reapReasonOf({ ...finished, finishedAt: null, createdAt: null }, at(T0), 10), "finished")
        assert.equal(reapReasonOf({ ...finished, phase: "pending", finishedAt: null }, at(T2), 0), null)
        assert.equal(reapReasonOf({ ...finished, phase: "pending", finishedAt: null, deadlineAt: at(T1) }, at(T1), 0), "deadline")
    })

    it("does not report a job another caller removed first", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "complete", timestamp: T0 }])
        swarm.engine.fail({ method: "DELETE", path: /^\/services\/svc1$/u, status: 404, message: "service svc1 not found" })
        assert.deepEqual(await swarm.jobs.reap({ olderThanMs: 0 }), [])
        swarm.engine.fail({ method: "DELETE", path: /^\/services\/svc1$/u, status: 500, message: "boom" })
        await assert.rejects(swarm.jobs.reap({ olderThanMs: 0 }), { code: SWARM_ERROR_CODES.Unknown })
    })

    it("reads the deadline label the package wrote", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 5 })
        const labels = swarm.engine.service(job.name)?.Spec.Labels
        assert.deepEqual(labels, { [JOB_LABEL]: "true", [DEADLINE_LABEL]: String(Date.parse(T0) + 5000) })
    })
})

describe("the off connection", () => {
    it("refuses every call with OFF before checking or sending anything", async () => {
        const engine = new FakeSwarmEngine()
        const swarm = createSwarm({ connection: { kind: "off" } }, engine)
        await assert.rejects(swarm.jobs.run({ ...SPEC, image: "bad" }), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.status("x"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.wait("x", { timeoutMs: 1 }), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.logs("x"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.cancel("x"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.list(), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.jobs.reap({ olderThanMs: 0 }), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.secrets.put("token", "value"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.secrets.remove("token"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.services.restart("web"), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(swarm.services.rotateSecret("web", { target: "t", newSecret: { id: "s", name: "n" } }), { code: SWARM_ERROR_CODES.Off })
        assert.deepEqual(engine.calls, [])
    })

    it("uses the refusing transport when no transport is given", async () => {
        const swarm = createSwarm({ connection: { kind: "off" } })
        await assert.rejects(swarm.jobs.list(), { code: SWARM_ERROR_CODES.Off, kind: "unavailable" })
        await assert.rejects(swarm.jobs.watch({}, () => undefined), { code: SWARM_ERROR_CODES.Off })
        const transport = new OffEngineTransport()
        await assert.rejects(transport.send(), { code: SWARM_ERROR_CODES.Off })
        await assert.rejects(transport.stream(), { code: SWARM_ERROR_CODES.Off })
    })
})

/** A name suffix that counts: job1, job2, ... */
function counter(): () => string {
    let next = 0
    return () => {
        next += 1
        return `job${String(next)}`
    }
}
