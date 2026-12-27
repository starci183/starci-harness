import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { DataSource } from "typeorm"
import { notMade, outsideCall, outsideWork } from "../src/index.ts"
import type { OutsideAnswer } from "../src/index.ts"
import { definitionOf } from "./jobs-declarations.ts"
import { jobRows, JobsApp } from "./jobs-app.ts"
import { APP_ROLE, startWorld, until, waited } from "./world.ts"
import type { ProofStore, ProofWorld } from "./world.ts"

const EFFECT = { name: "charge", settle: "person" } as const

const listening = (server: Server): Promise<number> => new Promise((resolve) => { server.listen(0, "127.0.0.1", () => { resolve((server.address() as AddressInfo).port) }) })

void describe("an act the other side has answered, on a real Postgres and Redis", () => {
    let world: ProofWorld
    let store: ProofStore
    let provider: Server
    let url: string
    let paid: number
    /** What the other side does with a request; it answers "ok" when nothing is said. */
    let answers: ((request: IncomingMessage, response: ServerResponse) => void) | undefined
    const apps: JobsApp[] = []

    const charge = (): Promise<OutsideAnswer<string>> => outsideCall(async () => {
        const answer = await fetch(url, { method: "POST", redirect: "error" })
        if (!answer.ok) throw Object.assign(new Error("not ok"), { status: answer.status })
        return answer.text()
    })
    const app = (build: string, prefix: string, act: () => Promise<OutsideAnswer<string>>): JobsApp => {
        const made = new JobsApp({ manager: store.manager, schema: store.schema, redis: world.redis, prefix, worker: { build, leaseMs: 3000 } })
        apps.push(made)
        return made.runs(definitionOf("charge", { effects: [EFFECT] }), async (job) => { await made.effects.once(made.claims.effectKey(job, "pay"), EFFECT, { act }) })
    }
    const status = async (): Promise<string | undefined> => (await jobRows(store, "charge"))[0]?.status
    /** One paid call, whatever the start and the build: the job is set aside, one person is told, and nothing but a person takes it up. */
    const paidOnce = async (act: () => Promise<OutsideAnswer<string>>): Promise<void> => {
        const prefix = `proof-${randomUUID()}`
        const first = await app("build-1", prefix, act).start()
        await first.write("charge", {})
        await until("it is settled", async () => ["done", "failed_awaiting_fix"].includes((await status().catch(() => undefined)) ?? ""), 60_000)
        await until("somebody is told", () => first.alerts.length === 1)
        assert.deepEqual([await status(), paid], ["failed_awaiting_fix", 1])
        await first.stop()
        const second = await app("build-2", prefix, act).start()
        await sleep(3000)
        assert.deepEqual([await status(), paid, second.alerts.length], ["failed_awaiting_fix", 1, 0], "a new build does not pay again")
    }

    before(async () => { world = await startWorld() })
    after(async () => { await world.stop() })
    beforeEach(async () => {
        store = await world.store()
        paid = 0
        answers = undefined
        provider = createServer((request, response) => {
            paid += 1
            if (answers === undefined) response.end("ok")
            else answers(request, response)
        })
        url = `http://127.0.0.1:${String(await listening(provider))}`
    })
    afterEach(async () => {
        await store.admin(`alter role ${APP_ROLE} login`)
        for (const made of apps.splice(0)) await made.stop()
        provider.closeAllConnections()
        provider.close()
        await store.close()
    })

    void it("a database of the app that refuses the connection afterwards is no proof that nothing was paid", async () => {
        const taken = createServer()
        const port = await listening(taken)
        taken.close()
        await paidOnce(async () => {
            const answer = await charge()
            // a write of the app's own, to a database nobody listens for: ECONNREFUSED, as from a provider that is away
            await new DataSource({ type: "postgres", host: "127.0.0.1", port, username: "app", password: "app", database: "app" }).initialize()
            return answer
        })
    })

    void it("an operation that sends in one of its layers and then loses the app's database is not run again", async () => {
        const taken = createServer()
        const port = await listening(taken)
        taken.close()
        await paidOnce(() => outsideWork(async () => {
            const { value } = await charge()
            await new DataSource({ type: "postgres", host: "127.0.0.1", port, username: "app", password: "app", database: "app" }).initialize().catch((cause: unknown) => { throw new Error("the attempt is not in the book", { cause }) })
            return value
        }))
    })

    void it("an error of the app with a status of its own is none either", async () => {
        await paidOnce(async () => {
            await charge()
            throw Object.assign(new Error("the order is gone"), { status: 404 })
        })
    })

    for (const [what, answer] of [
        ["says that the first request under the key is still on its way (409)", (_: IncomingMessage, response: ServerResponse) => { response.writeHead(409).end() }],
        ["breaks the connection after it took the request", (request: IncomingMessage) => { request.socket.destroy() }],
    ] as const) {
        void it(`another side that ${what} is not asked again`, async () => {
            answers = answer
            await paidOnce(charge)
        })
    }

    void it("a refusal only the integration can read is its word: the ladder asks again, and nobody is told", async () => {
        const made = app("build-1", `proof-${randomUUID()}`, () => outsideCall(async () => {
            const answer = await fetch(url, { method: "POST", redirect: "error" })
            if (answer.status === 503) throw notMade(Object.assign(new Error("full, by the page of the vendor"), { status: 503, failureClass: "transient" }))
            return answer.text()
        }))
        const at: number[] = []
        answers = (_, response) => { at.push(Date.now()); response.writeHead(paid === 1 ? 503 : 200).end("ok") }
        await (await made.start()).write("charge", {})
        await until("it is done", async () => (await status()) === "done", 40_000)
        assert.deepEqual([paid, made.alerts.length], [2, 0])
        waited(at, [5000])
    })

    void it("the connection is cut between the answer and the write of its result", async () => {
        await paidOnce(async () => {
            const answer = await charge()
            await store.admin(`alter role ${APP_ROLE} nologin`)
            await store.admin(`select pg_terminate_backend(pid) from pg_stat_activity where usename = '${APP_ROLE}'`)
            setTimeout(() => { store.admin(`alter role ${APP_ROLE} login`).catch(() => undefined) }, 1500)
            return answer
        })
    })
})
