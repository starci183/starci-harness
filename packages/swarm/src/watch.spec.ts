import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES, SwarmError } from "./errors.ts"
import { JOB_LABEL } from "./spec.ts"
import type { SwarmJobSpec } from "./spec.ts"
import { createSwarm } from "./swarm.providers.ts"
import { FakeSwarmEngine, createTestSwarm, settle } from "./testing/index.ts"
import type { TestSwarm } from "./testing/index.ts"
import type { EngineRequest, EngineResponse } from "./engine/transport.ts"
import type { SwarmJobEvent, SwarmJobWatchOptions } from "./watch.ts"

const SPEC: SwarmJobSpec = { namePrefix: "report", image: `registry.example/report@sha256:${"c".repeat(64)}` }
const T0 = Date.UTC(2026, 0, 1)

/** A name suffix that counts: job1, job2, ... */
const counter = (): (() => string) => {
    let next = 0
    return () => {
        next += 1
        return `job${String(next)}`
    }
}

/** A watch whose events and errors are recorded as `type:name` and codes. */
const watching = async (swarm: TestSwarm, options: SwarmJobWatchOptions = {}): Promise<{ events: string[]; errors: SwarmError[]; stop: () => Promise<void>; state: () => ReturnType<Awaited<ReturnType<TestSwarm["jobs"]["watch"]>>["state"]> }> => {
    const events: string[] = []
    const errors: SwarmError[] = []
    const watch = await swarm.jobs.watch(
        {
            ...options,
            onError: (error) => {
                errors.push(error)
            },
        },
        (event: SwarmJobEvent) => {
            events.push(`${event.type}:${event.job.name}:${event.job.phase}`)
        },
    )
    await settle()
    return { events, errors, stop: () => watch.stop(), state: () => watch.state() }
}

const eventsCalls = (swarm: TestSwarm): string[] => swarm.engine.calls.filter((call) => call.path.startsWith("/events")).map((call) => decodeURIComponent(call.path))

describe("SwarmJobs.watch: first list, then the stream from just before it", () => {
    it("delivers added for every job listed, finished for one already finished, and opens the stream since the list", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const running = await swarm.jobs.run(SPEC)
        const done = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(running.name, [{ state: "running" }])
        swarm.engine.setTasks(done.name, [{ state: "complete", timestamp: "2026-01-01T00:00:01.000Z" }])
        const calls = swarm.engine.calls.length
        const watch = await watching(swarm)
        assert.deepEqual(watch.events.sort(), ["added:report-job1:running", "added:report-job2:succeeded", "finished:report-job2:succeeded"])
        // The list, the stream, then one read per create event the Engine replays from `since`: no event twice.
        assert.deepEqual(
            swarm.engine.calls.slice(calls).map((call) => `${call.method} ${call.path.split("?")[0] ?? ""}`),
            ["GET /services", "GET /tasks", "GET /events", "GET /services/svc1", "GET /tasks", "GET /services/svc2", "GET /tasks"],
        )
        assert.deepEqual(eventsCalls(swarm), [`/events?since=${String((T0 - 5000) / 1000)}&filters={"type":["service"],"scope":["swarm"]}`])
        assert.deepEqual(watch.state(), { connected: true, stopped: false, lastEventAt: new Date(T0), reconnects: 0, lastError: null, jobs: 2 })
        await watch.stop()
    })

    it("does not miss a job created between the list and the stream: the stream reaches back with since", async () => {
        /** An engine on which a job appears right after the watch read the task list. */
        class RacingEngine extends FakeSwarmEngine {
            racing: (() => void) | undefined
            override send(request: EngineRequest): Promise<EngineResponse> {
                const answer = super.send(request)
                if (request.path.includes("/tasks") && this.racing !== undefined) {
                    const race = this.racing
                    this.racing = undefined
                    race()
                }
                return answer
            }
        }
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const engine = new RacingEngine(swarm.clock)
        const racing = { ...createSwarm({ connection: { kind: "socket", path: "/nonexistent.sock" }, clock: swarm.clock, timers: swarm.clock, nameSuffix: counter() }, engine) }
        await racing.jobs.run(SPEC)
        engine.racing = () => {
            void racing.jobs.run(SPEC)
        }
        const events: string[] = []
        const watch = await racing.jobs.watch({}, (event) => {
            events.push(`${event.type}:${event.job.name}`)
        })
        await settle()
        assert.deepEqual(events, ["added:report-job1", "added:report-job2"])
        await watch.stop()
    })
})

