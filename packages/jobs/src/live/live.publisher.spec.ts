import assert from "node:assert/strict"
import { AsyncLocalStorage } from "node:async_hooks"
import { test } from "node:test"
import { elapse, liveOf, MemoryHub, settled } from "../../test/live-doubles.ts"
import { RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import { JobFramePublisher, WAITING_MAX } from "./live.publisher.ts"
import type { AddressedFrame } from "./live.publisher.ts"
import { frameOf } from "./live.topic.ts"
import type { JobLive } from "./live.topic.ts"

const framed = (more: Partial<JobLive>): AddressedFrame => {
    const live = liveOf(more)
    return { topic: { principalId: live.principalId, root: live.root }, frame: frameOf(live) }
}

const world = () => {
    const host = new RecordingHost()
    const hub = new MemoryHub()
    const line = new JobFramePublisher(hub, host)
    const ids = (): string[] => hub.published.map(({ frame }) => frame.id)
    return { host, hub, line, ids, events: (): string[] => host.lines.map(({ event }) => event) }
}

/** Makes every publish wait until the spec opens the gate. */
const gated = (hub: MemoryHub): { open(): void } => {
    let open = (): void => undefined
    const gate = new Promise<void>((resolve) => { open = resolve })
    hub.before = () => gate
    return { open: () => { hub.before = undefined; open() } }
}

test("whoever puts a frame in does not wait, and the frame goes to the topic of its chain", async () => {
    const { hub, line, ids } = world()
    line.offer([framed({})])
    assert.deepEqual(ids(), [], "not even the first part of a publish runs inside the write")
    await settled()
    assert.deepEqual(hub.published.map(({ topic, frame }) => [topic, frame.id]), [["jobs:anna:order-1", "job-1:1"]])
})

test("a slow hub gets the newest state of each job and no late one", async () => {
    const { hub, line, ids } = world()
    const gate = gated(hub)
    line.offer([framed({ rev: 1 })])
    await settled()
    for (const rev of [2, 4, 3]) line.offer([framed({ rev })])
    line.offer([framed({ jobId: "job-2", rev: 1 })])
    gate.open()
    await settled()
    assert.deepEqual(ids(), ["job-1:1", "job-1:4", "job-2:1"])
})

test("under any load the last state of a job goes out, before the states that pass", async () => {
    const { hub, line, ids } = world()
    const gate = gated(hub)
    line.offer([framed({ jobId: "first" })])
    await settled()
    const states = ["done", "parked", "closed"] as const
    line.offer(states.map((state) => framed({ jobId: state, rev: 9, state })))
    const passing = Array.from({ length: WAITING_MAX * 2 }, (_, index) => framed({ jobId: `p${String(index)}` }))
    for (const frame of passing) line.offer([frame])
    gate.open()
    for (let turn = 0; ids().length < WAITING_MAX + 4 && turn < 500; turn += 1) await settled()
    assert.deepEqual(ids().slice(0, 4), ["first:1", "done:9", "parked:9", "closed:9"])
    assert.equal(ids().length, WAITING_MAX + 4)
    assert.equal(ids().at(-1), `p${String(WAITING_MAX * 2 - 1)}:1`, "of the others the oldest were given up")
})

test("a hub that fails is one line in the log and one when it is back; the last state of a job is tried again, another is not", async () => {
    const { host, hub, line, ids, events } = world()
    hub.before = () => Promise.reject(new Error("away"))
    line.offer([framed({ jobId: "a", state: "done" }), framed({ jobId: "b" })])
    await settled()
    for (let turn = 0; turn < 3; turn += 1) assert.equal(await elapse(host, 1000), 1)
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.HubAway])
    line.offer([framed({ jobId: "a", rev: 5, state: "queued" })])
    await elapse(host, 1000)
    hub.before = undefined
    line.offer([framed({ jobId: "c", state: "parked" })])
    await elapse(host, 1000)
    await elapse(host, 1000)
    assert.ok(ids().includes("c:1"))
    assert.ok(!ids().includes("a:1"), "a newer state of the job took its place")
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.HubAway, JOBS_LOG_EVENTS.HubBack])
})

