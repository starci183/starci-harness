import assert from "node:assert/strict"
import { test } from "node:test"
import { definitionOf } from "../../test/jobs-declarations.ts"
import { liveOf } from "../../test/live-doubles.ts"
import { RecordingHost } from "../../test/queue-doubles.ts"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import { declarationOf } from "./live.declarations.ts"
import { frameOf, frameTopic, isTopic, TOPIC_NAME_MAX, topicOf } from "./live.topic.ts"

test("a frame has another id for each change, no principal, and its time in one form whatever the zone of the connection", () => {
    const live = liveOf({ rev: 7, state: "retrying", nextTryAt: "2026-01-01T07:00:00.5+07:00" })
    const frame = frameOf(live)
    assert.deepEqual(frame, { id: "job-1:7", jobId: "job-1", root: "order-1", queue: "mail", job: "send", state: "retrying", rev: 7, resumeCount: 0, progress: null, nextTryAt: "2026-01-01T00:00:00.500Z" })
    assert.deepEqual(frameOf({ ...live, nextTryAt: "2026-01-01T00:00:00.5+00:00" }), frame)
    assert.deepEqual(frameOf({ ...live, waitsFor: "person" }), { ...frame, waitsFor: "person" })
    assert.deepEqual(frameOf({ ...live, parkedSince: "2026-01-01T07:00:00+07:00" }), { ...frame, parkedSince: "2026-01-01T00:00:00.000Z" })
})

test("two chains never have one topic, and a topic knows its frames", () => {
    const names = [["a", "b:c"], ["a:b", "c"], ["a%3Ab", "c"], ["a", "b%3Ac"]].map(([principalId = "", root = ""]) => frameTopic({ principalId, root }).name)
    assert.equal(new Set(names).size, 4)
    const topic = frameTopic({ principalId: "anna", root: "order-1" })
    assert.equal(topic.name, "jobs:anna:order-1")
    const frame = frameOf(liveOf())
    assert.equal(topic.accepts(JSON.parse(JSON.stringify(frame))), true)
    for (const other of [null, "x", {}, { ...frame, state: "gone" }, { ...frame, id: "job-1:2" }, { ...frame, rev: "1" }]) assert.equal(topic.accepts(other), false)
})

test("a topic no column or hub could hold is none", () => {
    assert.equal(isTopic({ principalId: "a".repeat(200), root: "r" }), true)
    assert.equal(isTopic({ principalId: "a".repeat(201), root: "r" }), false)
    assert.equal(isTopic({ principalId: "", root: "r" }), false)
    // both parts fit their columns, and their name does not fit the column of a hub that keeps frames in a table
    assert.equal(isTopic({ principalId: "a".repeat(150), root: "r".repeat(TOPIC_NAME_MAX - 150) }), false)
    assert.equal(isTopic({ principalId: "\ud800", root: "r" }), false)
})

test("a declaration that throws or names nobody costs the job its followers, and is an error in the log", () => {
    const host = new RecordingHost()
    const of = (topic: () => { readonly principalId: string; readonly root: string }): unknown => topicOf({ queue: "mail", name: "send", progress: { topic } }, {}, host.logger)
    assert.deepEqual(of(() => ({ principalId: "anna", root: "r" })), { principalId: "anna", root: "r" })
    assert.equal(topicOf({ queue: "mail", name: "send" }, {}, host.logger), null)
    assert.equal(host.lines.length, 0)
    assert.equal(of(() => { throw new Error("no order") }), null)
    assert.equal(of(() => ({ principalId: "", root: "r" })), null)
    assert.deepEqual(host.lines.map(({ level, event, fields }) => [level, event, fields]), Array.from({ length: 2 }, () => ["error", JOBS_LOG_EVENTS.TopicRefused, { queue: "mail", job: "send" }]))
})

test("a declaration is found by its queue and job, and a second one that names other followers is refused", () => {
    const progress = { topic: () => ({ principalId: "anna", root: "r" }) }
    const first = definitionOf("live.twice", { progress })
    assert.equal(declarationOf("live.twice", "live.twice"), first)
    const again = definitionOf("live.twice", { progress })
    assert.equal(declarationOf("live.twice", "live.twice"), again)
    for (const other of [undefined, { topic: progress.topic }]) {
        assert.throws(() => definitionOf("live.twice", { progress: other }), (cause: unknown) => cause instanceof JobsError && cause.code === JOBS_ERROR_CODES.DeclarationDuplicate)
    }
    assert.equal(declarationOf("live.twice", "live.other"), undefined)
})