describe("SwarmJobs.watch: live events", () => {
    it("adds a job on create, finishes it once on update, and removes it on remove", async () => {
        const swarm = createTestSwarm()
        const watch = await watching(swarm)
        const job = await swarm.jobs.run(SPEC)
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        swarm.engine.emit({ action: "update", id: job.id })
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "failed", err: "task: non-zero exit (1)", exitCode: 1 }])
        swarm.engine.emit({ action: "update", id: job.id })
        await settle()
        swarm.engine.emit({ action: "update", id: job.id })
        await settle()
        assert.equal(await swarm.jobs.cancel(job.name), true)
        await settle()
        assert.deepEqual(watch.events, ["added:report-abcd1234:pending", "changed:report-abcd1234:running", "finished:report-abcd1234:failed", "removed:report-abcd1234:failed"])
        assert.equal(watch.state().jobs, 0)
        await watch.stop()
    })

    it("sees a task finish with no event at all on the re-read timer, and reads nothing once every job is finished", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const watch = await watching(swarm, { resyncIntervalMs: 3000 })
        swarm.engine.setTasks(job.name, [{ state: "complete" }])
        await swarm.clock.tick(2999)
        assert.deepEqual(watch.events, ["added:report-abcd1234:running"])
        await swarm.clock.tick(1)
        assert.deepEqual(watch.events, ["added:report-abcd1234:running", "finished:report-abcd1234:succeeded"])
        const calls = swarm.engine.calls.length
        await swarm.clock.tick(9000)
        assert.equal(swarm.engine.calls.length, calls)
        await watch.stop()
    })

    it("reports a timed re-read that fails and reads again on the next tick", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run(SPEC)
        const watch = await watching(swarm, { resyncIntervalMs: 1000 })
        swarm.engine.fail({ method: "GET", path: /^\/services$/u, status: 500, message: "boom" })
        await swarm.clock.tick(1000)
        assert.deepEqual([watch.errors.map((error) => error.code), watch.state().connected], [[SWARM_ERROR_CODES.Unknown], true])
        swarm.engine.setTasks(job.name, [{ state: "complete" }])
        await swarm.clock.tick(1000)
        assert.deepEqual(watch.events, ["added:report-abcd1234:pending", "finished:report-abcd1234:succeeded"])
        await watch.stop()
    })

    it("keeps to the labels asked for and ignores services that are not jobs of this package", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const watch = await watching(swarm, { labels: { team: "a" } })
        await swarm.jobs.run({ ...SPEC, labels: { team: "a" } })
        await swarm.jobs.run({ ...SPEC, labels: { team: "b" } })
        swarm.engine.services.set("web", { ID: "web", Version: { Index: 1 }, CreatedAt: new Date(T0).toISOString(), Spec: { Name: "web", Labels: { [JOB_LABEL]: "true", team: "a" }, Mode: { Replicated: { Replicas: 1 } } } })
        swarm.engine.emit({ action: "create", id: "web" })
        swarm.engine.emit({ type: "node", action: "update", id: "node1" })
        await settle()
        assert.deepEqual(watch.events, ["added:report-job1:pending"])
        await watch.stop()
    })

    it("does not report a job past its deadline as finished: status still reads it running; reap's removal is reported", async () => {
        const swarm = createTestSwarm()
        const job = await swarm.jobs.run({ ...SPEC, deadlineSeconds: 10 })
        swarm.engine.setTasks(job.name, [{ state: "running" }])
        const watch = await watching(swarm)
        await swarm.clock.tick(60_000)
        assert.deepEqual(watch.events, ["added:report-abcd1234:running"])
        assert.equal((await swarm.jobs.reap({ olderThanMs: 0 }))[0]?.reason, "deadline")
        await settle()
        assert.deepEqual(watch.events, ["added:report-abcd1234:running", "removed:report-abcd1234:running"])
        await watch.stop()
    })
})

