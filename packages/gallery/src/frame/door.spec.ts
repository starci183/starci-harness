// The door of a frame: what is answered from the job and answers.json, and that nothing else leaves.
import assert from "node:assert/strict"
import { test } from "node:test"
import { install } from "./door.ts"
import type { Job } from "./job.ts"

const job = (more: Partial<Job> = {}): Job => ({
    id: "x", kind: "page", component: "X", select: null, route: { pathname: "/", search: "", params: {}, segments: [] }, page: "page.tsx", layouts: [], errors: [], outer: [], missing: null, special: null, isLoading: false, now: null, guest: false, storage: {}, waitFor: null, actions: [], rest: [], mock: {}, user: { id: "u", email: "u@example.com", name: "U" }, assets: ["/data"], ...more,
})

function frame(mock: Job["mock"], defaults: Record<string, unknown> = {}, more: Partial<Job> = {}) {
    const sent: string[] = []
    const scope = {
        fetch: (input: RequestInfo | URL): Promise<Response> => {
            sent.push(input instanceof URL ? input.href : typeof input === "string" ? input : input.url)
            return Promise.resolve(new Response("{}"))
        },
        location: new URL("http://127.0.0.1:1/frames/web/shape.html") as unknown as Location,
    } as unknown as typeof globalThis
    const door = install(scope, job({ mock, ...more }), defaults)
    const graphql = async (operationName: string, variables?: Record<string, unknown>): Promise<unknown> => (await scope.fetch("http://api.invalid/graphql", { method: "POST", body: JSON.stringify({ operationName, variables }) })).json()
    return { scope, door, sent, graphql }
}

test("an operation is answered by the shape, else by answers.json, else by no one", async () => {
    const { door, graphql } = frame({ A: { data: 1 } }, { A: { data: 0 }, B: { data: 2 } })
    assert.deepEqual([await graphql("A"), await graphql("B")], [{ data: 1 }, { data: 2 }])
    assert.match(JSON.stringify(await graphql("C")), /no answer for operation C/u)
    assert.deepEqual([...door.unanswered], ["C"])
})

test("$after, $vary and $sequence pick the answer of this request", async () => {
    const { graphql } = frame({ Save: { data: "saved" }, Read: { $after: "Save", then: { data: "new" }, else: { data: "old" } }, One: { $vary: "id", by: { "7": { data: "seven" } }, else: { data: "other" } }, Two: { $sequence: [{ data: 1 }, { data: 2 }] } })
    assert.deepEqual(await graphql("Read"), { data: "old" })
    await graphql("Save")
    assert.deepEqual(await graphql("Read"), { data: "new" })
    assert.deepEqual([await graphql("One", { input: { id: 7 } }), await graphql("One")], [{ data: "seven" }, { data: "other" }])
    assert.deepEqual([await graphql("Two"), await graphql("Two"), await graphql("Two")], [{ data: 1 }, { data: 2 }, { data: 2 }])
})

test("a path key answers its method first, a stream stays open and silent, and nothing unanswered leaves the frame", async () => {
    const { scope, door, sent } = frame({ "/me": { any: 1 }, "POST /me": { $status: 201, posted: 1 } }, {}, { guest: true, rest: [{ match: "/r$", json: { r: 1 } }] })
    assert.deepEqual(await (await scope.fetch("http://api.invalid/me")).json(), { any: 1 })
    const posted = await scope.fetch("http://api.invalid/me", { method: "POST" })
    assert.deepEqual([posted.status, await posted.json()], [201, { posted: 1 }])
    assert.deepEqual(await (await scope.fetch("http://api.invalid/r")).json(), { r: 1 })
    assert.equal((await scope.fetch("http://api.invalid/auth/session")).status, 401)
    const stop = new AbortController()
    const stream = await scope.fetch("http://api.invalid/runs/events", { headers: { Accept: "text/event-stream" }, signal: stop.signal })
    assert.equal(stream.headers.get("content-type"), "text/event-stream")
    const reading = stream.body?.getReader().read()
    stop.abort()
    await assert.rejects(reading ?? Promise.resolve())
    assert.equal((await scope.fetch("http://api.invalid/none")).status, 404)
    assert.deepEqual([...door.unanswered], ["GET /none"])
    await scope.fetch("http://127.0.0.1:1/data/web/x.json")
    await scope.fetch("https://elsewhere.invalid/data/x")
    assert.deepEqual(sent, ["http://127.0.0.1:1/data/web/x.json"])
})
