import assert from "node:assert/strict"
import { once } from "node:events"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { join } from "node:path"
import test from "node:test"
import { captureNpm } from "../exec.js"
import { ownStore } from "../heavy/virtual-host-fixture.js"
import { runStep } from "./check-steps.js"

void test("a split test can install into an empty cache unless the caller requested offline", async (t) => {
    const store = ownStore("starci-split-test-")
    t.after(store.remove)
    process.env.CI = "true"
    for (const key of Object.keys(process.env)) if (/^npm_config_(?:offline|registry|userconfig|cache)$/iu.test(key)) Reflect.deleteProperty(process.env, key)
    process.env.npm_config_noproxy = "127.0.0.1"
    process.env.npm_config_cache = join(store.dir, "cache")
    process.env.npm_config_userconfig = join(store.dir, "empty.npmrc")
    writeFileSync(process.env.npm_config_userconfig, "")
    const pkg = { name: "split-example", version: "1.0.0" }
    writeFileSync(join(store.dir, "package.json"), JSON.stringify({ ...pkg, files: [] }))
    const packed = await captureNpm(["pack", "--offline", "--ignore-scripts"], store.dir)
    assert.equal(packed.exitCode, 0, packed.stderr)
    const bytes = readFileSync(join(store.dir, "split-example-1.0.0.tgz"))
    const requests: string[] = []
    const server = createServer((request, response) => {
        requests.push(request.url ?? "")
        if (request.url === "/example.tgz") response.end(bytes)
        else if (request.url === "/split-example") {
            const dist = { tarball: `${registry}/example.tgz` }
            response.setHeader("content-type", "application/json")
            response.end(JSON.stringify({ name: pkg.name, "dist-tags": { latest: pkg.version }, versions: { [pkg.version]: { ...pkg, dist } } }))
        } else response.writeHead(404).end()
    })
    server.listen(0, "127.0.0.1")
    t.after(() => server.close())
    await once(server, "listening")
    const registry = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
    process.env.npm_config_registry = registry
    const scripts = { lint: "node -e \"process.exit(1)\"", test: "npm run lint && npm install --prefer-offline --no-audit --no-fund --ignore-scripts --fetch-retries=0" }
    for (const dir of ["offline", "online"]) {
        const folder = join(store.dir, dir)
        mkdirSync(folder)
        writeFileSync(join(folder, "package.json"), JSON.stringify({ scripts, dependencies: { [pkg.name]: pkg.version } }))
        process.env.npm_config_cache = join(folder, "empty-cache")
        if (dir === "offline") process.env.npm_config_offline = "true"
        else delete process.env.npm_config_offline
        const ran = await runStep(store.dir, { kind: "test", dir }, { scripts })
        if (dir === "offline") {
            assert.equal(ran.ok, false, ran.output)
            assert.match(ran.output, /ENOTCACHED/u)
            assert.ok(ran.output.includes(registry))
            assert.deepEqual(requests, [])
        } else {
            assert.ok(ran.ok, ran.output)
            assert.ok(requests.includes("/split-example") && requests.includes("/example.tgz"))
            assert.ok(existsSync(join(folder, "node_modules", pkg.name, "package.json")))
        }
    }
})
