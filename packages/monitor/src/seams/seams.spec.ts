import type { CallHandler, ExecutionContext } from "@nestjs/common"
import assert from "node:assert/strict"
import { createServer, get } from "node:http"
import type { IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, describe, it } from "node:test"
import { firstValueFrom, of, throwError } from "rxjs"
import { quietly, QuietLog } from "../host.ts"
import { CATALOG } from "../metrics/catalog.ts"
import { MetricsRegistry } from "../metrics/registry.ts"
import type { OpenSpan, SpanStart, Tracer } from "../ports.ts"
import { runInScope } from "../scope.ts"
import { NO_TRACER } from "../traces/index.ts"
import { connectionOf, operationOf, watchPool } from "./database.ts"
import type { MeteredPool } from "./database.ts"
import { OutboundCalls } from "./http-client.ts"
import { routeOf } from "./http-server.ts"
import type { SeamParts } from "./http-server.ts"
import { MonitorInterceptor, rootFieldOf } from "./interceptor.ts"

const TRACEPARENT = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"

const world = () => {
    const spans: SpanStart[] = []
    const open = (input: SpanStart): OpenSpan => {
        spans.push(input)
        return { rename: () => undefined, set: () => undefined, end: () => undefined, traceparent: TRACEPARENT }
    }
    const tracer: Tracer = { ...NO_TRACER, start: open }
    const registry = new MetricsRegistry({ unknown: () => undefined, readFailed: () => undefined }, () => 0)
    registry.addCatalog(CATALOG)
    const parts: SeamParts = { registry, tracer, log: new QuietLog({ info: () => undefined, warn: () => undefined }, () => 0), elapsed: () => 0 }
    const counts = async (name: string): Promise<readonly string[]> => (await registry.text()).split("\n").filter((line) => line.startsWith(name)).map((line) => line.slice(name.length))
    return { parts, spans, counts }
}

describe("the database", () => {
    const CLIENT_COUNT = "db_client_operation_duration_seconds_count"

    /** A pool that hands out one client, as node-postgres does, by promise or by callback. */
    const poolOf = (query: (...args: unknown[]) => unknown): MeteredPool => {
        const client = { query }
        const connect = (...args: unknown[]): unknown => {
            const [callback] = args
            return typeof callback === "function" ? Reflect.apply(callback, undefined, [undefined, client, () => undefined]) as unknown : Promise.resolve(client)
        }
        return { connect, totalCount: 5, idleCount: 2, waitingCount: 1 }
    }

    it("counts statements by their kind and never keeps their text, by promise, by callback and for a stream", async () => {
        const { parts, spans, counts } = world()
        const pool = poolOf((first, ...rest) => {
            const last = rest.at(-1)
            if (typeof last === "function") return Reflect.apply(last, undefined, [new Error("no")]) as unknown
            if (typeof first !== "string") return { stream: true }
            return first.startsWith("delete") ? Promise.reject(new Error("no")) : Promise.resolve({ rows: [1] })
        })
        watchPool(pool, "main", parts)
        watchPool(pool, "main", parts)
        const client = await pool.connect() as { query(...args: unknown[]): unknown }
        assert.deepEqual(await client.query("select * from people where email = 'a@b.vn'"), { rows: [1] })
        await assert.rejects(client.query("delete from people") as Promise<unknown>, /no/u)
        assert.deepEqual(client.query({ text: "  (SELECT 1)" }), { stream: true })
        const failed = new Promise((resolve) => { pool.connect((_error: unknown, same: typeof client) => { same.query("update people set a = 1", resolve) }) })
        assert.ok(await failed instanceof Error)
        client.query({})
        await runInScope({ tracer: parts.tracer }, () => client.query("select 1"))
        assert.deepEqual(await counts(CLIENT_COUNT), [
            "{db=\"main\",operation=\"select\"} 3",
            "{db=\"main\",operation=\"delete\"} 1",
            "{db=\"main\",operation=\"update\"} 1",
            "{db=\"main\",operation=\"other\"} 1",
        ])
        assert.deepEqual(spans.map(({ name }) => name), ["main select"], "only a statement of a request or job has a span")
        assert.deepEqual(await counts("db_client_connection_count"), ["{db=\"main\",state=\"used\"} 3", "{db=\"main\",state=\"idle\"} 2"])
        assert.deepEqual(await counts("db_client_connection_pending_requests"), ["{db=\"main\"} 1"])
    })

    it("knows a data source by its shape and leaves everything else alone", () => {
        const pool = poolOf(() => undefined)
        const source = (driver: unknown, name = "main"): object => ({ createQueryRunner: () => undefined, driver, options: { name } })
        assert.equal(connectionOf(source({ master: pool }))?.pools.length, 1)
        assert.equal(connectionOf(source({ master: pool, slaves: [pool, "x"] }))?.pools.length, 2)
        for (const value of [undefined, "x", {}, source(undefined), source({ master: {} })]) assert.equal(connectionOf(value), undefined)
        assert.equal(operationOf("-- what\nselect 1"), "")
    })
})

