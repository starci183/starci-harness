import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { BadRequestException, HttpException, InternalServerErrorException } from "@nestjs/common"
import { parseEnvelope } from "@sentry/core"
import type { Event } from "@sentry/core"
import { DomainError } from "@starci/common"
import type { ErrorContext } from "../ports.ts"
import { createErrorReporter } from "./reporter.ts"
import type { ProcessErrorReporter } from "./reporter.ts"
import { specSeams } from "../../test/fixtures/seams.ts"
import type { SpecSeams } from "../../test/fixtures/seams.ts"

const DSN = "https://key@errors.example.com/7"
const REQUEST: ErrorContext = { source: "request", name: "/orders/:id" }

class OrdersError extends DomainError<"ORDERS_GONE"> {}

interface Bench {
    readonly reporter: ProcessErrorReporter
    readonly seams: SpecSeams
    readonly bodies: string[]
    readonly events: () => Event[]
}

const eventIn = (body: string): Event => {
    const [, items] = parseEnvelope(body)
    const payload: unknown = items[0][1]
    assert.ok(typeof payload === "object" && payload !== null)
    return payload
}

const bench = (answer: () => Promise<Response> = () => Promise.resolve(new Response("{}", { status: 200 })), dsn: string | null = DSN): Bench => {
    const seams = specSeams()
    const bodies: string[] = []
    const reporter = createErrorReporter({
        app: "shop", release: "shop@1.2.3", env: "test", commit: "abc123", dsn: dsn ?? undefined, root: process.cwd(),
        fetch: (_url, init) => {
            assert.ok(typeof init?.body === "string")
            bodies.push(init.body)
            return answer()
        },
    }, seams)
    return { reporter, seams, bodies, events: () => bodies.map(eventIn) }
}

describe("an error on its way to the tracker", () => {
    it("holds the release, the place, the line and the two ids, and nothing else", async () => {
        const { reporter, seams, events } = bench()
        assert.equal(reporter.capture(new TypeError("cannot ship"), { ...REQUEST, correlationId: "req-1", traceId: "0af7651916cd43dd8448eb211c80319c", accountId: "acc_7" }), "sent")
        await reporter.flush(1000)
        const [event] = events()
        assert.ok(event)
        assert.deepEqual(Object.keys(event).sort(), ["environment", "event_id", "exception", "level", "platform", "release", "sdk", "tags", "timestamp", "transaction", "user"])
        assert.equal(event.release, "shop@1.2.3")
        assert.equal(event.environment, "test")
        assert.deepEqual(event.user, { id: "acc_7" })
        assert.deepEqual(event.tags, { commit: "abc123", source: "request", route: "/orders/:id", correlation_id: "req-1", trace_id: "0af7651916cd43dd8448eb211c80319c" })
        const frame = event.exception?.values?.[0]?.stacktrace?.frames?.at(-1)
        assert.match(frame?.filename ?? "", /^app:\/\/\/.*reporter\.spec\.ts$/u)
        assert.equal(frame?.in_app, true)
        assert.ok((frame.lineno ?? 0) > 0)
        assert.deepEqual(seams.counts, { "errors.sent": 1 })
    })

    it("tells the chain of causes, the first one first, without what the driver hangs on them", async () => {
        const { reporter, bodies, events } = bench()
        const driver = Object.assign(new Error("invalid input syntax for type uuid: \"Nguyen Van A\""), { detail: "Key (email)=(lan@example.com)", query: "select secret_column", parameters: ["0912345678"] })
        reporter.capture(new Error("save failed for lan@example.com", { cause: driver }), REQUEST)
        await reporter.flush(1000)
        assert.deepEqual(events()[0]?.exception?.values?.map(({ value }) => value), ["invalid input syntax for type uuid: \"[value]\"", "save failed for [email]"])
        for (const secret of ["Nguyen", "lan@example.com", "secret_column", "0912345678"]) assert.ok(!bodies[0]?.includes(secret))
    })

    it("drops ids that could be a person's", async () => {
        const { reporter, events } = bench()
        reporter.capture(new Error("x"), { source: "job", name: "Nguyen Van A", queue: "mail", accountId: "lan@example.com", correlationId: "0912345678" })
        await reporter.flush(1000)
        assert.equal(events()[0]?.user, undefined)
        assert.deepEqual(events()[0]?.tags, { commit: "abc123", source: "job", job: "other", queue: "mail" })
    })

    it("takes what is no error", async () => {
        const { reporter, events } = bench()
        reporter.capture("call 0912345678", REQUEST)
        reporter.capture({ email: "lan@example.com" }, REQUEST)
        reporter.capture(undefined, REQUEST)
        await reporter.flush(1000)
        assert.deepEqual(events().map((event) => event.exception?.values?.[0]?.value), ["thrown string: call [number]", "thrown object with the keys email", "thrown undefined: undefined"])
    })
})

