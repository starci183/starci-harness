import assert from "node:assert/strict"
import { test } from "node:test"
import type { Subscription } from "rxjs"
import type { EntityManager } from "typeorm"
import { elapse, liveOf, MemoryHub, settled } from "../../test/live-doubles.ts"
import { RecordingDatabase, RecordingHost } from "../../test/queue-doubles.ts"
import type { JobsQueryRunner } from "../database.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import type { JobFollowMessage, JobFollowRequest } from "./live.contracts.ts"
import { JobFollowService } from "./live.follow.ts"
import { FOLLOWED_JOBS_MAX } from "./live.reader.ts"
import { BUFFER_MAX, FOLLOW_READ_EVERY_MS } from "./live.stream.ts"
import { frameOf, frameTopic } from "./live.topic.ts"
import type { JobLive } from "./live.topic.ts"

const CALLER = { id: "anna-herself" }
const REQUEST: JobFollowRequest = { caller: CALLER, principalId: "anna", roots: ["order-1"] }
const TOPIC = frameTopic({ principalId: "anna", root: "order-1" })

interface World {
    readonly host: RecordingHost
    readonly hub: MemoryHub
    readonly database: RecordingDatabase
    readonly follow: JobFollowService
    /** The rows of the next reads. */
    rows: JobLive[]
    /** The word of the app. */
    allowed: () => Promise<boolean>
    readonly asked: JobFollowRequest[]
    /** What the next read does before it answers. */
    readonly reads: { before?: (() => void) | undefined; hold?: Promise<void> | undefined }
}

const world = ({ hubbed = true, access = true }: { readonly hubbed?: boolean; readonly access?: boolean } = {}): World => {
    const host = new RecordingHost()
    const hub = new MemoryHub()
    const reads: World["reads"] = {}
    const asked: JobFollowRequest[] = []
    const database = new RecordingDatabase({
        job_live_for: () => {
            const answer = made.rows.map((live) => ({ live }))
            reads.before?.()
            return answer
        },
    })
    const manager: JobsQueryRunner = {
        query: async (sql, args) => {
            await reads.hold
            return database.manager.query(sql, args)
        },
    }
    const mayFollow = (request: JobFollowRequest): Promise<boolean> => {
        asked.push(request)
        return made.allowed()
    }
    const follow = new JobFollowService({ manager: manager as EntityManager, schema: "app_jobs" }, host, { hub: hubbed ? hub : undefined, access: access ? { mayFollow } : undefined })
    const made: World = { host, hub, database, follow, rows: [liveOf()], allowed: () => Promise.resolve(true), asked, reads }
    return made
}

interface Client {
    readonly got: string[]
    readonly messages: JobFollowMessage[]
    readonly end: { how?: "complete" | "error" }
    readonly subscription: Subscription
}

const said = (message: JobFollowMessage): string => {
    if (message.type === "beat") return "beat"
    if (message.type === "job") return `${message.data.id} ${message.data.state}`
    return `snapshot ${message.data.jobs.map(({ id, state }) => `${id} ${state}`).join(", ")}${message.data.cut ? " cut" : ""}`
}

const connect = async ({ follow }: World, request: JobFollowRequest = REQUEST): Promise<Client> => {
    const messages: JobFollowMessage[] = []
    const got: string[] = []
    const end: Client["end"] = {}
    const stream = await follow.follow(request)
    const subscription = stream.subscribe({
        next: (message) => {
            messages.push(message)
            got.push(said(message))
        },
        error: () => { end.how = "error" },
        complete: () => { end.how = "complete" },
    })
    await settled()
    return { got, messages, end, subscription }
}

const codeOf = async (attempt: Promise<unknown>): Promise<string | undefined> => {
    const cause: unknown = await attempt.then(() => undefined, (error: unknown) => error)
    return cause instanceof JobsError ? cause.code : undefined
}

test("a client gets where the jobs stand and then each change, newer ones only", async () => {
    const all = world()
    const client = await connect(all)
    for (const rev of [2, 2, 1, 3]) await all.hub.publish(TOPIC, frameOf(liveOf({ rev, state: rev === 3 ? "done" : "running" })))
    await settled()
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "job-1:2 running", "job-1:3 done"])
    assert.deepEqual(all.database.argsOf("job_live_for"), [["anna", ["order-1"], FOLLOWED_JOBS_MAX + 1]])
    client.subscription.unsubscribe()
    assert.deepEqual(all.hub.open, [])
    assert.ok(all.host.waits.every(({ cancelled }) => cancelled))
})

