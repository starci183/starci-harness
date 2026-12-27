// `starci app images verify`: a pinned digest the registry no longer holds is the only red answer; a rebuilt tag and an unanswered question warn.
import assert from "node:assert/strict"
import { test } from "node:test"
import { isPinFile, judgePins, pinsOf, registryAsk } from "../../shared/infra/image-pins.js"
import type { Ask } from "../../shared/infra/image-pins.js"
import { warningLines } from "./images.js"

const digest = (char: string): string => `sha256:${char.repeat(63)}0`

void test("a pin is read from a reference and from a split mapping, with every file that holds it", () => {
    const pins = pinsOf([
        { file: "compose.yaml", text: `services:\n  db:\n    image: postgres:17@${digest("a")}\n` },
        { file: "charts/x/values.yaml", text: `image:\n  registry: quay.io\n  repository: debezium/server\n  tag: 3.6.4.Final\n  digest: ${digest("b")}\n` },
        { file: "stacks.yaml", text: `image: quay.io/debezium/server:3.6.4.Final@${digest("b")}\n` },
        { file: "charts/y/values.yaml", text: `image:\n  repository: host.io/reloader\n  tag: v0.94.2@${digest("d")}\n` },
        { file: "Dockerfile", text: `FROM ghcr.io/owner/base@${digest("c")}\nFROM example.io/none@sha256:${"0".repeat(64)}\n` },
    ])
    assert.deepEqual(pins.map((pin) => [pin.host, pin.repository, pin.tag, pin.files.length]), [
        ["registry-1.docker.io", "library/postgres", "17", 1],
        ["quay.io", "debezium/server", "3.6.4.Final", 2],
        ["host.io", "reloader", "v0.94.2", 1],
        ["ghcr.io", "owner/base", undefined, 1],
    ])
    assert.equal(isPinFile("charts/x/tests/workload_test.yaml"), false)
})

void test("gone is red, a rebuilt tag and a registry that does not answer are not", async () => {
    const pins = pinsOf([{ file: "a.yaml", text: ["gone", "moved", "limited", "same"].map((name, index) => `${name}: host.io/${name}:1@${digest("abde"[index] ?? "f")}`).join("\n") }])
    const ask: Ask = (_host, repository, reference) => {
        if (repository === "gone") return Promise.resolve("absent")
        if (repository === "limited") return Promise.resolve({ unanswered: "host.io answered 429" })
        const held = pins.find((pin) => pin.repository === repository)?.digest
        return Promise.resolve({ digest: repository === "moved" && reference === "1" ? digest("f") : held })
    }
    const verdicts = await judgePins(pins, ask)
    assert.deepEqual(verdicts.map((verdict) => verdict.state), ["gone", "rebuilt", "unanswered", "ok"])
    const lines = warningLines(verdicts, true)
    assert.equal(lines.length, 2)
    assert.ok(lines.every((line) => line.startsWith("::warning::")))
})

void test("only a 404 says a manifest is gone; the anonymous token is asked where the registry names it", async () => {
    const answers = (status: number): typeof fetch => (input, init) => {
        const url = input instanceof URL ? input.href : typeof input === "string" ? input : input.url
        if (url.startsWith("https://auth.io/")) return Promise.resolve(new Response(JSON.stringify({ token: "t" }), { status: 200 }))
        const authorized = new Headers(init?.headers).has("authorization")
        if (!authorized) return Promise.resolve(new Response(null, { status: 401, headers: { "www-authenticate": 'Bearer realm="https://auth.io/token",service="r",scope="pull"' } }))
        return Promise.resolve(new Response(null, { status }))
    }
    assert.equal(await registryAsk(answers(404))("host.io", "a", "1"), "absent")
    for (const status of [401, 403, 429, 500, 503]) assert.ok("unanswered" in ((await registryAsk(answers(status))("host.io", "a", "1")) as object))
    const offline = await registryAsk(() => Promise.reject(new Error("offline")))("host.io", "a", "1")
    assert.deepEqual(offline, { unanswered: "host.io did not answer" })
})