describe("what is told", () => {
    it("is no refusal, unless report was given it", () => {
        const { reporter } = bench()
        const refusals = [new OrdersError({ code: "ORDERS_GONE" }), new BadRequestException(), new HttpException("x", 429), Object.assign(new Error("x"), { extensions: { code: "BAD_USER_INPUT" } }), Object.assign(new Error("too large"), { expose: true, statusCode: 413 })]
        for (const refusal of refusals) assert.equal(reporter.capture(refusal, REQUEST), "refusal")
        assert.equal(reporter.capture(new InternalServerErrorException(), REQUEST), "sent")
        assert.equal(reporter.capture(Object.assign(new Error("they said no"), { status: 404 }), REQUEST), "sent")
        assert.equal(reporter.capture(new OrdersError({ code: "ORDERS_GONE" }), { source: "reported", event: "orders.sweep", forced: true }), "sent")
    })

    it("is one failure once, however many layers see it, and again after a minute", () => {
        const { reporter, seams } = bench()
        const cause = new Error("first")
        assert.equal(reporter.capture(cause, { source: "reported", event: "a" }), "sent")
        assert.equal(reporter.capture(cause, REQUEST), "seen")
        assert.equal(reporter.capture(new Error("wrapped", { cause }), REQUEST), "seen")
        seams.at += 60_000
        assert.equal(reporter.capture(cause, REQUEST), "sent")
    })

    it("is a storm of one fault five times a minute, and leaves room for another fault", async () => {
        const { reporter, seams, bodies } = bench()
        const storm = Array.from({ length: 1000 }, (_, index) => reporter.capture(new Error(`order ${String(index)} failed`), REQUEST))
        assert.equal(storm.filter((outcome) => outcome === "sent").length, 5)
        assert.equal(reporter.capture(new TypeError("another"), REQUEST), "sent")
        await reporter.flush(1000)
        assert.equal(bodies.length, 6)
        assert.deepEqual(seams.counts, { "errors.dropped": 995, "errors.sent": 6 })
    })

    it("is the same for the counter when nothing is sent", () => {
        const { reporter, bodies } = bench(undefined, null)
        const cause = new Error("x")
        assert.equal(reporter.capture(cause, REQUEST), "off")
        assert.equal(reporter.capture(cause, REQUEST), "seen")
        assert.equal(bodies.length, 0)
    })
})

describe("a tracker that is away", () => {
    it("costs a line and nothing else", async () => {
        const { reporter, seams } = bench(() => Promise.reject(new Error("connect ECONNREFUSED")))
        assert.equal(reporter.capture(new Error("x"), REQUEST), "sent")
        await reporter.flush(1000)
        await new Promise(setImmediate)
        assert.deepEqual(seams.counts, { "errors.failed": 1 })
        assert.deepEqual(seams.lines, ["monitor.errors.unreachable"])
    })

    it("does not hold up the end of the process", async () => {
        const { reporter } = bench(() => new Promise(() => undefined))
        reporter.capture(new Error("x"), REQUEST)
        const started = performance.now()
        await reporter.flush(50)
        assert.ok(performance.now() - started < 1000)
    })

    it("does not print a wrong address", () => {
        const { reporter, seams } = bench(undefined, "https://key@/nowhere")
        assert.equal(reporter.capture(new Error("x"), REQUEST), "off")
        assert.deepEqual(seams.lines, ["monitor.errors.dsn-invalid"])
    })

    it("survives an error that throws when it is read", () => {
        const { reporter } = bench()
        const trap = new Proxy({}, { get: () => { throw new Error("trap") } })
        assert.doesNotThrow(() => reporter.capture(trap, REQUEST))
    })
})