test("nobody follows without a clear yes of the app, and nothing is read or subscribed before it", async () => {
    const answers: readonly (() => Promise<boolean>)[] = [() => Promise.resolve(false), () => Promise.reject(new Error("away")), () => { throw new Error("broken") }, () => Promise.resolve("yes" as unknown as boolean)]
    for (const allowed of answers) {
        const all = world()
        all.allowed = allowed
        assert.equal(await codeOf(all.follow.follow(REQUEST)), JOBS_ERROR_CODES.FollowRefused)
        assert.equal(await codeOf(all.follow.assertMayFollow(REQUEST)), JOBS_ERROR_CODES.FollowRefused)
        assert.deepEqual([all.database.calls.length, all.hub.open.length], [0, 0])
    }
    const unnamed = world({ access: false })
    assert.equal(await codeOf(unnamed.follow.follow(REQUEST)), JOBS_ERROR_CODES.FollowRefused)
    assert.deepEqual(unnamed.host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.FollowAccessMissing])
    const all = world()
    await all.follow.assertMayFollow(REQUEST)
    assert.deepEqual(all.asked, [REQUEST])
})

test("an app that does not say in time whether somebody may follow has said no", async () => {
    const all = world()
    all.allowed = () => new Promise(() => undefined)
    const refused = codeOf(all.follow.follow(REQUEST))
    assert.equal(await elapse(all.host, 5000), 1)
    assert.equal(await refused, JOBS_ERROR_CODES.FollowRefused)
    // the same while the stream is open
    all.allowed = () => Promise.resolve(true)
    const client = await connect(all)
    all.allowed = () => new Promise(() => undefined)
    await elapse(all.host, 1000)
    assert.equal(client.end.how, undefined)
    await elapse(all.host, 5000)
    assert.equal(client.end.how, "complete")
    assert.deepEqual(all.hub.open, [])
})

test("a request no stream could answer is refused by name before the app is asked", async () => {
    const all = world()
    const many = Array.from({ length: 21 }, (_, index) => `order-${String(index)}`)
    for (const roots of [[], many, ["x".repeat(201)], [""]]) assert.equal(await codeOf(all.follow.follow({ ...REQUEST, roots })), JOBS_ERROR_CODES.FollowInvalid)
    assert.equal(all.asked.length, 0)
    const client = await connect(all, { ...REQUEST, roots: [...many.slice(0, 19), "order-1"] })
    assert.equal(all.hub.open.length, 19, "a root named twice is one")
    client.subscription.unsubscribe()
})

test("what happens between the subscription and the read is neither lost nor doubled", async () => {
    const all = world()
    all.reads.before = () => {
        all.reads.before = undefined
        // committed after the read looked: one it does not have, and one it has already
        void all.hub.publish(TOPIC, frameOf(liveOf({ rev: 1 })))
        void all.hub.publish(TOPIC, frameOf(liveOf({ rev: 2, state: "done" })))
    }
    const client = await connect(all)
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "job-1:2 done"])
})

test("a lost frame is read after one second, after four, and then every fifteen", async () => {
    const all = world()
    const client = await connect(all)
    all.rows = [liveOf({ rev: 2 })]
    assert.equal(await elapse(all.host, 1000), 1)
    all.rows = [liveOf({ rev: 3, state: "parked" }), liveOf({ jobId: "job-2" })]
    assert.equal(await elapse(all.host, 4000), 1)
    assert.equal(await elapse(all.host, FOLLOW_READ_EVERY_MS), 1)
    all.rows = [liveOf({ rev: 3, state: "parked", progress: { done: 1, total: 2, labelKey: "k" } }), liveOf({ jobId: "job-2", rev: 0 })]
    assert.equal(await elapse(all.host, FOLLOW_READ_EVERY_MS), 1)
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "job-1:2 running", "job-1:3 parked", "job-2:1 running", "beat", "job-1:3 parked", "job-2:0 running"])
    assert.equal(all.asked.length, 5, "the app is asked before each read")
})

test("a job that is gone is closed for the client, unless it was over or the read was cut", async () => {
    const all = world()
    all.rows = [liveOf(), liveOf({ jobId: "over", state: "done" })]
    const client = await connect(all)
    all.rows = Array.from({ length: FOLLOWED_JOBS_MAX + 1 }, (_, index) => liveOf({ jobId: `n${String(index)}` }))
    await elapse(all.host, 1000)
    assert.equal(client.got.length, 1 + FOLLOWED_JOBS_MAX, "a read that left jobs out says nothing of them")
    all.rows = all.rows.slice(0, FOLLOWED_JOBS_MAX)
    await elapse(all.host, 4000)
    assert.deepEqual(client.got.slice(1 + FOLLOWED_JOBS_MAX), ["job-1:2 closed"])
    const cut = world()
    cut.rows = Array.from({ length: FOLLOWED_JOBS_MAX + 1 }, (_, index) => liveOf({ jobId: `n${String(index)}` }))
    const [first] = (await connect(cut)).messages
    assert.deepEqual([first?.type, first?.type === "snapshot" && first.data.cut, first?.type === "snapshot" && first.data.jobs.length], ["snapshot", true, FOLLOWED_JOBS_MAX])
})

