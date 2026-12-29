import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { describe, test } from "node:test"
import { fileURLToPath } from "node:url"
import type { DynamicModule } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import type { TestingModule } from "@nestjs/testing"
import { AI_ROUTER, AiRouterGatewayModule, AiRouterModule, AiRouterService, getAiRouterGatewayToken, getAiRouterServiceToken, MemoryKeyStore } from "../src/index.ts"
import type { AiRouter, AiRouterGateway } from "../src/index.ts"
import { AiRouterTestingModule, createFakeProvider } from "../src/testing.ts"
import { controlledSource, flush, keyed } from "./fixtures/live-helpers.ts"
import { chatBody, http } from "./fixtures/gateway-helpers.ts"
import { ask } from "./helpers.ts"

const compile = (...imports: DynamicModule[]): Promise<TestingModule> => Test.createTestingModule({ imports }).compile()
const pool = (secret: string): { providers: ReturnType<typeof keyed>[] } => ({ providers: [keyed("a", { k1: secret })] })

describe("AiRouterModule with a source", () => {
    test("register awaits the first read, follows changes, and stops following at shutdown", async () => {
        const fake = createFakeProvider()
        const control = controlledSource()
        let done = false
        const compiling = compile(AiRouterModule.register({ fetch: fake.fetch, source: control.source })).then((app) => {
            done = true
            return app
        })
        while (control.reads.length === 0) await flush()
        await flush()
        assert.equal(done, false)
        control.reads[0]?.resolve(pool("s1"))
        const app = await compiling
        const service = app.get(AiRouterService)
        assert.equal(service.router, app.get<AiRouter>(AI_ROUTER))
        await service.chat(ask())
        control.changed()
        control.reads[1]?.resolve(pool("s2"))
        await flush()
        await service.chat(ask())
        assert.deepEqual(fake.calls.map((call) => call.key), ["s1", "s2"])
        control.changed()
        await app.close()
        assert.equal(control.subscribers(), 0)
        control.reads[2]?.resolve(pool("s3"))
        await flush()
        assert.deepEqual((await app.get<AiRouter>(AI_ROUTER).health()).providers.map((entry) => entry.id), ["a"])
    })

    test("registerAsync and a name, with a gateway that answers a chat after a change", async () => {
        const fake = createFakeProvider()
        let secret = "s1"
        const listeners: (() => void)[] = []
        const source = {
            read: () => pool(secret),
            subscribe: (changed: () => void) => {
                listeners.push(changed)
                return () => undefined
            },
        }
        const app = await compile(
            AiRouterModule.registerAsync({ name: "live", isGlobal: true, useFactory: () => ({ fetch: fake.fetch, source }) }),
            AiRouterGatewayModule.register({ name: "live", keys: new MemoryKeyStore() }),
        )
        const gateway = app.get<AiRouterGateway>(getAiRouterGatewayToken("live"))
        const { url } = await gateway.listen(0)
        const issued = await gateway.admin.create({ label: "test", models: ["*"] })
        secret = "s2"
        for (const changed of listeners) changed()
        await flush()
        assert.equal((await http(url, "/v1/chat/completions", { key: issued.secret, body: chatBody("m1") })).status, 200)
        assert.equal(fake.calls[0]?.key, "s2")
        assert.equal((await app.get<AiRouterService>(getAiRouterServiceToken("live")).chat(ask())).routing.key, "k1")
        await app.close()
    })

    test("without onReloadError a failing or invalid first read fails the init with that error", async () => {
        const cause = new Error("the store is away")
        const source = { read: () => Promise.reject(cause), subscribe: () => () => undefined }
        await assert.rejects(compile(AiRouterModule.register({ source })), (error) => error === cause)
        await assert.rejects(compile(AiRouterModule.register({ source: { ...source, read: () => ({ providers: [keyed("a/b", { k1: "s1" })] }) } })), /without "\/"/)
    })

    test("with onReloadError a failing first read starts an empty pool and the next signal reads again", async () => {
        const fake = createFakeProvider()
        const control = controlledSource()
        const errors: unknown[] = []
        const compiling = compile(AiRouterModule.register({ fetch: fake.fetch, source: control.source, onReloadError: (error) => errors.push(error) }))
        while (control.reads.length === 0) await flush()
        control.reads[0]?.reject(new Error("away"))
        const app = await compiling
        assert.equal(errors.length, 1)
        assert.deepEqual(app.get(AiRouterService).catalog().providers, [])
        control.changed()
        control.reads[1]?.resolve(pool("s1"))
        await flush()
        assert.equal((await app.get(AiRouterService).chat(ask())).routing.key, "k1")
        await app.close()
    })

    test("the testing module takes the live form", async () => {
        const fake = createFakeProvider()
        const app = await compile(AiRouterTestingModule.register({ fake, source: { read: () => pool("s1"), subscribe: () => () => undefined } }))
        await app.get(AiRouterService).chat(ask())
        assert.equal(fake.calls[0]?.key, "s1")
        await app.close()
    })

    test("a plain application context that registers the live module closes and ends by itself", async () => {
        const script = fileURLToPath(new URL("./fixtures/live-context.ts", import.meta.url))
        const out = await new Promise<string>((resolve, reject) => {
            execFile(process.execPath, [script], { timeout: 30_000 }, (error, stdout) => {
                if (error === null) resolve(stdout)
                else reject(new Error(error.message, { cause: error }))
            })
        })
        assert.equal(out, "closed")
    })
})
