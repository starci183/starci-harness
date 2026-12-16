import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES, isSwarmError } from "../errors.ts"
import { multiplexed } from "../testing/index.ts"
import { EngineClient, codeOfStatus, demultiplex } from "./client.ts"
import type { EngineRequest, EngineResponse, EngineTransport } from "./transport.ts"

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