test("access that ends closes the stream at the next read, before it reads", async () => {
    const all = world()
    const client = await connect(all)
    all.allowed = () => Promise.resolve(false)
    await elapse(all.host, 1000)
    await all.hub.publish(TOPIC, frameOf(liveOf({ rev: 9 })))
    await settled()
    assert.deepEqual([client.end.how, client.got, all.hub.open, all.database.calls.length], ["complete", ["snapshot job-1:1 running"], [], 1])
})

test("a hub that ends, fails or throws ends no stream: the next read says it and subscribes again", async () => {
    const all = world()
    const client = await connect(all)
    all.hub.drop()
    await settled()
    assert.deepEqual(all.hub.open, [])
    all.rows = [liveOf({ rev: 2 })]
    await elapse(all.host, 1000)
    assert.deepEqual(all.hub.open, [TOPIC.name])
    all.hub.drop(new Error("the connection broke"))
    await elapse(all.host, 4000)
    await all.hub.publish(TOPIC, frameOf(liveOf({ rev: 3 })))
    await settled()
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "job-1:2 running", "beat", "job-1:3 running"])
    assert.equal(client.end.how, undefined)
    assert.deepEqual(all.host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.FollowHubLost])
})

test("without a hub the reads alone say it", async () => {
    const all = world({ hubbed: false })
    const client = await connect(all)
    all.rows = [liveOf({ rev: 2, state: "done" })]
    await elapse(all.host, 1000)
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "job-1:2 done"])
    client.subscription.unsubscribe()
})

test("more frames than a read may keep waiting are dropped and read again at once", async () => {
    const all = world()
    const client = await connect(all)
    let release = (): void => undefined
    all.reads.hold = new Promise((resolve) => { release = resolve })
    await elapse(all.host, 1000)
    for (let rev = 2; rev <= BUFFER_MAX + 2; rev += 1) await all.hub.publish(TOPIC, frameOf(liveOf({ rev })))
    await settled()
    all.reads.hold = undefined
    release()
    await settled()
    all.rows = [liveOf({ rev: BUFFER_MAX + 2, state: "done" })]
    assert.equal(await elapse(all.host, 0), 1, "it does not wait for its turn")
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "beat", `job-1:${String(BUFFER_MAX + 2)} done`])
})

test("a first read that fails ends the stream with its cause, a later one is a line in the log", async () => {
    const failing = world()
    failing.reads.before = () => { throw new Error("the database is away") }
    assert.equal((await connect(failing)).end.how, "error")
    assert.deepEqual(failing.hub.open, [])
    const all = world()
    const client = await connect(all)
    all.reads.before = () => { throw new Error("the database is away") }
    await elapse(all.host, 1000)
    all.reads.before = undefined
    all.rows = [liveOf({ rev: 2 })]
    await elapse(all.host, 4000)
    assert.deepEqual(client.got, ["snapshot job-1:1 running", "beat", "job-1:2 running"])
    assert.deepEqual(all.host.lines.map(({ event }) => event), [JOBS_LOG_EVENTS.FollowReadFailed])
})

test("a client that leaves while access is asked leaves nothing behind, and one that leaves during a read gets nothing more", async () => {
    const all = world()
    // Nest never subscribes to the stream of a client that is gone
    await all.follow.follow(REQUEST)
    await settled()
    assert.deepEqual([all.hub.open, all.database.calls.length, all.host.waits.filter(({ cancelled }) => !cancelled)], [[], 0, []])
    const client = await connect(all)
    all.reads.before = () => { client.subscription.unsubscribe() }
    all.rows = [liveOf({ rev: 2 })]
    await elapse(all.host, 1000)
    assert.deepEqual(client.got, ["snapshot job-1:1 running"])
    assert.deepEqual([all.hub.open, all.host.waits.filter(({ cancelled }) => !cancelled)], [[], []])
})

test("a process that stops ends its open streams", async () => {
    const all = world()
    const client = await connect(all)
    all.follow.beforeApplicationShutdown()
    assert.equal(client.end.how, "complete")
    assert.deepEqual(all.hub.open, [])
})
