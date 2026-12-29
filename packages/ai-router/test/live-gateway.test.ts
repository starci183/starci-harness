import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { createFakeProvider } from "../src/fake.ts"
import { createGateway } from "../src/gateway/gateway.ts"
import { MemoryKeyStore, MountedKeyError } from "../src/gateway/keys.ts"
import { createLiveRouter, createRouter } from "../src/router.ts"
import type { PoolConfig } from "../src/types.ts"
import { ADMIN_TOKEN, chatBody, errorOf, gatewayPool, http } from "./fixtures/gateway-helpers.ts"

const MOUNTED = { label: "app", secret: "sk-starci-app-0123456789012345678901234567890123", profiles: ["chat"], models: ["e1"] }

describe("a gateway over a live router", () => {
    test("starts over an empty pool, then follows the model list, the routing and the key admin", async () => {
        const fake = createFakeProvider()
        const pool: PoolConfig = gatewayPool(fake)
        const router = createLiveRouter({ ...pool, providers: [] })
        const gateway = createGateway(router, { keys: new MemoryKeyStore(), adminToken: () => ADMIN_TOKEN, mountedKeys: [MOUNTED] })
        const { url } = await gateway.listen(0)
        const key = MOUNTED.secret
        const list = async (): Promise<string[]> => ((await http(url, "/v1/models", { key })).json.data as { id: string }[]).map((model) => model.id)

        assert.deepEqual(await list(), [])
        for (const [path, body] of [["/v1/chat/completions", chatBody("chat")], ["/v1/embeddings", { model: "e1", input: "x" }]] as const) {
            const reply = await http(url, path, { key, body })
            assert.equal(reply.status, 503)
            assert.equal(errorOf(reply).code, "pool_unavailable")
        }
        const unbound = await http(url, "/v1/chat/completions", { key, body: chatBody("m1") })
        assert.equal(unbound.status, 404)
        const native = await http(url, "/v1/messages", { key, body: chatBody("chat") })
        assert.equal(native.status, 503)
        assert.equal(native.json.type, "error")
        assert.deepEqual((await http(url, "/health")).json, { status: "degraded" })

        router.replace(pool)
        assert.deepEqual(await list(), ["chat", "e1"])
        const reply = await http(url, "/v1/chat/completions", { key, body: chatBody("chat") })
        assert.equal(reply.status, 200)
        assert.equal(reply.headers.get("x-ai-router-model"), "m1")

        const created = await http(url, "/admin/keys", { key: ADMIN_TOKEN, body: { label: "new", models: ["m2"] } })
        assert.equal(created.status, 201)

        router.replace({ providers: pool.providers.map((provider) => ({ ...provider, models: [{ id: "m9" }] })) })
        assert.deepEqual(await list(), [])
        assert.equal((await http(url, "/v1/chat/completions", { key, body: chatBody("chat") })).status, 503)
        const refused = await http(url, "/admin/keys", { key: ADMIN_TOKEN, body: { label: "late", models: ["m2"] } })
        assert.equal(refused.status, 400)
        await gateway.close()
    })

    test("a mounted key naming what the pool has not got starts a live gateway, and fails a static one", async () => {
        const fake = createFakeProvider()
        const pool = gatewayPool(fake)
        const absent = [{ ...MOUNTED, profiles: ["not-now"] }]
        assert.throws(() => createGateway(createRouter(pool), { keys: new MemoryKeyStore(), mountedKeys: absent }), MountedKeyError)
        const gateway = createGateway(createLiveRouter(pool), { keys: new MemoryKeyStore(), mountedKeys: absent })
        await gateway.ready()
        await gateway.close()
    })
})

describe("a name the calling key is bound to and the live pool has not got", () => {
    const absent = { label: "app", secret: MOUNTED.secret, profiles: ["later"], models: ["m-later"] }

    test("answers 503 pool_unavailable, not made, and works as soon as the pool has it", async () => {
        const fake = createFakeProvider()
        const pool = gatewayPool(fake)
        const router = createLiveRouter(pool)
        const gateway = createGateway(router, { keys: new MemoryKeyStore(), mountedKeys: [absent] })
        const { url } = await gateway.listen(0)
        const key = absent.secret
        for (const [path, name] of [["/v1/chat/completions", "later"], ["/v1/chat/completions", "m-later"], ["/v1/messages", "later"]] as const) {
            const reply = await http(url, path, { key, body: chatBody(name) })
            assert.equal(reply.status, 503)
            assert.equal(errorOf(reply).code, "pool_unavailable")
            assert.equal((reply.json.error as { outcome?: string }).outcome, "not_made")
            assert.equal((reply.json.error as { provider?: string }).provider, undefined)
        }
        const embedded = await http(url, "/v1/embeddings", { key, body: { model: "m-later", input: "x" } })
        assert.equal(embedded.status, 503)
        assert.equal((await http(url, "/v1/chat/completions", { key, body: chatBody("nobody") })).status, 404)
        router.replace({
            providers: pool.providers.map((provider) => ({ ...provider, models: [...provider.models, { id: "m-later" }] })),
            profiles: { later: { model: "m-later" } },
        })
        for (const name of ["later", "m-later"]) assert.equal((await http(url, "/v1/chat/completions", { key, body: chatBody(name) })).status, 200)
        await gateway.close()
    })

    test("stays 404 on a static router", async () => {
        const fake = createFakeProvider()
        const gateway = createGateway(createRouter(gatewayPool(fake)), { keys: new MemoryKeyStore() })
        const { url } = await gateway.listen(0)
        const issued = await gateway.admin.create({ label: "test", profiles: ["*"], models: ["m1"] })
        assert.equal((await http(url, "/v1/chat/completions", { key: issued.secret, body: chatBody("later") })).status, 404)
        await gateway.close()
    })
})
