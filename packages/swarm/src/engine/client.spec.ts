import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES, isSwarmError } from "../errors.ts"
import { multiplexed } from "../testing/index.ts"
import { EngineClient, EventFramer, MAX_EVENT_BYTES, codeOfStatus, demultiplex, eventOf } from "./client.ts"
import type { EngineEvent } from "./types.ts"
import type { EngineRequest, EngineResponse, EngineStreamResponse, EngineTransport } from "./transport.ts"

/** A transport that answers one canned response and records the request. */
class CannedTransport implements EngineTransport {
    readonly requests: EngineRequest[] = []
    readonly #response: EngineResponse

    constructor(status: number, body: string, contentType = "application/json", truncated = false) {
        this.#response = { status, contentType, body: new TextEncoder().encode(body), truncated }
    }

    send(request: EngineRequest): Promise<EngineResponse> {
        this.requests.push(request)
        return Promise.resolve(this.#response)
    }

    stream(request: EngineRequest, onChunk: (chunk: Uint8Array) => void): Promise<EngineStreamResponse> {
        this.requests.push(request)
        if (this.#response.status === 200) onChunk(this.#response.body)
        return Promise.resolve({ ...this.#response, ended: Promise.resolve() })
    }
}

describe("status mapping", () => {
    it("maps each documented status to its code", () => {
        assert.equal(codeOfStatus(404, "service-inspect", "no such service"), SWARM_ERROR_CODES.NotFound)
        assert.equal(codeOfStatus(409, "service-create", "name conflicts"), SWARM_ERROR_CODES.Conflict)
        assert.equal(codeOfStatus(409, "service-update", ""), SWARM_ERROR_CODES.VersionConflict)
        assert.equal(codeOfStatus(500, "service-update", "rpc error: code = Unknown desc = update out of sequence"), SWARM_ERROR_CODES.VersionConflict)
        assert.equal(codeOfStatus(403, "service-create", "network is not eligible for services"), SWARM_ERROR_CODES.Forbidden)
        assert.equal(codeOfStatus(503, "task-list", "node is not part of a swarm"), SWARM_ERROR_CODES.NotManager)
        assert.equal(codeOfStatus(400, "secret-remove", "secret 'x' is in use by the following service: y"), SWARM_ERROR_CODES.Conflict)
        assert.equal(codeOfStatus(400, "secret-remove", "bad"), SWARM_ERROR_CODES.Rejected)
        assert.equal(codeOfStatus(400, "service-create", "invalid mount"), SWARM_ERROR_CODES.Rejected)
        assert.equal(codeOfStatus(500, "service-create", "boom"), SWARM_ERROR_CODES.Unknown)
    })
})

describe("EngineClient", () => {
    it("prefixes every path with the API version and puts the status and message in the error context", async () => {
        const transport = new CannedTransport(404, JSON.stringify({ message: "service x not found" }))
        const error = await new EngineClient(transport, "1.44").inspectService("x").catch((caught: unknown) => caught)
        assert.equal(transport.requests[0]?.path, "/v1.44/services/x")
        assert.ok(isSwarmError(error, SWARM_ERROR_CODES.NotFound))
        assert.deepEqual(error.context, { operation: "service-inspect", status: 404, message: "service x not found" })
    })

    it("keeps a non-JSON error text, cut short", async () => {
        const error = await new EngineClient(new CannedTransport(502, "x".repeat(1000), "text/plain"), "1.44").listTasks({}).catch((caught: unknown) => caught)
        assert.ok(isSwarmError(error, SWARM_ERROR_CODES.Unknown))
        assert.equal(String(error.context.message).length, 300)
        const empty = await new EngineClient(new CannedTransport(500, "{}"), "1.44").listTasks({}).catch((caught: unknown) => caught)
        assert.ok(isSwarmError(empty) && empty.context.message === "")
    })

    it("answers ENGINE_ERROR for a body that is not JSON or was cut", async () => {
        await assert.rejects(new EngineClient(new CannedTransport(200, "not json"), "1.44").listServices({}), { code: SWARM_ERROR_CODES.Unknown })
        await assert.rejects(new EngineClient(new CannedTransport(200, "[]", "application/json", true), "1.44").listServices({}), { code: SWARM_ERROR_CODES.Unknown })
    })

    it("reads a secret id under ID or Id and refuses an answer without one", async () => {
        assert.equal(await new EngineClient(new CannedTransport(201, "{\"Id\":\"s1\"}"), "1.44").createSecret({ Name: "n", Labels: {}, Data: "" }), "s1")
        assert.equal(await new EngineClient(new CannedTransport(201, "{\"ID\":\"s2\"}"), "1.44").createSecret({ Name: "n", Labels: {}, Data: "" }), "s2")
        await assert.rejects(new EngineClient(new CannedTransport(201, "{}"), "1.44").createSecret({ Name: "n", Labels: {}, Data: "" }), { code: SWARM_ERROR_CODES.Unknown })
    })

    it("reads a raw log stream as it is and a multiplexed one frame by frame", async () => {
        const raw = await new EngineClient(new CannedTransport(200, "plain\n", "application/vnd.docker.raw-stream"), "1.44").serviceLogs("j", { tail: 5, maxBytes: 100 })
        assert.equal(new TextDecoder().decode(raw.bytes), "plain\n")
        const framed = multiplexed([{ stream: "stdout", text: "a" }, { stream: "stderr", text: "bc" }])
        assert.equal(new TextDecoder().decode(demultiplex(framed)), "a\nbc\n")
        assert.equal(new TextDecoder().decode(demultiplex(framed.subarray(0, 8 + 1))), "a")
        assert.equal(demultiplex(framed.subarray(0, 5)).byteLength, 0)
    })

    it("removes a secret by id with DELETE", async () => {
        const transport = new CannedTransport(204, "")
        await new EngineClient(transport, "1.45").removeSecret("s1")
        assert.deepEqual([transport.requests[0]?.method, transport.requests[0]?.path], ["DELETE", "/v1.45/secrets/s1"])
    })
})

/** A transport whose event stream a spec drives: it hands over chunks and ends or breaks the stream by hand. */
class StreamTransport implements EngineTransport {
    readonly requests: EngineRequest[] = []
    push: (chunk: Uint8Array) => void = () => undefined
    end: (error?: Error) => void = () => undefined
    signal: AbortSignal | undefined
    readonly #status: number
    readonly #body: string
    readonly #refuse: Error | undefined

    constructor(status = 200, body = "", refuse?: Error) {
        this.#status = status
        this.#body = body
        this.#refuse = refuse
    }

    send(): Promise<EngineResponse> {
        return Promise.reject(new Error("not used"))
    }

    stream(request: EngineRequest, onChunk: (chunk: Uint8Array) => void, signal: AbortSignal): Promise<EngineStreamResponse> {
        this.requests.push(request)
        this.signal = signal
        if (this.#refuse !== undefined) return Promise.reject(this.#refuse)
        this.push = onChunk
        const ended = new Promise<void>((resolve, reject) => {
            this.end = (error) => {
                if (error === undefined) resolve()
                else reject(error)
            }
            signal.addEventListener("abort", () => {
                resolve()
            })
        })
        return Promise.resolve({ status: this.#status, contentType: "application/json", body: new TextEncoder().encode(this.#body), truncated: false, ended })
    }
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const event = (id: string, action = "update"): string => JSON.stringify({ Type: "service", Action: action, Actor: { ID: id, Attributes: { name: `n-${id}` } }, scope: "swarm", time: 1767225600, timeNano: 1767225600000000000 })

describe("EventFramer", () => {
    it("finds each object whatever the chunks and the whitespace between them", () => {
        const framer = new EventFramer()
        const text = `${event("a")}\n${event("b")}  ${event("c")}\n`
        const found: unknown[] = []
        for (let at = 0; at < text.length; at += 7) found.push(...framer.push(bytes(text.slice(at, at + 7))))
        assert.deepEqual(found.map((value) => eventOf(value)?.Actor.ID), ["a", "b", "c"])
    })

    it("keeps braces and escaped quotes inside strings, and a character split across chunks", () => {
        const framer = new EventFramer()
        const tricky = JSON.stringify({ Type: "service", Action: "update", Actor: { ID: "x", Attributes: { name: "a}b{\"c\\", note: "Tấn" } } })
        const encoded = bytes(tricky)
        const cut = encoded.indexOf(0xe1) + 1
        assert.deepEqual(framer.push(encoded.subarray(0, cut)), [])
        const [value] = framer.push(encoded.subarray(cut))
        assert.equal(eventOf(value)?.Actor.Attributes?.name, "a}b{\"c\\")
        assert.equal(eventOf(value)?.Actor.Attributes?.note, "Tấn")
    })

    it("refuses an object that is not JSON or longer than the limit", () => {
        assert.throws(() => new EventFramer().push(bytes("{nope}")), { code: SWARM_ERROR_CODES.Unknown })
        assert.throws(() => new EventFramer().push(bytes(`{"a":"${"x".repeat(MAX_EVENT_BYTES)}`)), { code: SWARM_ERROR_CODES.Unknown })
        const framer = new EventFramer()
        assert.deepEqual(framer.push(bytes(`${event("a")}{"Type":`)).length, 1)
        assert.deepEqual(framer.push(bytes(`"service"}`)), [{ Type: "service" }])
    })

    it("reads only events with the fields the package uses", () => {
        assert.equal(eventOf({ Type: "service", Action: "update" }), null)
        assert.equal(eventOf({ Type: "service", Action: "update", Actor: { ID: 3 } }), null)
        assert.equal(eventOf("x"), null)
        assert.equal(eventOf(JSON.parse(event("z")) as unknown)?.Action, "update")
    })
})

describe("EngineClient.events", () => {
    it("asks GET /events with since and the JSON filters under the version, and hands over each event", async () => {
        const transport = new StreamTransport()
        const seen: EngineEvent[] = []
        const outer = new AbortController()
        const stream = await new EngineClient(transport, "1.44").events({ since: "1767225595", filters: { type: ["service"] } }, (got) => seen.push(got), outer.signal)
        assert.deepEqual([transport.requests[0]?.method, decodeURIComponent(transport.requests[0]?.path ?? "")], ["GET", '/v1.44/events?since=1767225595&filters={"type":["service"]}'])
        transport.push(bytes(`${event("a")}\n{"Type":"daemon"}\n${event("b", "remove")}\n`))
        assert.deepEqual(seen.map((got) => `${got.Action}:${got.Actor.ID}`), ["update:a", "remove:b"])
        outer.abort()
        await stream.ended
        assert.equal(transport.signal?.aborted, true)
    })

    it("maps a refused stream like any call, and passes a transport failure on", async () => {
        const refused = new StreamTransport(403, JSON.stringify({ message: "endpoint not allowed" }))
        const error = await new EngineClient(refused, "1.44").events({ since: "0", filters: {} }, () => undefined, new AbortController().signal).catch((caught: unknown) => caught)
        assert.ok(isSwarmError(error, SWARM_ERROR_CODES.Forbidden))
        assert.deepEqual(error.context, { operation: "events", status: 403, message: "endpoint not allowed" })
        const failing = new StreamTransport(200, "", new Error("refused"))
        await assert.rejects(new EngineClient(failing, "1.44").events({ since: "0", filters: {} }, () => undefined, new AbortController().signal), /refused/u)
    })

    it("ends the stream with UNKNOWN when it carries something that is not JSON, and with the transport's error when it breaks", async () => {
        const transport = new StreamTransport()
        const seen: string[] = []
        const stream = await new EngineClient(transport, "1.44").events({ since: "0", filters: {} }, (got) => seen.push(got.Actor.ID), new AbortController().signal)
        transport.push(bytes("{bad}"))
        transport.push(bytes(event("late")))
        await assert.rejects(stream.ended, { code: SWARM_ERROR_CODES.Unknown, context: { operation: "events", reason: "event is not JSON" } })
        assert.deepEqual(seen, [])
        const breaking = new StreamTransport()
        const other = await new EngineClient(breaking, "1.44").events({ since: "0", filters: {} }, () => undefined, new AbortController().signal)
        breaking.end(new Error("reset"))
        await assert.rejects(other.ended, /reset/u)
    })

    it("wraps a consumer that throws as UNKNOWN and ends the stream", async () => {
        const transport = new StreamTransport()
        const stream = await new EngineClient(transport, "1.44").events({ since: "0", filters: {} }, () => {
            throw new TypeError("consumer bug")
        }, new AbortController().signal)
        transport.push(bytes(event("a")))
        await assert.rejects(stream.ended, { code: SWARM_ERROR_CODES.Unknown, context: { operation: "events" } })
    })
})
