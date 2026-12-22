import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, describe, it } from "node:test"
import { JSDOM } from "jsdom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { canReachSite, readFailureOf, useReadFailure } from "./read-failure.ts"

const graphQL = (...kinds: string[]) => ({ name: "CombinedGraphQLErrors", errors: kinds.map((kind) => ({ message: "x", extensions: { kind } })) })
const SILENT = new TypeError("Failed to fetch")

describe("readFailureOf", () => {
    it("reads the back end's kind, on its own or in GraphQL errors", () => {
        assert.equal(readFailureOf({ kind: "forbidden" }, false), "forbidden")
        assert.equal(readFailureOf({ kind: "not-found" }, false), "missing")
        assert.equal(readFailureOf(graphQL("internal", "forbidden"), false), "forbidden")
        assert.equal(readFailureOf(graphQL("not-found"), false), "missing")
        assert.equal(readFailureOf(graphQL("internal"), false), "failed")
    })
    it("reads an HTTP status, of the failure, its response or its cause", () => {
        assert.equal(readFailureOf({ status: 403 }, false), "forbidden")
        assert.equal(readFailureOf({ response: { status: 404 } }, false), "missing")
        assert.equal(readFailureOf({ status: 410 }, false), "missing")
        assert.equal(readFailureOf(new Error("x", { cause: { statusCode: 503 } }), false), "failed")
    })
    it("calls it offline only with no answer from the API while the browser is offline", () => {
        assert.equal(readFailureOf(SILENT, true), "offline")
        assert.equal(readFailureOf({ kind: "unavailable" }, true), "offline")
        assert.equal(readFailureOf(SILENT, false), "failed")
        assert.equal(readFailureOf({ status: 503 }, true), "failed")
        assert.equal(readFailureOf(graphQL("forbidden"), true), "forbidden")
        assert.equal(readFailureOf("text", false), "failed")
    })
})

describe("canReachSite", () => {
    it("counts any answer of a real server, and no answer as unreachable", async () => {
        const server = createServer((_request, response) => response.writeHead(404).end())
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
        const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/favicon.ico`
        assert.equal(await canReachSite(url), true)
        await new Promise((resolve) => server.close(resolve))
        assert.equal(await canReachSite(url), false)
    })
    it("gives up on a site that never answers", async () => {
        const never = (_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => { reject(new Error("timeout")); }))
        const alive = setTimeout(() => undefined, 1000)
        assert.equal(await canReachSite("/x", { fetch: never, timeoutMs: 5 }), false)
        clearTimeout(alive)
    })
})

describe("useReadFailure", () => {
    const names = ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"] as const
    const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
    before(() => {
        const { window } = new JSDOM("<div id=root></div>")
        const values = { window, document: window.document, navigator: { onLine: true }, IS_REACT_ACT_ENVIRONMENT: true }
        for (const name of names) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true })
    })
    after(() => {
        for (const [name, descriptor] of saved) {
            if (descriptor === undefined) Reflect.deleteProperty(globalThis, name)
            else Object.defineProperty(globalThis, name, descriptor)
        }
    })
    const seen = async (error: unknown, isReachable: boolean) => {
        const answers: unknown[] = []
        let probes = 0
        const probe = () => {
            probes += 1
            return Promise.resolve(isReachable)
        }
        const Reader = () => {
            answers.push(useReadFailure(error, probe))
            return null
        }
        const host = document.getElementById("root")
        assert.ok(host)
        const root = createRoot(host)
        await act(async () => {
            root.render(createElement(Reader))
            await Promise.resolve()
        })
        act(() => { root.unmount(); })
        return { last: answers.at(-1), first: answers[0], probes }
    }
    it("asks the site once when the API is silent and the browser says online", async () => {
        assert.deepEqual(await seen(SILENT, false), { first: "failed", last: "offline", probes: 1 })
        assert.deepEqual(await seen(SILENT, true), { first: "failed", last: "failed", probes: 1 })
    })
    it("asks nothing when the API answered or nothing failed", async () => {
        assert.deepEqual(await seen({ status: 500 }, false), { first: "failed", last: "failed", probes: 0 })
        assert.deepEqual(await seen(undefined, false), { first: undefined, last: undefined, probes: 0 })
    })
})
