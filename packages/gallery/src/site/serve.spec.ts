// The built folder over HTTP: the loopback and the named hosts, files of the folder only.
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileAt, isAllowed, serve } from "./serve.ts"

test("only this computer and a named host are answered, and no address steps outside the folder", () => {
    assert.deepEqual(["localhost:3000", "127.0.0.1", "gallery.example.org", "evil.example", undefined].map((host) => isAllowed(host, ["gallery.example.org"])), [true, true, true, false, false])
    const folder = path.join(os.tmpdir(), "site")
    assert.equal(fileAt(folder, "/"), path.join(folder, "index.html"))
    assert.equal(fileAt(folder, "/%2e%2e%2f%2e%2e%2fsecret"), null)
    assert.equal(fileAt(folder, "/%zz"), null)
})

test("the server listens on the IPv4 loopback", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "starci-serve-"))
    fs.writeFileSync(path.join(folder, "index.html"), "hello")
    const server = await serve(folder, 0)
    const address = server.address()
    assert.ok(typeof address === "object" && address !== null)
    assert.equal(address.address, "127.0.0.1")
    const ask = (host: string, url: string): Promise<number> =>
        new Promise((done) => {
            http.get({ host: "127.0.0.1", port: address.port, path: url, headers: { host } }, (response) => {
                response.resume()
                done(response.statusCode ?? 0)
            })
        })
    assert.deepEqual([await ask("localhost", "/"), await ask("evil.example", "/"), await ask("localhost", "/none")], [200, 403, 404])
    server.close()
    fs.rmSync(folder, { recursive: true, force: true })
})
