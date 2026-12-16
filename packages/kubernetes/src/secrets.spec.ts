import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"
import { FakeApis, apiFailure, contentTypeOf, testSettings } from "./fake-apis.spec.ts"
import { KubernetesSecrets, removePatchOf, upsertPatchOf } from "./secrets.ts"

const rejection = async (action: Promise<unknown>): Promise<KubernetesError> => {
    try {
        await action
    } catch (error) {
        assert.ok(error instanceof KubernetesError)
        return error
    }
    return assert.fail("the call should have been refused")
}

describe("KubernetesSecrets", () => {
    it("writes keys by JSON merge patch of base64 data, revealing a holder only into the body, and answers nothing", async () => {
        const apis = new FakeApis()
        const secrets = new KubernetesSecrets(apis, testSettings())
        await secrets.upsertKeys("app-runtime", { API_TOKEN: "s3cr3t", "db.url": { reveal: () => "postgres://u:p@db/app" } })
        const [call] = apis.callsOf("patchNamespacedSecret")
        assert.ok(call)
        assert.deepEqual(call.param, {
            name: "app-runtime",
            namespace: "jobs",
            body: { data: { API_TOKEN: Buffer.from("s3cr3t").toString("base64"), "db.url": Buffer.from("postgres://u:p@db/app").toString("base64") } },
        })
        assert.equal(await contentTypeOf(call.options), "application/merge-patch+json")
    })

    it("removes keys by setting them to null in the same kind of patch", async () => {
        const apis = new FakeApis()
        await new KubernetesSecrets(apis, testSettings()).removeKeys("app-runtime", ["API_TOKEN", "old"])
        const [call] = apis.callsOf("patchNamespacedSecret")
        assert.deepEqual(call?.param, { name: "app-runtime", namespace: "jobs", body: { data: { API_TOKEN: null, old: null } } })
        assert.equal(await contentTypeOf(call.options), "application/merge-patch+json")
    })

    it("refuses a bad Secret name, a bad key, no key and more than 1 MiB before calling", async () => {
        const apis = new FakeApis()
        const secrets = new KubernetesSecrets(apis, testSettings())
        for (const action of [
            secrets.upsertKeys("App_Runtime", { a: "1" }),
            secrets.upsertKeys("app-runtime", { "a/b": "1" }),
            secrets.upsertKeys("app-runtime", { "..": "1" }),
            secrets.upsertKeys("app-runtime", {}),
            secrets.upsertKeys("app-runtime", { big: "x".repeat(800_000) }),
            secrets.removeKeys("app-runtime", []),
            secrets.removeKeys("app-runtime", ["a b"]),
        ]) {
            assert.equal((await rejection(action)).code, KUBERNETES_ERROR_CODES.SpecInvalid)
        }
        assert.equal(apis.calls.length, 0)
    })

    it("maps a refusal without the value, the API's words or the cause, naming the Secret and the count of keys", async () => {
        const apis = new FakeApis()
        apis.failWith = apiFailure(404, 'secrets "app-runtime" not found; data API_TOKEN=s3cr3t', "NotFound")
        const error = await rejection(new KubernetesSecrets(apis, testSettings()).upsertKeys("app-runtime", { API_TOKEN: "s3cr3t" }))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.NotFound)
        assert.equal(error.status, 404)
        assert.equal(error.detail, "")
        assert.equal(error.cause, undefined)
        assert.deepEqual(error.context, { operation: "secrets.upsert", namespace: "jobs", name: "app-runtime", keys: 1 })
        const seen = JSON.stringify({ error, message: error.message, stack: error.stack })
        assert.equal(seen.includes("s3cr3t"), false)
        assert.equal(seen.includes(Buffer.from("s3cr3t").toString("base64")), false)
    })

    it("rejects with KUBERNETES_TIMEOUT when the patch does not answer in time", async () => {
        const apis = new FakeApis()
        apis.hang = true
        const error = await rejection(new KubernetesSecrets(apis, testSettings(undefined, 5)).removeKeys("app-runtime", ["a"]))
        assert.equal(error.code, KUBERNETES_ERROR_CODES.Timeout)
        assert.equal(error.cause, undefined)
        assert.equal(error.detail, "no answer within 5 ms")
    })

    it("builds the patch bodies as pure functions", () => {
        assert.deepEqual(upsertPatchOf({ k: "" }), { data: { k: "" } })
        assert.deepEqual(removePatchOf(["k"]), { data: { k: null } })
    })
})