describe("SwarmJobs.watch: reconnect and the gap", () => {
    it("reconnects after the stream ends, from the last event's time, and lists again so a finish and a removal in the gap are reported", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const finishing = await swarm.jobs.run(SPEC)
        const vanishing = await swarm.jobs.run(SPEC)
        const watch = await watching(swarm)
        swarm.clock.advance(7000)
        swarm.engine.emit({ action: "update", id: finishing.id })
        await settle()
        swarm.engine.endStreams()
        await settle()
        assert.deepEqual([watch.state().connected, watch.state().reconnects, watch.state().lastError], [false, 1, SWARM_ERROR_CODES.Unavailable])
        assert.deepEqual(watch.errors.map((error) => [error.code, error.context.reason]), [[SWARM_ERROR_CODES.Unavailable, "stream ended"]])
        swarm.engine.setTasks(finishing.name, [{ state: "complete" }])
        swarm.engine.services.delete(vanishing.id)
        swarm.engine.forgetEvents()
        assert.deepEqual(swarm.clock.pending()[0], 750)
        await swarm.clock.tick(750)
        assert.deepEqual(watch.events.slice(2), ["finished:report-job1:succeeded", "removed:report-job2:pending"])
        assert.equal(eventsCalls(swarm).at(-1)?.split("&")[0], `/events?since=${String((T0 + 7000) / 1000)}`)
        assert.equal(watch.state().connected, true)
        await watch.stop()
    })

    it("reconnects after a broken stream and replays what the Engine still holds since the last event", async () => {
        const swarm = createTestSwarm()
        const watch = await watching(swarm)
        swarm.engine.endStreams({ broken: true })
        await settle()
        const job = await swarm.jobs.run(SPEC)
        await swarm.clock.tick(750)
        assert.deepEqual(watch.events, ["added:report-abcd1234:pending"])
        assert.equal(job.id, "svc1")
        await watch.stop()
    })

    it("backs off exponentially with jitter up to the cap, and starts over after a stream opened", async () => {
        const randoms = [0, 0.5, 0.999, 0, 0]
        const swarm = createTestSwarm({ random: () => randoms.shift() ?? 0 })
        swarm.engine.fail({ path: /^\/events$/u, status: 503, message: "This node is not a swarm manager.", times: 4 })
        const watch = await watching(swarm, { initialBackoffMs: 100, maxBackoffMs: 300 })
        const delays: number[] = []
        for (let attempt = 0; attempt < 4; attempt += 1) {
            const next = swarm.clock.pending()[0] ?? 0
            delays.push(next)
            await swarm.clock.tick(next)
        }
        assert.deepEqual(delays, [50, 150, 300, 150])
        assert.deepEqual([watch.state().connected, watch.state().reconnects], [true, 4])
        assert.deepEqual(new Set(watch.errors.map((error) => error.code)), new Set([SWARM_ERROR_CODES.NotManager]))
        swarm.engine.endStreams()
        await settle()
        assert.equal(swarm.clock.pending().find((delay) => delay < 1000), 50)
        await watch.stop()
    })

    it("retries a first list that failed, and survives a read that fails while connected", async () => {
        const swarm = createTestSwarm()
        await swarm.jobs.run(SPEC)
        swarm.engine.fail({ method: "GET", path: /^\/services$/u, status: 500, message: "boom" })
        const watch = await watching(swarm)
        assert.deepEqual([watch.events, watch.errors.map((error) => error.code), watch.state().connected], [[], [SWARM_ERROR_CODES.Unknown], false])
        await swarm.clock.tick(750)
        assert.deepEqual(watch.events, ["added:report-abcd1234:pending"])
        swarm.engine.fail({ method: "GET", path: /^\/services\/svc1$/u, status: 500, message: "boom" })
        swarm.engine.emit({ action: "update", id: "svc1" })
        await settle()
        assert.deepEqual([watch.errors.length, watch.state().connected], [2, true])
        await watch.stop()
    })

    it("reports a re-list that fails after a reconnect and tries again", async () => {
        const swarm = createTestSwarm()
        const watch = await watching(swarm)
        swarm.engine.endStreams()
        await settle()
        swarm.engine.fail({ method: "GET", path: /^\/services$/u, status: 500, message: "boom" })
        await swarm.clock.tick(750)
        assert.deepEqual([watch.state().connected, swarm.engine.openStreams, watch.state().reconnects], [false, 0, 2])
        await swarm.clock.tick(swarm.clock.pending()[0] ?? 0)
        assert.deepEqual([watch.state().connected, swarm.engine.openStreams], [true, 1])
        await watch.stop()
    })
})

