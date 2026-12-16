import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { SWARM_ERROR_CODES, SwarmError, isSwarmError } from "./errors.ts"
import { MAX_SECRET_BYTES, SECRET_FAMILY_LABEL } from "./secrets.ts"
import { createTestSwarm } from "./testing/index.ts"
import type { TestSwarm } from "./testing/index.ts"

const VALUE = "postgres://app:hunter2-very-secret@db:5432/app"

/** A long-running service mounting the secret `old` at `db_url`, as a stack deploy leaves it. */
const seedService = (swarm: TestSwarm, secretId: string, secretName: string): void => {
    swarm.engine.services.set("api", {
        ID: "api",
        Version: { Index: 41 },
        CreatedAt: "2026-01-01T00:00:00.000Z",
        Spec: {
            Name: "app_api",
            Labels: { "com.docker.stack.namespace": "app" },
            TaskTemplate: {
                ContainerSpec: {
                    Image: "app/api@sha256:1",
                    Secrets: [
                        { File: { Name: "db_url", UID: "1000", GID: "1000", Mode: 256 }, SecretID: secretId, SecretName: secretName },
                        { File: { Name: "other", UID: "0", GID: "0", Mode: 292 }, SecretID: "keep", SecretName: "keep-v1" },
                    ],
                },
                ForceUpdate: 2,
            },
            Mode: { Replicated: { Replicas: 2 } },
        },
    })
}

const leaks = (swarm: TestSwarm, error: unknown): boolean => {
    const outside = swarm.engine.calls.filter((call) => !call.path.startsWith("/secrets/create")).map((call) => `${call.path} ${call.body ?? ""}`)
    return [...outside, JSON.stringify(error), String(error), error instanceof SwarmError ? JSON.stringify(error.context) : ""].some((text) => text.includes("hunter2"))
}

describe("SwarmSecrets", () => {
    it("creates a new version on every put, base64 in the create body, and returns only its id and name", async () => {
        const swarm = createTestSwarm()
        const first = await swarm.secrets.put("db-url", VALUE)
        swarm.clock.advance(1000)
        const second = await swarm.secrets.put("db-url", { reveal: () => VALUE })
        assert.deepEqual(first, { id: "sec1", name: `db-url-v${Date.UTC(2026, 0, 1).toString(36)}-abcd1234` })
        assert.notEqual(first.name, second.name)
        const stored = swarm.engine.secrets.get(first.id)
        assert.equal(Buffer.from(stored?.data ?? []).toString("utf8"), VALUE)
        assert.deepEqual(stored?.Spec.Labels, { [SECRET_FAMILY_LABEL]: "db-url" })
        assert.equal(JSON.stringify([first, second]).includes("hunter2"), false)
        assert.equal(leaks(swarm, null), false)
        const bytes = await swarm.secrets.put("cert", new Uint8Array([0, 255, 1]))
        assert.deepEqual([...(swarm.engine.secrets.get(bytes.id)?.data ?? [])], [0, 255, 1])
    })

    it("refuses an empty or oversized value and a bad name before calling the Engine", async () => {
        const swarm = createTestSwarm()
        await assert.rejects(swarm.secrets.put("db-url", ""), { code: SWARM_ERROR_CODES.SpecInvalid })
        await assert.rejects(swarm.secrets.put("db-url", new Uint8Array(MAX_SECRET_BYTES + 1)), { code: SWARM_ERROR_CODES.SpecInvalid })
        await assert.rejects(swarm.secrets.put("../x", VALUE), { code: SWARM_ERROR_CODES.SpecInvalid })
        const odd = createTestSwarm({ nameSuffix: () => "-" })
        await assert.rejects(odd.secrets.put("db-url", VALUE), { code: SWARM_ERROR_CODES.SpecInvalid })
        assert.deepEqual([swarm.engine.calls, odd.engine.calls], [[], []])
    })

    it("never carries the value or the Engine's message in an error of a create", async () => {
        const swarm = createTestSwarm()
        swarm.engine.fail({ path: /^\/secrets\/create$/u, status: 500, message: `could not store ${VALUE}` })
        const error = await swarm.secrets.put("db-url", VALUE).catch((caught: unknown) => caught)
        assert.ok(isSwarmError(error, SWARM_ERROR_CODES.Unknown))
        assert.equal(error.context.message, "")
        assert.equal(leaks(swarm, error), false)
        swarm.engine.fail({ path: /^\/secrets\/create$/u, status: 409, message: "exists" })
        await assert.rejects(swarm.secrets.put("db-url", VALUE), { code: SWARM_ERROR_CODES.Conflict })
    })

    it("removes by exact name or id, answers false when absent, and CONFLICT while a service uses it", async () => {
        const swarm = createTestSwarm({ nameSuffix: () => "aaaa1111" })
        const used = await swarm.secrets.put("db-url", VALUE)
        seedService(swarm, used.id, used.name)
        await assert.rejects(swarm.secrets.remove(used.name), { code: SWARM_ERROR_CODES.Conflict })
        swarm.clock.advance(1)
        const free = await swarm.secrets.put("db-url", VALUE)
        assert.equal(await swarm.secrets.remove(free.id), true)
        assert.equal(await swarm.secrets.remove(free.name), false)
        assert.equal(await swarm.secrets.remove("db-url"), false)
        await assert.rejects(swarm.secrets.remove("bad name"), { code: SWARM_ERROR_CODES.SpecInvalid })
    })
})

