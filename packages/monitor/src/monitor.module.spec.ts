import "reflect-metadata"
import { Controller, Get, HttpException, Module, Param, Post } from "@nestjs/common"
import type { INestApplication } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { after, before, describe, it } from "node:test"
import { counter, gauge, MonitorModule, MONITOR, traceFields } from "./index.ts"
import type { Monitor } from "./index.ts"
import { JOBS_METRICS } from "./jobs.ts"
import type { JobsMetrics } from "./jobs.ts"
import { MonitorCore } from "./monitor.core.ts"

const ORDERS = counter({ name: "shop_orders_total", help: "Orders.", labels: { outcome: ["ok", "failed"] } })
const STRAY = counter({ name: "shop_strays_total", help: "Not registered." })
const DAYS = gauge({ name: "shop_license_days", help: "Days left." })

class OrdersController {
    one(id: string): { id: string } {
        if (id === "broken") throw new Error("the shelf fell down")
        if (id === "refused") throw new HttpException("no", 409)
        return { id }
    }

    place(): string { return "placed" }
}
Controller("orders")(OrdersController)
const method = (name: "one" | "place", decorate: MethodDecorator): void => {
    const descriptor = Object.getOwnPropertyDescriptor(OrdersController.prototype, name)
    if (descriptor !== undefined) decorate(OrdersController.prototype, name, descriptor)
}
method("one", Get(":id"))
method("place", Post())
Param("id")(OrdersController.prototype, "one", 0)

const portOf = (server: { address(): string | AddressInfo | null }): number => {
    const address = server.address()
    return typeof address === "object" && address !== null ? address.port : 0
}

const freePort = async (): Promise<number> => {
    const server = createServer()
    await new Promise<void>((resolve) => { server.listen(0, () => { resolve() }) })
    const port = portOf(server)
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    return port
}

const lines: string[] = []
const warned: { readonly event: string; readonly code?: unknown; readonly error?: unknown }[] = []

const startApp = async (port: number): Promise<{ app: INestApplication; url: string }> => {
    const LOGGER = Symbol("logger")
    class LoggingModule { readonly kind = "logging" }
    Module({ providers: [{ provide: LOGGER, useValue: { info: (event: string) => { lines.push(event) }, warn: (event: string, fields: Readonly<Record<string, unknown>> = {}) => { lines.push(event); warned.push({ event, ...fields }) } } }], exports: [LOGGER] })(LoggingModule)
    const logging = { module: LoggingModule, global: true }
    class AppModule { readonly kind = "app" }
    Module({
        imports: [logging, MonitorModule.register({ isGlobal: true, app: "shop", env: "test", version: "1.2.3", commit: "abc1234", serve: { port }, metrics: [ORDERS, DAYS], logger: LOGGER, vitals: { web: ["/"] } })],
        controllers: [OrdersController],
    })(AppModule)
    const app = await NestFactory.create(AppModule, { logger: false })
    await app.listen(0)
    return { app, url: `http://127.0.0.1:${String(portOf(app.getHttpServer() as { address(): AddressInfo }))}` }
}

