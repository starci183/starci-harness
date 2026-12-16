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

describe("HttpEngineTransport streams over a local socket", () => {
    const where = socketPath()
    const server = http.createServer((request: IncomingMessage, response: ServerResponse) => {
        if (request.url === "/v1.44/hang") return
        if (request.url === "/v1.44/refused") {
            response.writeHead(403, { "Content-Type": "application/json" })
            response.end(JSON.stringify({ message: "endpoint not allowed" }))
            return
        }
        response.writeHead(200, { "Content-Type": "application/json" })
        response.write("{\"Type\":\"service\"}\n")
        if (request.url === "/v1.44/end") response.end("{\"Type\":\"node\"}\n")
        if (request.url === "/v1.44/cut") setTimeout(() => response.socket?.destroy(), 20)
    })
    const text = (chunks: readonly Uint8Array[]): string => Buffer.concat(chunks).toString("utf8")

    before(async () => {
        await new Promise<void>((resolve) => server.listen(where, resolve))
    })

    after(async () => {
        server.closeAllConnections()
        await new Promise<void>((resolve) => server.close(() => {
            resolve()
        }))
    })

    it("hands over each chunk once the headers arrived and resolves ended when the Engine ends the stream", async () => {
        const chunks: Uint8Array[] = []
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.stream({ method: "GET", path: "/v1.44/end", maxBytes: 1024 }, (chunk) => chunks.push(chunk), new AbortController().signal)
        assert.deepEqual([response.status, response.contentType, response.body.byteLength], [200, "application/json", 0])
        await response.ended
        assert.equal(text(chunks), "{\"Type\":\"service\"}\n{\"Type\":\"node\"}\n")
    })

    it("closes the stream on abort and resolves ended", async () => {
        const chunks: Uint8Array[] = []
        const controller = new AbortController()
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.stream({ method: "GET", path: "/v1.44/open", maxBytes: 1024 }, (chunk) => chunks.push(chunk), controller.signal)
        await new Promise((resolve) => setTimeout(resolve, 20))
        controller.abort()
        await response.ended
        assert.equal(text(chunks), "{\"Type\":\"service\"}\n")
    })

    it("rejects ended with UNAVAILABLE when the connection drops mid-stream", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.stream({ method: "GET", path: "/v1.44/cut", maxBytes: 1024 }, () => undefined, new AbortController().signal)
        await assert.rejects(response.ended, { code: SWARM_ERROR_CODES.Unavailable, context: { stage: "stream", method: "GET" } })
    })

    it("reads the body of a refusal and resolves ended at once", async () => {
        const transport = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000)
        const response = await transport.stream({ method: "GET", path: "/v1.44/refused", maxBytes: 1024 }, () => undefined, new AbortController().signal)
        assert.deepEqual([response.status, new TextDecoder().decode(response.body)], [403, "{\"message\":\"endpoint not allowed\"}"])
        await response.ended
    })

    it("rejects with TIMEOUT when no headers come in time, UNAVAILABLE when nothing listens, and refuses a signal already aborted", async () => {
        await assert.rejects(HttpEngineTransport.overSocket({ kind: "socket", path: where }, 50).stream({ method: "GET", path: "/v1.44/hang", maxBytes: 10 }, () => undefined, new AbortController().signal), { code: SWARM_ERROR_CODES.Timeout })
        await assert.rejects(HttpEngineTransport.overSocket({ kind: "socket", path: socketPath() }, 2000).stream({ method: "GET", path: "/v1.44/x", maxBytes: 10 }, () => undefined, new AbortController().signal), { code: SWARM_ERROR_CODES.Unavailable, context: { stage: "connect", method: "GET" } })
        const aborted = new AbortController()
        aborted.abort()
        await assert.rejects(HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000).stream({ method: "GET", path: "/v1.44/x", maxBytes: 10 }, () => undefined, aborted.signal), { code: SWARM_ERROR_CODES.Unavailable, context: { stage: "aborted", method: "GET" } })
        const late = new AbortController()
        const pending = HttpEngineTransport.overSocket({ kind: "socket", path: where }, 2000).stream({ method: "GET", path: "/v1.44/hang", maxBytes: 10 }, () => undefined, late.signal)
        late.abort()
        await assert.rejects(pending, { code: SWARM_ERROR_CODES.Unavailable, context: { stage: "aborted", method: "GET" } })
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