describe("SwarmJobs.watch: handlers, stop and state", () => {
    it("reports a handler that throws as HANDLER_FAILED and keeps delivering", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const errors: SwarmError[] = []
        const seen: string[] = []
        const watch = await swarm.jobs.watch(
            {
                onError: (error) => {
                    errors.push(error)
                    throw new Error("onError itself fails")
                },
            },
            (event) => {
                seen.push(event.job.name)
                if (event.job.name === "report-job1") throw new Error("handler bug")
                return Promise.reject(new Error("async handler bug"))
            },
        )
        await swarm.jobs.run(SPEC)
        await swarm.jobs.run(SPEC)
        await settle()
        assert.deepEqual(seen, ["report-job1", "report-job2"])
        assert.deepEqual(errors.map((error) => [error.code, error.kind, error.context.event, error.context.name, (error.cause as Error).message]), [
            [SWARM_ERROR_CODES.HandlerFailed, "internal", "added", "report-job1", "handler bug"],
            [SWARM_ERROR_CODES.HandlerFailed, "internal", "added", "report-job2", "async handler bug"],
        ])
        assert.equal(watch.state().lastError, SWARM_ERROR_CODES.HandlerFailed)
        await watch.stop()
    })

    it("serializes the calls for one job in order while another job's call runs alongside", async () => {
        const swarm = createTestSwarm({ nameSuffix: counter() })
        const log: string[] = []
        let release = (): void => undefined
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        const watch = await swarm.jobs.watch({}, async (event) => {
            log.push(`start ${event.type} ${event.job.name}`)
            if (event.job.name === "report-job1" && event.type === "added") await gate
            log.push(`end ${event.type} ${event.job.name}`)
        })
        const first = await swarm.jobs.run(SPEC)
        await settle()
        swarm.engine.setTasks(first.name, [{ state: "complete" }])
        swarm.engine.emit({ action: "update", id: first.id })
        await swarm.jobs.run(SPEC)
        await settle()
        assert.deepEqual(log, ["start added report-job1", "start added report-job2", "end added report-job2"])
        release()
        await settle()
        assert.deepEqual(log.slice(3), ["end added report-job1", "start finished report-job1", "end finished report-job1"])
        await watch.stop()
    })

    it("stops once: closes the stream, cancels the timers, waits for the handler in flight and hands over nothing more", async () => {
        const swarm = createTestSwarm()
        let release = (): void => undefined
        const calls: string[] = []
        const watch = await swarm.jobs.watch({}, async (event) => {
            calls.push(event.type)
            await new Promise<void>((resolve) => {
                release = resolve
            })
        })
        const job = await swarm.jobs.run(SPEC)
        await settle()
        swarm.engine.setTasks(job.name, [{ state: "complete" }])
        swarm.engine.emit({ action: "update", id: job.id })
        await settle()
        let stopped = false
        const stopping = watch.stop().then(() => {
            stopped = true
        })
        assert.equal(watch.stop(), watch.stop())
        await settle()
        assert.deepEqual([stopped, swarm.engine.openStreams, swarm.clock.pending()], [false, 0, []])
        release()
        await stopping
        assert.deepEqual([calls, watch.state().stopped, watch.state().connected], [["added"], true, false])
    })

    it("stops while it backs off", async () => {
        const swarm = createTestSwarm()
        swarm.engine.fail({ path: /^\/events$/u, status: 500, message: "boom" })
        const watch = await watching(swarm)
        assert.equal(swarm.clock.pending().length, 1)
        await watch.stop()
        assert.deepEqual([swarm.clock.pending(), swarm.engine.openStreams], [[], 0])
    })

    it("is stopped with every other watch by onApplicationShutdown", async () => {
        const swarm = createTestSwarm()
        const one = await watching(swarm)
        const two = await watching(swarm, { labels: { team: "a" } })
        assert.equal(swarm.engine.openStreams, 2)
        await swarm.jobs.onApplicationShutdown()
        assert.deepEqual([one.state().stopped, two.state().stopped, swarm.engine.openStreams], [true, true, 0])
        await swarm.jobs.onApplicationShutdown()
    })

    it("refuses on the off connection and refuses bad timings before calling the Engine", async () => {
        const engine = new FakeSwarmEngine()
        const off = createSwarm({ connection: { kind: "off" } }, engine)
        await assert.rejects(off.jobs.watch({}, () => undefined), { code: SWARM_ERROR_CODES.Off })
        const swarm = createTestSwarm()
        for (const options of [{ resyncIntervalMs: 0 }, { initialBackoffMs: 1.5 }, { initialBackoffMs: 500, maxBackoffMs: 100 }, { maxBackoffMs: -1 }]) {
            await assert.rejects(swarm.jobs.watch(options, () => undefined), { code: SWARM_ERROR_CODES.SpecInvalid }, JSON.stringify(options))
        }
        assert.deepEqual([engine.calls, swarm.engine.calls], [[], []])
        const larger = await swarm.jobs.watch({ initialBackoffMs: 60_000 }, () => undefined)
        await larger.stop()
    })

    it("wraps an error that is not a SwarmError", async () => {
        const swarm = createTestSwarm()
        const engine = swarm.engine
        const original = engine.send.bind(engine)
        let throwing = true
        engine.send = (request) => {
            if (throwing && request.path.includes("/services?")) {
                throwing = false
                return Promise.reject(new TypeError("socket gone"))
            }
            return original(request)
        }
        const watch = await watching(swarm)
        assert.deepEqual(watch.errors.map((error) => [error.code, error.context.operation]), [[SWARM_ERROR_CODES.Unknown, "watch"]])
        await watch.stop()
        assert.ok(new SwarmError(SWARM_ERROR_CODES.HandlerFailed) instanceof SwarmError)
    })
})