describe("SwarmServices.rotateSecret", () => {
    it("swaps the secret reference at the target under the version index read, keeping file and other secrets", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "old", "db-url-v1")
        const next = await swarm.secrets.put("db-url", VALUE)
        const rotated = await swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: next })
        assert.deepEqual(rotated, { service: "app_api", previous: { id: "old", name: "db-url-v1" }, current: next, updated: true })
        const update = swarm.engine.calls.find((call) => call.method === "POST" && call.path.startsWith("/services/api/update"))
        assert.equal(update?.path, "/services/api/update?version=41")
        const spec = swarm.engine.service("api")?.Spec
        assert.deepEqual(spec?.TaskTemplate, {
            ContainerSpec: {
                Image: "app/api@sha256:1",
                Secrets: [
                    { File: { Name: "db_url", UID: "1000", GID: "1000", Mode: 256 }, SecretID: next.id, SecretName: next.name },
                    { File: { Name: "other", UID: "0", GID: "0", Mode: 292 }, SecretID: "keep", SecretName: "keep-v1" },
                ],
            },
            ForceUpdate: 2,
        })
        assert.deepEqual(spec.Labels, { "com.docker.stack.namespace": "app" })
        assert.equal(swarm.engine.service("api")?.Version.Index, 42)
    })

    it("reads again and retries when another writer moved the version index, then succeeds", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "old", "db-url-v1")
        swarm.engine.concurrentWrites = 2
        await swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: { id: "new", name: "db-url-v2" } })
        const sequence = swarm.engine.calls.map((call) => `${call.method} ${call.path}`)
        assert.deepEqual(sequence, [
            "GET /services/app_api",
            "POST /services/api/update?version=41",
            "GET /services/app_api",
            "POST /services/api/update?version=42",
            "GET /services/app_api",
            "POST /services/api/update?version=43",
        ])
    })

    it("gives up with VERSION_CONFLICT after the configured attempts", async () => {
        const swarm = createTestSwarm({ updateAttempts: 2 })
        seedService(swarm, "old", "db-url-v1")
        swarm.engine.concurrentWrites = 5
        await assert.rejects(swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: { id: "new", name: "n" } }), { code: SWARM_ERROR_CODES.VersionConflict, kind: "conflict" })
        assert.equal(swarm.engine.calls.filter((call) => call.method === "POST").length, 2)
    })

    it("treats a 409 on update as a version conflict too", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "old", "db-url-v1")
        swarm.engine.fail({ method: "POST", path: /\/update$/u, status: 409, message: "conflict" })
        await swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: { id: "new", name: "n" } })
        assert.equal(swarm.engine.calls.filter((call) => call.method === "POST").length, 2)
    })

    it("updates nothing when the service already uses the new secret", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "same", "db-url-v1")
        const rotated = await swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: { id: "same", name: "db-url-v1" } })
        assert.equal(rotated.updated, false)
        assert.equal(swarm.engine.calls.some((call) => call.method === "POST"), false)
    })

    it("answers NOT_FOUND for a missing target or service, and refuses a bad name or secret", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "old", "db-url-v1")
        await assert.rejects(swarm.services.rotateSecret("app_api", { target: "nope", newSecret: { id: "n", name: "n" } }), { code: SWARM_ERROR_CODES.NotFound })
        await assert.rejects(swarm.services.rotateSecret("missing", { target: "db_url", newSecret: { id: "n", name: "n" } }), { code: SWARM_ERROR_CODES.NotFound })
        await assert.rejects(swarm.services.rotateSecret("a/b", { target: "db_url", newSecret: { id: "n", name: "n" } }), { code: SWARM_ERROR_CODES.SpecInvalid })
        await assert.rejects(swarm.services.rotateSecret("app_api", { target: "db_url", newSecret: { id: "", name: "n" } }), { code: SWARM_ERROR_CODES.SpecInvalid })
    })

    it("answers ENGINE_ERROR for a spec without a task template, and NOT_FOUND for one without secrets", async () => {
        const swarm = createTestSwarm()
        swarm.engine.services.set("bare", { ID: "bare", Version: { Index: 1 }, CreatedAt: "2026-01-01T00:00:00.000Z", Spec: { Name: "bare" } })
        await assert.rejects(swarm.services.restart("bare"), { code: SWARM_ERROR_CODES.Unknown })
        swarm.engine.services.set("plain", { ID: "plain", Version: { Index: 1 }, CreatedAt: "2026-01-01T00:00:00.000Z", Spec: { Name: "plain", TaskTemplate: { ContainerSpec: { Image: "x" } } } })
        await assert.rejects(swarm.services.rotateSecret("plain", { target: "db_url", newSecret: { id: "n", name: "n" } }), { code: SWARM_ERROR_CODES.NotFound })
    })
})

