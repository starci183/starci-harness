import assert from "node:assert/strict"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { after, before, describe, it } from "node:test"
import { sweep, until } from "./containers.ts"
import { startShop } from "./shop.ts"
import type { Shop } from "./shop.ts"
import { startTracker } from "./tracker.ts"
import type { StoredEvent, Tracker } from "./tracker.ts"

let tracker: Tracker
let shop: Shop

const eventsOf = async (type: string): Promise<readonly StoredEvent[]> => (await tracker.events()).filter(({ title }) => title.startsWith(type))

const arrived = async (type: string, count = 1): Promise<readonly StoredEvent[]> => {
    await until(`${String(count)} of ${type} in GlitchTip`, async () => (await eventsOf(type)).length >= count)
    return eventsOf(type)
}

const get = async (path: string, headers: Readonly<Record<string, string>> = {}): Promise<number> => (await fetch(`${shop.url}${path}`, { headers })).status

before(async () => {
    await sweep()
    tracker = await startTracker()
    shop = await startShop({ GLITCHTIP_DSN: tracker.dsn })
}, { timeout: 400_000 })

after(async () => {
    await shop.stop()
    await sweep(process.pid)
})

describe("a real GlitchTip", () => {
    it("receives a thrown error once, with its line, release and ids, and nothing of the person", async () => {
        const status = await get("/shop/broken?email=query.person@example.com&token=query-secret", {
            "x-request-id": "req-proof-1",
            "x-proof-account": "acc_7",
            cookie: "sid=cookie-secret",
            authorization: "Bearer header-secret",
            "user-agent": "agent-of-a-person",
            "x-forwarded-for": "203.0.113.77",
        })
        assert.equal(status, 500)
        const [event, ...more] = await arrived("TypeError")
        assert.ok(event)
        assert.equal(more.length, 0)
        assert.equal(event.release, "shop@1.2.3")
        assert.equal(event.transaction, "/shop/:what")
        for (const [name, value] of Object.entries({ source: "request", route: "/shop/:what", commit: "abc1234", correlation_id: "req-proof-1", environment: "proof" })) assert.equal(event.tags[name], value, name)
        const source = await readFile(new URL("shop.process.ts", import.meta.url), "utf8")
        const line = source.split("\n").findIndex((text) => text.includes("the line of the fault")) + 1
        const stored = JSON.stringify(event.data)
        assert.match(stored, /app:\/\/\/proof\/shop\.process\.ts/u)
        assert.ok(new RegExp(`"line_?no": ?${String(line)}\\b`, "iu").test(stored), `line ${String(line)} is not in ${stored}`)
        assert.ok(stored.includes("no shelf for [email], call [number]"))
        const dump = await tracker.dump()
        assert.ok(dump.includes("acc_7"))
        for (const secret of ["lan.nguyen", "0912 345", "query.person", "query-secret", "cookie-secret", "header-secret", "agent-of-a-person", "203.0.113.77", process.cwd().replaceAll("\\", "/")]) assert.ok(!dump.includes(secret), `${secret} arrived`)
    })

    it("receives nothing of a body", async () => {
        await fetch(`${shop.url}/shop`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Body Person", email: "body.person@example.com" }) })
        await arrived("Error: the body was not read")
        const dump = await tracker.dump()
        for (const secret of ["Body Person", "body.person"]) assert.ok(!dump.includes(secret))
    })

    it("receives no refusal, and a thousand equal errors as five", async () => {
        for (let index = 0; index < 1000; index += 50) await Promise.all(Array.from({ length: 50 }, () => get("/shop/storm")))
        assert.equal(await get("/shop/refused"), 500)
        await arrived("RangeError", 5)
        shop.child.send("report")
        await arrived("Error: receipt not sent")
        assert.equal((await eventsOf("RangeError")).length, 5)
        assert.equal((await tracker.events()).filter(({ title }) => title.includes("SHOP_CLOSED")).length, 0)
    })

    it("receives what was reported and what a job was parked for, not what may pass", async () => {
        const [reported] = await arrived("Error: receipt not sent")
        assert.equal(reported?.tags.event, "purchase.receipt-failed")
        shop.child.send("job")
        const [parked] = await arrived("Error: cannot ship")
        for (const [name, value] of Object.entries({ source: "job", queue: "orders", job: "ship", correlation_id: "req-job" })) assert.equal(parked?.tags[name], value, name)
        assert.equal((await eventsOf("Error: away for a moment")).length, 0)
    })

    for (const [message, type, words] of [["die", "SyntaxError", "the last word"], ["reject", "EvalError", "nobody took it"]] as const) {
        it(`receives the error that ends a process (${message}), which dies as it would without us`, async () => {
            const dying = await startShop({ GLITCHTIP_DSN: tracker.dsn })
            const end = once(dying.child, "close")
            dying.child.send(message)
            await end
            assert.equal(dying.child.exitCode, 1)
            assert.ok(dying.stderr().includes(words))
            const [event] = await arrived(type)
            assert.equal(event?.tags.source, "process")
        })
    }
})