test("a last state the hub always refuses is tried on and holds up neither the states that pass nor the end of another job", async () => {
    const { host, hub, line, ids, events } = world()
    let refused = 0
    hub.before = ({ jobId }) => {
        if (jobId !== "bad") return Promise.resolve()
        refused += 1
        return Promise.reject(new Error("value too long"))
    }
    line.offer([framed({ jobId: "bad", state: "done" })])
    await settled()
    for (let rev = 1; rev <= 5; rev += 1) {
        line.offer([framed({ jobId: "a", rev }), framed({ jobId: "b", rev })])
        await elapse(host, 1000)
    }
    assert.deepEqual(ids(), [1, 2, 3, 4, 5].flatMap((rev) => [`a:${String(rev)}`, `b:${String(rev)}`]))
    line.offer([framed({ jobId: "c", state: "done" }), framed({ jobId: "d" })])
    await elapse(host, 1000)
    assert.deepEqual(ids().slice(-2), ["c:1", "d:1"])
    assert.equal(refused, 7, "it is tried once a second")
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.HubAway], "one line, not one for each try")
    hub.before = undefined
    await elapse(host, 1000)
    assert.equal(ids().at(-1), "bad:1")
    assert.deepEqual(events(), [JOBS_LOG_EVENTS.HubAway, JOBS_LOG_EVENTS.HubBack])
})

test("states that pass without end do not hold up a last state that was refused once", async () => {
    const { host, hub, line, ids } = world()
    let refusals = 1
    let rev = 0
    hub.before = ({ jobId }) => {
        if (jobId === "ended" && refusals > 0) { refusals -= 1; return Promise.reject(new Error("away")) }
        // whatever is sent, a newer state is there at once
        if (jobId === "busy" && rev < 50) line.offer([framed({ jobId, rev: (rev += 1) + 1 })])
        return Promise.resolve()
    }
    line.offer([framed({ jobId: "ended", state: "done" }), framed({ jobId: "busy" })])
    await settled()
    await elapse(host, 1000)
    assert.ok(ids().includes("ended:1"))
    assert.ok(ids().indexOf("ended:1") <= 1, "after the states that waited when its turn came, and no later ones")
})

test("a hub that never answers has two publishes open at most, however long it lasts", async () => {
    const { host, hub, line } = world()
    let asked = 0
    hub.before = () => { asked += 1; return new Promise(() => undefined) }
    line.offer([framed({ state: "done" })])
    await settled()
    assert.equal(asked, 1)
    await elapse(host, 2000)
    assert.equal(asked, 1, "the next one waits for the one that hangs")
    await elapse(host, 30_000)
    assert.equal(asked, 2)
    await elapse(host, 2000)
    await elapse(host, 30_000)
    for (let rev = 2; rev < 20; rev += 1) line.offer([framed({ rev, state: "done" })])
    await elapse(host, 30_000)
    assert.equal(asked, 2)
})

test("a publish that hung and ended frees the line", async () => {
    const { host, hub, line, ids } = world()
    const gate = gated(hub)
    line.offer([framed({ state: "done" })])
    await settled()
    await elapse(host, 2000)
    line.offer([framed({ jobId: "job-2" })])
    gate.open()
    await settled()
    assert.deepEqual(new Set(ids()), new Set(["job-1:1", "job-2:1"]))
})

test("the line does not run in the scope of the job that woke it", async () => {
    const { hub, line } = world()
    const scope = new AsyncLocalStorage<string>()
    const seen: (string | undefined)[] = []
    hub.before = () => { seen.push(scope.getStore()); return Promise.resolve() }
    scope.run("the transaction of a job", () => { line.offer([framed({})]) })
    await settled()
    assert.deepEqual(seen, [undefined])
})

test("a process that stops lets the line empty for a second and sends nothing after it", async () => {
    const { host, hub, line, ids } = world()
    line.offer([framed({ state: "done" })])
    await line.stop()
    assert.deepEqual(ids(), ["job-1:1"])
    line.offer([framed({ rev: 2 })])
    await settled()
    assert.deepEqual(ids(), ["job-1:1"])
    const stuck = world()
    stuck.hub.before = () => new Promise(() => undefined)
    stuck.line.offer([framed({ state: "done" }), framed({ jobId: "job-2" })])
    await settled()
    const stopping = stuck.line.stop()
    assert.equal(await elapse(stuck.host, 1000), 1)
    await stopping
    await elapse(stuck.host, 2000)
    assert.equal(stuck.hub.published.length, 0)
    assert.ok(host.waits.every(({ cancelled }) => cancelled), "nothing keeps the process alive")
    assert.equal(hub.open.length, 0)
})