describe("an app with the module", () => {
    let app: INestApplication
    let url = ""
    let metrics = ""

    const scrape = async (): Promise<string> => (await fetch(metrics)).text()

    before(async () => {
        const port = await freePort()
        metrics = `http://127.0.0.1:${String(port)}/metrics`
        ;({ app, url } = await startApp(port))
    })
    after(() => app.close())

    it("measures each request by the template of its route", async () => {
        await fetch(`${url}/orders/17`)
        await fetch(`${url}/orders/18`)
        await fetch(`${url}/orders`, { method: "POST" })
        await fetch(`${url}/orders/refused`)
        await fetch(`${url}/orders/broken`)
        await fetch(`${url}/wp-login.php?user=someone`)
        const text = await scrape()
        assert.match(text, /http_server_request_duration_seconds_count\{method="GET",route="\/orders\/:id",status_code="200"\} 2/u)
        assert.match(text, /http_server_request_duration_seconds_count\{method="POST",route="\/orders",status_code="201"\} 1/u)
        assert.match(text, /route="\/orders\/:id",status_code="409"\} 1/u)
        assert.match(text, /route="\/orders\/:id",status_code="500"\} 1/u)
        assert.match(text, /route="unmatched",status_code="404"\} 1/u)
        assert.match(text, /http_server_active_requests\{method="GET"\} 0/u)
        assert.match(text, /starci_app_build_info\{app="shop",env="test",version="1.2.3",commit="abc1234"\} 1/u)
        assert.match(text, /nodejs_eventloop_lag_p99_seconds/u)
        assert.doesNotMatch(text, /wp-login|someone/u)
    })

    it("counts the fault and not the refusal", async () => {
        assert.match(await scrape(), /starci_errors_total\{source="request"\} 1/u)
    })

    it("measures the calls the app makes", async () => {
        const text = await scrape()
        assert.match(text, /starci_http_client_duration_seconds_count\{peer="other",operation="get",outcome="refused"\} 2/u)
    })

    it("records what the app declares and names once what it does not", async () => {
        const monitor = app.get<Monitor>(MONITOR)
        monitor.count(ORDERS, { outcome: "ok" })
        monitor.count(STRAY)
        monitor.count(STRAY)
        monitor.read(DAYS, () => [{ labels: {}, value: 30 }])
        const { registry } = app.get(MonitorCore)
        const text = await registry.text()
        assert.match(text, /shop_orders_total\{outcome="ok"\} 1/u)
        assert.equal(lines.filter((line) => line === "monitor.metric-unknown:shop_strays_total").length, 1)
    })

    it("reports a caught fault once, and one that is a refusal too", async () => {
        const monitor = app.get<Monitor>(MONITOR)
        const cause = new Error("the receipt was not sent")
        monitor.report(cause, { event: "orders.receipt-failed" })
        monitor.report(cause, { event: "orders.receipt-failed" })
        monitor.report(new HttpException("no", 400), { event: "orders.asked-twice" })
        assert.match(await scrape(), /starci_errors_total\{source="reported"\} 2/u)
    })

    it("names a call to somebody else, and passes its answer and its failure on", async () => {
        const monitor = app.get<Monitor>(MONITOR)
        assert.equal(await monitor.outbound("payments", "create-checkout", async () => (await fetch(`${url}/orders/1`)).status), 200)
        const refused = async (): Promise<never> => {
            await fetch(`${url}/orders/refused`)
            throw new Error("they said no")
        }
        await assert.rejects(monitor.outbound("payments", "create-checkout", refused), /they said no/u)
        await assert.rejects(monitor.outbound("payments", "create-checkout", () => Promise.reject(new Error("gone"))), /gone/u)
        const text = await scrape()
        for (const outcome of ["ok", "refused", "failed"]) assert.match(text, new RegExp(`duration_seconds_count\\{peer="payments",operation="create-checkout",outcome="${outcome}"\\} 1`, "u"))
    })

    it("offers the port of the jobs", async () => {
        const jobs = app.get<JobsMetrics>(JOBS_METRICS)
        jobs.settled({ queue: "mail", job: "receipt", outcome: "parked", seconds: 2, failureClass: "code", cause: new Error("no template") })
        assert.equal(await jobs.running({ queue: "mail", job: "receipt", correlationId: "abc" }, () => Promise.resolve(7)), 7)
        const text = await scrape()
        assert.match(text, /starci_jobs_duration_seconds_count\{queue="mail",job_type="receipt",outcome="parked"\} 1/u)
        assert.match(text, /starci_errors_total\{source="job"\} 1/u)
    })

    it("answers the metrics on their own port and nowhere else", async () => {
        assert.equal((await fetch(`${url}/metrics`)).status, 404)
        assert.equal((await fetch(metrics.replace("/metrics", "/"))).status, 404)
        assert.equal((await fetch(metrics, { method: "POST" })).status, 404)
    })

    it("answers 204 at the door of the vitals whatever comes", async () => {
        const answers = await Promise.all([
            fetch(`${url}/monitor/vitals`, { method: "POST", body: "nonsense" }),
            fetch(`${url}/monitor/vitals`, { method: "POST", body: "x".repeat(5000) }),
            fetch(`${url}/monitor/vitals`),
        ])
        assert.deepEqual(answers.map(({ status }) => status), [204, 204, 204])
        assert.match(await scrape(), /starci_monitor_events_total\{part="vitals",outcome="dropped"\} 2/u)
    })

    it("has no ids of a trace while none is open", () => { assert.deepEqual(traceFields(), {}) })
})

describe("a port that is taken", () => {
    it("is a line in the log, and the app runs", async () => {
        const holder = createServer()
        await new Promise<void>((resolve) => { holder.listen(0, () => { resolve() }) })
        const { app, url } = await startApp(portOf(holder))
        assert.equal((await fetch(`${url}/orders/1`)).status, 200)
        const line = warned.find(({ event }) => event === "monitor.server-failed")
        assert.equal(line?.code, "EADDRINUSE")
        assert.match(String(line.error), /EADDRINUSE/u)
        await app.close()
        await new Promise<void>((resolve) => { holder.close(() => { resolve() }) })
    })
})