describe("SwarmServices.restart", () => {
    it("raises ForceUpdate by one under the version index, with a retry on conflict", async () => {
        const swarm = createTestSwarm()
        seedService(swarm, "old", "db-url-v1")
        swarm.engine.concurrentWrites = 1
        await swarm.services.restart("app_api")
        assert.equal(JSON.stringify(swarm.engine.service("api")?.Spec.TaskTemplate).includes("\"ForceUpdate\":3"), true)
        assert.deepEqual(swarm.engine.calls.filter((call) => call.method === "POST").map((call) => call.path), ["/services/api/update?version=41", "/services/api/update?version=42"])
    })

    it("starts ForceUpdate at 1 when the spec has none, and maps a proxy's 403 to FORBIDDEN", async () => {
        const swarm = createTestSwarm()
        swarm.engine.services.set("w", { ID: "w", Version: { Index: 7 }, CreatedAt: "2026-01-01T00:00:00.000Z", Spec: { Name: "w", TaskTemplate: {} } })
        await swarm.services.restart("w")
        assert.deepEqual(swarm.engine.service("w")?.Spec.TaskTemplate, { ForceUpdate: 1 })
        swarm.engine.fail({ path: /^\/services\/w$/u, status: 403, message: "Forbidden" })
        await assert.rejects(swarm.services.restart("w"), { code: SWARM_ERROR_CODES.Forbidden, kind: "forbidden" })
    })
})
