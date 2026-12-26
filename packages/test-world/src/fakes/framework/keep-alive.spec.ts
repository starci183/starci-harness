import assert from "node:assert/strict"
import { once } from "node:events"
import { connect, type Socket } from "node:net"
import { test } from "node:test"
import type { FakeClient, FakeStartContext } from "./contracts"
import { FakesHost } from "./host"
import { defineHttpFake } from "./http-fake"

const start: FakeStartContext = { runId: "run", secret: (label) => `secret-${label}`, now: () => new Date() }

// Longer than Node's own idle limit of a server (5s and its 1s of grace).
const IDLE_MS = 7_000

/** One request on a socket that stays open; answers the status line, or "closed" when the server dropped the socket. */
const ask = (socket: Socket, method: string, path: string): Promise<string> =>
    new Promise((resolve) => {
        if (socket.readableEnded || socket.destroyed) return resolve("closed")
        const done = (answer: string): void => {
            socket.removeAllListeners("data").removeAllListeners("end").removeAllListeners("error")
            resolve(answer)
        }
        socket.on("data", (chunk) => done(chunk.toString("latin1").split("\r\n")[0] ?? ""))
        socket.on("end", () => done("closed"))
        socket.on("error", () => done("closed"))
        socket.write(`${method} ${path} HTTP/1.1\r\nhost: 127.0.0.1\r\ncontent-length: 0\r\n\r\n`)
    })

const twiceWithAPause = async (port: number, method: string, path: string): Promise<string[]> => {
    const socket = connect(port, "127.0.0.1")
    await once(socket, "connect")
    try {
        const first = await ask(socket, method, path)
        await new Promise((resolve) => setTimeout(resolve, IDLE_MS))
        return [first, await ask(socket, method, path)]
    } finally {
        socket.destroy()
    }
}

// A client whose process was busy reuses the connection it had: a server that closed it meanwhile answers a reset.
test("the control channel keeps an idle connection open", async () => {
    const host = new FakesHost({}, start)
    const { controlUrl } = await host.start()
    try {
        assert.deepEqual(await twiceWithAPause(Number(new URL(controlUrl).port), "POST", "/control/reset"), ["HTTP/1.1 200 OK", "HTTP/1.1 200 OK"])
    } finally {
        await host.close()
    }
})

test("an HTTP fake keeps an idle connection open", async () => {
    const fake = await defineHttpFake<FakeClient, undefined, undefined>({
        routes: [{ method: "GET", path: "/ping", handle: () => ({ status: 200, body: {} }) }],
        client: (_bridge, base) => base,
    })().start(start)
    try {
        assert.deepEqual(await twiceWithAPause(fake.port, "GET", "/ping"), ["HTTP/1.1 200 OK", "HTTP/1.1 200 OK"])
    } finally {
        await fake.close()
    }
})
