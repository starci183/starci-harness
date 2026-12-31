// What npm serves of a version: read from the registry itself, and asked of npm wherever that gives no answer. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import test from "node:test"
import { npmCopy, registryCopy } from "./npm-copy.js"

const manifest = (version: string): string => JSON.stringify({ name: "@starci/kit", version, dist: { integrity: "sha512-kit" }, starciSource: "s1", starciContent: "c1" })
const ANSWERS: Readonly<Record<string, readonly [number, string]>> = {
    "/@starci%2fkit/1.0.0": [200, manifest("1.0.0")],
    "/@starci%2fkit/latest": [200, manifest("1.0.0")],
    "/@starci%2fkit/1.0.1": [200, "<html>a proxy</html>"],
    "/@starci%2fkit/1.0.2": [200, JSON.stringify({ version: "1.0.2", dist: {} })],
    "/@starci%2fkit/1.0.3": [401, manifest("1.0.3")],
}

void test("the registry's own manifest is the answer for exactly that version, anything else is none", async (t) => {
    const server = createServer(({ url = "" }, response) => {
        const [status, body] = ANSWERS[url] ?? [404, "{}"]
        response.writeHead(status).end(body)
    })
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    const at = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`
    t.after(() => { server.close() })
    assert.deepEqual(await registryCopy("@starci/kit", "1.0.0", at), { integrity: "sha512-kit", source: "s1", content: "c1" })
    for (const version of ["latest", "1.0.1", "1.0.2", "1.0.3", "2.0.0"]) assert.equal(await registryCopy("@starci/kit", version, at), undefined, version)
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    assert.equal(await registryCopy("@starci/kit", "1.0.0", at), undefined, "no registry there")
})

void test("npm is started only where the registry gave no answer, and its no is a no", async () => {
    const asked: string[] = []
    const copy = { integrity: "sha512-kit", source: undefined, content: undefined }
    // npm serves no such version: the copy can only be the registry's.
    assert.equal(await npmCopy(tmpdir(), "@starci/tsconfig", "0.0.0-none", (name, version) => {
        asked.push(`${name}@${version}`)
        return Promise.resolve(copy)
    }), copy)
    assert.deepEqual(asked, ["@starci/tsconfig@0.0.0-none"])
    assert.equal(await npmCopy(tmpdir(), "@starci/tsconfig", "0.0.0-none", () => Promise.resolve(undefined)), undefined)
})
