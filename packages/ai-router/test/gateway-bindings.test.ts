import assert from "node:assert/strict"
import { after, before, describe, test } from "node:test"
import { virtualKeyFromEnv } from "../src/env.ts"
import { createFakeProvider } from "../src/fake.ts"
import { createGateway } from "../src/gateway/gateway.ts"
import type { AiRouterGateway } from "../src/gateway/gateway.ts"
import { MemoryKeyStore, mountedKeyId } from "../src/gateway/keys.ts"
import { createLiveRouter } from "../src/router.ts"
import type { LiveRouter, PoolConfig } from "../src/types.ts"
import { ADMIN_TOKEN, chatBody, errorOf, gatewayPool, http } from "./fixtures/gateway-helpers.ts"

const SECRET = "sk-starci-app-0123456789012345678901234567890123"

describe("a mounted key whose names follow the app", () => {
    const fake = createFakeProvider()
    const pool: PoolConfig = gatewayPool(fake)
    let router: LiveRouter
    let gateway: AiRouterGateway
    let url = ""
    let machines: unknown = ["m1"]
    let broken = false
    let late = false
    const errors: unknown[] = []

    before(async () => {
        router = createLiveRouter(pool)
        const spec = await virtualKeyFromEnv(
            {
                label: "app",
                profiles: () => [],
                models: () => {
                    if (broken) throw new Error(`could not read ${SECRET}`)
                    // Made when asked, as an async function would: its rejection is the gateway's to take.
                    return (late ? Promise.reject(new Error("late")) : machines) as string[]
                },
            },
            { STARCI_AI_KEY: SECRET },
        )
        gateway = createGateway(router, { keys: new MemoryKeyStore(), mountedKeys: [spec], adminToken: () => ADMIN_TOKEN, onError: (error) => errors.push(error) })
        url = (await gateway.listen(0)).url
    })
    after(() => gateway.close())

    const call = (name: string, path = "/v1/chat/completions") => http(url, path, { key: SECRET, body: chatBody(name, { max_tokens: 5 }) })
    const listed = async (): Promise<string[]> => ((await http(url, "/v1/models", { key: SECRET })).json.data as { id: string }[]).map((model) => model.id)
    const shown = async (): Promise<string[]> => (await http(url, `/admin/keys/${mountedKeyId("app")}`, { key: ADMIN_TOKEN })).json.models as string[]

    test("a model added to the pool and to the function is called without a new gateway", async () => {
        assert.equal((await call("m-new")).status, 404)
        machines = ["m1", "m-new"]
        const early = await call("m-new")
        assert.equal(early.status, 503)
        assert.equal(errorOf(early).code, "pool_unavailable")
        router.replace({ ...pool, providers: pool.providers.map((provider) => ({ ...provider, models: [...provider.models, { id: "m-new" }] })) })
        assert.equal((await call("m-new")).status, 200)
        assert.ok((await listed()).includes("m-new"))
        assert.deepEqual(await shown(), ["m1", "m-new"])
        const all = await http(url, "/admin/keys", { key: ADMIN_TOKEN })
        assert.deepEqual((all.json.data as { models: string[] }[])[0]?.models, ["m1", "m-new"])
    })

    test("a model taken out of the function is refused at once", async () => {
        machines = ["m1"]
        const reply = await call("m-new")
        assert.equal(reply.status, 403)
        assert.equal(errorOf(reply).code, "model_not_allowed")
        assert.equal((await call("m1")).status, 200)
    })

    test("a function that throws or answers wrong binds nothing, is told to onError, and names no secret", async () => {
        const wrong: (() => void)[] = [
            () => {
                broken = true
            },
            () => {
                machines = "*"
            },
            () => {
                machines = ["m1", 2]
            },
            () => {
                machines = undefined
            },
            () => {
                late = true
            },
        ]
        for (const spoil of wrong) {
            broken = false
            late = false
            machines = ["m1"]
            errors.length = 0
            spoil()
            for (const [name, path] of [["m1", "/v1/chat/completions"], ["chat", "/v1/chat/completions"], ["nobody", "/v1/chat/completions"], ["m1", "/v1/messages"]] as const) {
                assert.equal((await call(name, path)).status, 403)
            }
            assert.equal((await http(url, "/v1/models", { key: SECRET })).status, 403)
            assert.deepEqual(await shown(), [])
            assert.ok(errors.length > 0)
            assert.ok(errors.every((error) => error instanceof Error && !`${error.message} ${String(error.stack)} ${String(error.cause)}`.includes(SECRET)))
        }
    })
})
