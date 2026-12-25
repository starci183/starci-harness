import "reflect-metadata"
import { Controller, Get, Module, Param, Post } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { DomainError } from "@starci/common"
import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { DataSource } from "typeorm"
import { counter, gauge, MONITOR, MonitorModule, parseMonitorConfig, traceFields } from "../src/index.ts"
import type { Monitor } from "../src/index.ts"
import { JOBS_METRICS } from "../src/jobs.ts"
import type { JobsMetrics } from "../src/jobs.ts"

/** The app of the proof: one process with the real module, told what to do by its paths. */

class ShopError extends DomainError<"SHOP_CLOSED"> {}

const PLACED = counter({ name: "shop_orders_placed_total", help: "Orders placed.", labels: { outcome: ["ok", "failed"] } })
const SHELVES = gauge({ name: "shop_shelves_free", help: "Free shelves." })
const { SHOP_OPEN_LABEL: openLabel } = process.env
/** What a hurried change would write: a label whose values are whatever comes. */
const hurried = openLabel === undefined ? [] : [counter({ name: "shop_visits_total", help: "Visits.", labels: { [openLabel]: [] } })]

/** The correlation middleware every app has: it takes the id that came, or the trace's, and answers with it. */
const correlate = (request: IncomingMessage, response: ServerResponse, next: () => void): void => {
    const { "x-request-id": given, traceparent } = request.headers
    const id = typeof given === "string" ? given : typeof traceparent === "string" ? traceparent.split("-")[1] : undefined
    if (id !== undefined) response.setHeader("x-request-id", id)
    next()
}

const { SHOP_DATABASE: databaseUrl, SHOP_VITALS: web } = process.env

const database = databaseUrl === undefined ? undefined : await new DataSource({ type: "postgres", url: databaseUrl }).initialize()

/** A request that reads the database and leaves a job behind, and the line of the log it writes. */
const order = async (id: string): Promise<string> => {
    await database?.query("select count(*) from pg_class")
    process.send?.({ line: { ...traceFields(), correlationId: id } })
    monitor.count(PLACED, { outcome: "ok" })
    return id
}

class ShopController {
    get(what: string): string {
        if (what === "broken") throw new TypeError("no shelf for lan.nguyen@example.com, call 0912 345 678") // the line of the fault
        if (what === "refused") throw new ShopError({ code: "SHOP_CLOSED" })
        if (what === "storm") throw new RangeError("storm")
        return what
    }

    post(): string { throw new Error("the body was not read") }
}
Controller("shop")(ShopController)
const decorate = (name: "get" | "post", decorator: MethodDecorator): void => {
    const descriptor = Object.getOwnPropertyDescriptor(ShopController.prototype, name)
    if (descriptor !== undefined) decorator(ShopController.prototype, name, descriptor)
}
decorate("get", Get(":what"))
decorate("post", Post())
Param("what")(ShopController.prototype, "get", 0)

class OrderController {
    place(id: string): Promise<string> { return order(id) }
}
Controller("order")(OrderController)
const place = Object.getOwnPropertyDescriptor(OrderController.prototype, "place")
if (place !== undefined) Get(":id")(OrderController.prototype, "place", place)
Param("id")(OrderController.prototype, "place", 0)

class ShopModule { readonly kind = "shop" }
Module({
    imports: [MonitorModule.register({
        isGlobal: true,
        ...parseMonitorConfig({ optional: (key) => process.env[key] }, { app: "shop", env: "proof", version: "1.2.3", commit: "abc1234" }),
        metrics: [PLACED, SHELVES, ...hurried],
        vitals: { [web ?? "web"]: ["/", "/orders/[id]"] },
        accountOf: (request) => {
            const account = request.headers["x-proof-account"]
            return typeof account === "string" ? account : undefined
        },
    })],
    controllers: [ShopController, OrderController],
    providers: database === undefined ? [] : [{ provide: DataSource, useValue: database }],
})(ShopModule)

const app = await NestFactory.create(ShopModule, { logger: false })
app.enableShutdownHooks()
app.use(correlate)
await app.listen(0, "127.0.0.1")
const monitor: Monitor = app.get(MONITOR)
monitor.read(SHELVES, () => [{ labels: {}, value: 12 }])
const jobs: JobsMetrics = app.get(JOBS_METRICS)

process.on("message", (message) => {
    if (message === "report") monitor.report(new Error("receipt not sent"), { event: "purchase.receipt-failed" })
    if (message === "job") {
        const cause = new Error("cannot ship")
        jobs.settled({ queue: "orders", job: "ship", outcome: "retried", seconds: 1, failureClass: "transient", cause: new Error("away for a moment"), correlationId: "req-job" })
        jobs.settled({ queue: "orders", job: "ship", outcome: "parked", seconds: 1, failureClass: "code", cause, correlationId: "req-job" })
    }
    if (typeof message === "object" && message !== null && "ship" in message) {
        const correlationId = String(message.ship)
        void jobs.running({ queue: "orders", job: "ship", correlationId }, async () => {
            await database?.query("select 1")
            process.send?.({ line: { ...traceFields(), correlationId } })
        })
    }
    if (message === "die") setImmediate(() => { throw new SyntaxError("the last word") })
    if (message === "reject") void Promise.reject(new EvalError("nobody took it"))
    if (message === "stop") {
        void app.close().then(() => { process.exit(0) })
    }
})
const server = app.getHttpServer() as Server
const { port } = server.address() as AddressInfo
process.send?.({ port })
