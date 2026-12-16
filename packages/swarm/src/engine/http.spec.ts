import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import http from "node:http"
import type { IncomingMessage, ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"
import { after, before, describe, it } from "node:test"
import { SWARM_ERROR_CODES } from "../errors.ts"
import { HttpEngineTransport, defaultSocketPath } from "./http.ts"

/** A socket path private to this run: a named pipe on Windows, a unix socket in the temp folder elsewhere. Nothing goes over a network. */
const socketPath = (): string =>
    process.platform === "win32" ? `\\\\.\\pipe\\starci-swarm-spec-${randomBytes(6).toString("hex")}` : path.join(os.tmpdir(), `starci-swarm-spec-${randomBytes(6).toString("hex")}.sock`)

/** What the local server saw of one request. */
interface Seen {
    readonly method: string
    readonly url: string
    readonly contentType: string
    readonly body: string
}

describe("HttpEngineTransport over a local socket", () => {
    const where = socketPath()
    const seen: Seen[] = []
    const server = http.createServer((request: IncomingMessage, response: ServerResponse) => {
        const chunks: Buffer[] = []
        request.on("data", (chunk: Buffer) => chunks.push(chunk))
        request.on("end", () => {
            seen.push({ method: request.method ?? "", url: request.url ?? "", contentType: request.headers["content-type"] ?? "", body: Buffer.concat(chunks).toString("utf8") })
            if (request.url === "/v1.44/hang") return
            if (request.url === "/v1.44/big") {
                response.writeHead(200, { "Content-Type": "application/vnd.docker.raw-stream" })
                response.write("a".repeat(64))
                response.end("b".repeat(64))
                return
            }
            response.writeHead(201, { "Content-Type": "application/json" })
            response.end(JSON.stringify({ ID: "svc1" }))
        })
    })

    before(async () => {
        await new Promise<void>((resolve) => server.listen(where, resolve))
    })

    after(async () => {
        server.closeAllConnections()
        await new Promise<void>((resolve) => server.close(() => {
            resolve()
        }))
    })

    it("sends the method, the versioned path and the JSON body, and reads status, content type and body", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.send({ method: "POST", path: "/v1.44/services/create", body: "{\"Name\":\"x\"}", maxBytes: 1024 })
        assert.deepEqual([response.status, response.contentType, new TextDecoder().decode(response.body), response.truncated], [201, "application/json", "{\"ID\":\"svc1\"}", false])
        assert.deepEqual(seen.at(-1), { method: "POST", url: "/v1.44/services/create", contentType: "application/json", body: "{\"Name\":\"x\"}" })
        const get = await transport.send({ method: "GET", path: "/v1.44/services/x", maxBytes: 1024 })
        assert.equal(get.status, 201)
        assert.deepEqual([seen.at(-1)?.method, seen.at(-1)?.contentType, seen.at(-1)?.body], ["GET", "", ""])
    })

    it("cuts a body longer than maxBytes and marks it truncated", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.send({ method: "GET", path: "/v1.44/big", maxBytes: 10 })
        assert.deepEqual([response.body.byteLength, response.truncated, response.contentType], [10, true, "application/vnd.docker.raw-stream"])
    })

    it("rejects with TIMEOUT when the Engine does not answer in time", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 50)
        await assert.rejects(transport.send({ method: "GET", path: "/v1.44/hang", maxBytes: 10 }), { code: SWARM_ERROR_CODES.Timeout })
    })

    it("rejects with UNREACHABLE when nothing listens on the socket", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: socketPath() }, 2000)
        await assert.rejects(transport.send({ method: "GET", path: "/v1.44/services", maxBytes: 10 }), { code: SWARM_ERROR_CODES.Unavailable, kind: "unavailable" })
    })
})

describe("the default socket", () => {
    it("is the named pipe on Windows and the unix socket elsewhere", () => {
        assert.equal(defaultSocketPath("win32"), "//./pipe/docker_engine")
        assert.equal(defaultSocketPath("linux"), "/var/run/docker.sock")
        assert.equal(typeof defaultSocketPath(), "string")
    })

    it("builds a TLS transport from the certificates without opening anything", () => {
        const transport = HttpEngineTransport.overTls({ kind: "tcp", host: "manager.internal", port: 2376, tls: { ca: "ca", cert: "cert", key: { reveal: () => "key" }, servername: "manager" } }, 1000)
        assert.ok(transport instanceof HttpEngineTransport)
        assert.ok(HttpEngineTransport.overTls({ kind: "tcp", host: "manager.internal", port: 2376, tls: { ca: "ca", cert: "cert", key: "key" } }, 1000) instanceof HttpEngineTransport)
    })
})
