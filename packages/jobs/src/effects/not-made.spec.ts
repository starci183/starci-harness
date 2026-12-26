import assert from "node:assert/strict"
import { createServer, request, type RequestListener } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import { beforeActing, isNotMade, notMade, outsideCall, outsideWork } from "./not-made.ts"

const failure = (fields: object, cause?: unknown): Error => Object.assign(new Error("failed", { cause }), fields)
/** Whether a request that fails so is one that was not made. */
const isUnmade = async (cause: unknown): Promise<boolean> => outsideCall(() => Promise.reject(cause as Error)).then(() => false, isNotMade)

const PROVEN = [
    { code: "ECONNREFUSED" }, { code: "ENOTFOUND" }, { code: "UND_ERR_CONNECT_TIMEOUT" }, { code: "ETIMEDOUT", syscall: "connect" }, { code: "EDNS", syscall: "getaddrinfo" },
    { status: 400 }, { statusCode: 429 }, { response: { status: 403 } }, { responseCode: 550 },
]

test("what an error shows by itself is no word on the act, for it does not say whose error it is", () => {
    for (const fields of PROVEN) {
        assert.equal(isNotMade(failure(fields)), false, JSON.stringify(fields))
        assert.equal(isNotMade(failure({}, failure(fields))), false)
    }
    for (const cause of [undefined, null, "refused", failure({ notMade: "yes" })]) assert.equal(isNotMade(cause), false)
})

test("of the request itself, a connection that was never opened and an answer that refuses say that it was not made", async () => {
    for (const fields of PROVEN) assert.equal(await isUnmade(failure(fields)), true, JSON.stringify(fields))
    assert.equal(await isUnmade(failure({}, failure({ code: "ECONNREFUSED" }))), true, "as fetch wraps it")
    const attempts = (...codes: readonly string[]): Error => Object.assign(new AggregateError(codes.map((code) => failure({ code }))), { code: codes[0] })
    assert.equal(await isUnmade(attempts("ECONNREFUSED", "ENOTFOUND")), true, "no address of the name was reached")
    assert.equal(await isUnmade(attempts("ECONNREFUSED", "ECONNRESET")), false)
    assert.equal(await isUnmade(attempts()), false)
    assert.equal((await outsideCall(() => Promise.resolve(7))).value, 7)
})

test("nothing else says it: the request may have been taken", async () => {
    for (const fields of [{}, { code: "ECONNRESET" }, { code: "ETIMEDOUT" }, { status: 500 }, { status: 503 }, { responseCode: 550, accepted: ["a@example.com"] }, { status: 408 }, { statusCode: 409 }, { response: { status: 409 } }, { response: { status: 408 } }, { notMade: "yes" }])
        assert.equal(await isUnmade(failure(fields)), false, JSON.stringify(fields))
    for (const cause of [undefined, null, "refused", new DOMException("late", "TimeoutError")]) assert.equal(await isUnmade(cause), false)
    const lost = failure({ code: "ECONNRESET" })
    await assert.rejects(outsideCall(() => Promise.reject(lost)), (cause: unknown) => cause === lost && Reflect.get(lost, "notMade") === false)
})

test("of an operation with layers of its own only a word counts: the refused connection may be that of the app", async () => {
    const isUnmadeWork = async (work: () => Promise<unknown>): Promise<boolean> => outsideWork(work).then(() => false, isNotMade)
    for (const fields of PROVEN) {
        const cause = failure({}, failure(fields))
        assert.equal(await isUnmade(cause), true, "the same error of a bare request")
        assert.equal(await isUnmadeWork(() => Promise.reject(failure({}, failure(fields)))), false, JSON.stringify(fields))
    }
    assert.equal(await isUnmadeWork(() => outsideCall(() => Promise.reject(failure({ code: "ECONNREFUSED" })))), true, "the word of the layer that makes the request")
    assert.equal(await isUnmadeWork(() => Promise.reject(notMade(new Error("no address")))), true)
    assert.equal((await outsideWork(() => Promise.resolve(7))).value, 7)
})

test("an answer that does not decide is not covered by the status of the error around it", async () => {
    assert.equal(await isUnmade(failure({ status: 422 }, failure({ response: { status: 409 } }))), false)
    assert.equal(await isUnmade(failure({ status: 422 }, failure({ statusCode: 403 }))), true)
})