describe("the calls to others", () => {
    const seen: IncomingHttpHeaders[] = []
    const server = createServer((request, response) => {
        seen.push(request.headers)
        response.writeHead(request.url === "/no" ? 503 : 200).end("ok")
    })
    let port = 0
    before(async () => {
        await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", () => { resolve() }) })
        ;({ port } = server.address() as AddressInfo)
    })
    after(() => { server.close() })

    const byHttp = (path: string, to = port): Promise<number> =>
        new Promise((resolve) => {
            get({ host: "127.0.0.1", port: to, path }, (response) => { response.resume().once("end", () => { resolve(response.statusCode ?? 0) }) }).once("error", () => { resolve(-1) })
        })

    it("are measured through node:http and fetch under the names of the app, and the trace goes on inside its own network", async () => {
        const { parts, counts } = world()
        const calls = new OutboundCalls(parts, { shelf: ["127.0.0.1"] }, ["localhost"])
        const stop = calls.watch()
        await byHttp("/")
        await byHttp("/no")
        assert.equal(await byHttp("/", 1), -1)
        await (await fetch(`http://127.0.0.1:${String(port)}/`)).text()
        await quietly(() => byHttp("/"))
        const own = await fetch(`http://localhost:${String(port)}/`).then((answer) => answer.text(), () => "refused")
        assert.ok(own.length > 0)
        stop()
        await byHttp("/")
        assert.deepEqual(await counts("starci_http_client_duration_seconds_count"), ["{peer=\"shelf\",operation=\"get\",outcome=\"ok\"} 2", "{peer=\"shelf\",operation=\"get\",outcome=\"failed\"} 2"])
        assert.deepEqual(seen.slice(0, 3).map(({ traceparent }) => traceparent), [TRACEPARENT, TRACEPARENT, TRACEPARENT])
        assert.equal(seen[3]?.traceparent, undefined, "a sender of the package is not watched")
    })
})

describe("the interceptor", () => {
    const contextOf = (type: string, info?: unknown): ExecutionContext => ({ getType: () => type, getArgByIndex: () => info, switchToHttp: () => ({ getRequest: () => ({ route: { path: "/orders/:id" }, baseUrl: "", url: "/orders/7" }) }) }) as unknown as ExecutionContext
    const handler = (answer: CallHandler["handle"]): CallHandler => ({ handle: answer })
    const field = { fieldName: "orders", parentType: { name: "Query" }, path: { key: "orders", prev: undefined } }

    it("times a field of a query, tells a refusal from a fault, and hands the fault on once", async () => {
        const { parts, counts } = world()
        const captured: unknown[] = []
        const interceptor = new MonitorInterceptor(parts, (cause, context) => { captured.push([cause, context]) }, (cause) => cause instanceof RangeError)
        const fault = new Error("no")
        assert.equal(await firstValueFrom(interceptor.intercept(contextOf("graphql", field), handler(() => of(1)))), 1)
        for (const cause of [fault, new RangeError("refused")]) await assert.rejects(firstValueFrom(interceptor.intercept(contextOf("graphql", field), handler(() => throwError(() => cause)))))
        assert.equal(await firstValueFrom(interceptor.intercept(contextOf("graphql", { ...field, path: { prev: {} } }), handler(() => of(2)))), 2)
        assert.equal(await firstValueFrom(interceptor.intercept(contextOf("rpc"), handler(() => of(3)))), 3)
        await assert.rejects(firstValueFrom(interceptor.intercept(contextOf("http"), handler(() => throwError(() => fault)))))
        assert.deepEqual(await counts("starci_graphql_field_duration_seconds_count"), ["{field=\"Query.orders\",outcome=\"ok\"} 1", "{field=\"Query.orders\",outcome=\"failed\"} 1", "{field=\"Query.orders\",outcome=\"refused\"} 1"])
        assert.deepEqual([captured[0], captured.at(-1)], [[fault, { source: "graphql", name: "Query.orders" }], [fault, { source: "request", name: "/orders/:id" }]])
        assert.equal(rootFieldOf(null), undefined)
        assert.equal(rootFieldOf({}), undefined)
    })

    it("names a route by its template, and a path nobody declared by none", () => {
        const of = (request: object): string => routeOf(request as Parameters<typeof routeOf>[0])
        assert.equal(of({ route: { path: "" }, baseUrl: "" }), "/")
        assert.equal(of({ route: { path: "/:id" }, baseUrl: "/orders" }), "/orders/:id")
        assert.equal(of({ originalUrl: "/graphql?query=x" }), "/graphql")
        assert.equal(of({ url: "/people/a@b.vn" }), "unmatched")
        assert.equal(of({}), "unmatched")
    })
})