describe("FakeSwarmEngine events, for an application's own consumer specs", () => {
    it("streams the events that pass the filters, replays from since, keeps a bounded history and can be cut", async () => {
        const swarm = createTestSwarm()
        const engine = swarm.engine
        engine.eventHistoryLimit = 2
        engine.emit({ action: "create", id: "s0" })
        swarm.clock.advance(2000)
        engine.emit({ action: "create", id: "s1", attributes: { name: "one", tier: "jobs" } })
        engine.emit({ type: "node", action: "update", id: "n1" })
        assert.deepEqual(engine.events.map((event) => event.Actor.ID), ["s1", "n1"])
        const seen: string[] = []
        const filters = { type: ["service"], event: ["create", "remove"], label: ["tier=jobs"], service: ["one"] }
        const controller = new AbortController()
        const response = await engine.stream(
            { method: "GET", path: `/v1.44/events?since=${String(T0 / 1000 + 1)}&filters=${encodeURIComponent(JSON.stringify(filters))}`, maxBytes: 1024 },
            (chunk) => seen.push(new TextDecoder().decode(chunk).trim()),
            controller.signal,
        )
        engine.emit({ action: "update", id: "s1", attributes: { name: "one", tier: "jobs" } })
        engine.emit({ action: "remove", id: "s1", attributes: { name: "one", tier: "jobs" } })
        engine.emit({ action: "remove", id: "s2", attributes: { name: "two" } })
        assert.deepEqual(seen.map((line) => (JSON.parse(line) as { Action: string }).Action), ["create", "remove"])
        controller.abort()
        await response.ended
        assert.equal(engine.openStreams, 0)
        const refused = await engine.stream({ method: "GET", path: "/v1.44/nope", maxBytes: 10 }, () => undefined, new AbortController().signal)
        assert.equal(refused.status, 404)
        engine.forgetEvents()
        assert.deepEqual(engine.events, [])
        const aborted = new AbortController()
        aborted.abort()
        await (await engine.stream({ method: "GET", path: "/v1.44/events", maxBytes: 10 }, () => undefined, aborted.signal)).ended
        assert.equal(engine.openStreams, 0)
    })
})