test("the outermost word counts, the request keeps one that is there, and a chain of causes has an end", async () => {
    assert.equal(isNotMade(failure({ notMade: false }, failure({ notMade: true }))), false)
    assert.equal(isNotMade(failure({}, failure({ notMade: true }, failure({ notMade: false })))), true)
    assert.equal(await isUnmade(failure({ notMade: false }, failure({ status: 400 }))), false)
    assert.equal(await isUnmade(failure({ notMade: true }, failure({ code: "ECONNRESET" }))), true)
    const round = failure({})
    round.cause = round
    assert.equal(isNotMade(round), false)
})

test("an integration says it with the error it has, and what fails before the act says it by itself", async () => {
    const error = new TypeError("no template")
    assert.equal(notMade(error), error)
    assert.equal(isNotMade(error), true)
    assert.equal(await beforeActing(() => Promise.resolve(7)), 7)
    const late = failure({ code: "ECONNRESET" })
    await assert.rejects(beforeActing(() => Promise.reject(late)), (cause: unknown) => cause === late && isNotMade(cause))
    const sent = failure({ notMade: false })
    await assert.rejects(beforeActing(() => Promise.reject(sent)), (cause: unknown) => cause === sent && !isNotMade(cause))
    // a library may throw what is no error
    const foreign = (): Promise<void> => Promise.resolve().then(() => { AbortSignal.abort("gone").throwIfAborted() })
    await assert.rejects(beforeActing(foreign), (cause: unknown) => cause instanceof Error && isNotMade(cause))
})

/** A server of this computer that is closed at the end of the case. */
const serve = async (closing: { after: (work: () => void) => void }, listener: RequestListener): Promise<number> => {
    const server = createServer(listener)
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    closing.after(() => { server.close() })
    return (server.address() as AddressInfo).port
}

/** A port nobody listens on. */
const closedPort = async (): Promise<number> => {
    const server = createServer()
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    const { port } = server.address() as AddressInfo
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    return port
}

test("a name whose addresses all refuse was never reached, as Node itself says it: the error round the tries has no syscall", async () => {
    const port = await closedPort()
    const addresses = [{ address: "127.0.0.1", family: 4 }, { address: "127.0.0.2", family: 4 }]
    const refused = await new Promise<Error>((resolve) => {
        request({ host: "two.test", port, method: "POST", lookup: (_host, _options, found) => { found(null, addresses) } }).on("error", resolve).end()
    })
    assert.ok(refused instanceof AggregateError)
    assert.equal(refused.errors.length, 2)
    assert.equal(Reflect.get(refused, "syscall"), undefined)
    assert.equal(await isUnmade(refused), true)
    assert.equal(await isUnmade(failure({}, refused)), true, "as fetch wraps it")
})

test("a request that was taken and answered with a redirect is perhaps made, as long as the client does not follow it", async (t) => {
    const nobody = await closedPort()
    const taken: string[] = []
    const port = await serve(t, (asked, answer) => {
        taken.push(asked.url ?? "")
        answer.writeHead(Number(asked.url?.slice(1)), { location: `http://127.0.0.1:${String(nobody)}/` }).end()
    })
    const post = (status: number, redirect: "error" | "manual" | "follow") => async (): Promise<number> => {
        const answer = await fetch(`http://127.0.0.1:${String(port)}/${String(status)}`, { method: "POST", body: "pay", redirect })
        if (!answer.ok) throw failure({ status: answer.status })
        return answer.status
    }
    for (const status of [301, 302, 303, 307, 308]) {
        for (const redirect of ["error", "manual"] as const) await assert.rejects(outsideCall(post(status, redirect)), { notMade: false }, `${String(status)} ${redirect}`)
        // why it is a rule of the call: the error of a followed redirect is, field by field, that of a side nobody reached
        const followed: unknown = await post(status, "follow")().catch((cause: unknown) => cause)
        const direct: unknown = await fetch(`http://127.0.0.1:${String(nobody)}/`, { method: "POST", body: "pay" }).catch((cause: unknown) => cause)
        assert.ok(followed instanceof Error && direct instanceof Error)
        assert.deepEqual({ ...(followed.cause as object) }, { ...(direct.cause as object) }, String(status))
    }
    assert.equal(taken.length, 15, "the server took every one of them")
})
