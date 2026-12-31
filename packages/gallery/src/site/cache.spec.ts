// The Vite cache follows what is installed: a parts folder built from another copy of a @starci package is not used again.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { viteCacheOf } from "./cache.ts"

const install = (root: string, name: string, version: string, at: number): void => {
    const file = path.join(root, "node_modules", "@starci", name, "package.json")
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify({ name: `@starci/${name}`, version }))
    fs.utimesSync(file, at, at)
}

test("the folder changes with the version or the package.json of a @starci package, and the old one is removed", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-cache-"))
    try {
        const app = path.join(root, "fe", "apps", "web")
        const cache = path.join(root, "cache")
        fs.mkdirSync(app, { recursive: true })
        install(root, "grammar", "1.0.0", 1000)
        const first = viteCacheOf(cache, "web", app)
        fs.mkdirSync(`${first}/deps`, { recursive: true })
        assert.equal(viteCacheOf(cache, "web", app), first)
        assert.ok(fs.existsSync(`${first}/deps`), "the same install keeps its parts")
        install(root, "grammar", "1.0.1", 1000)
        const raised = viteCacheOf(cache, "web", app)
        assert.notEqual(raised, first)
        assert.ok(!fs.existsSync(first))
        install(root, "grammar", "1.0.1", 2000)
        assert.notEqual(viteCacheOf(cache, "web", app), raised, "a linked package rebuilt at the same version")
        const hoisted = viteCacheOf(cache, "web", app)
        install(app, "grammar", "2.0.0", 1000)
        assert.notEqual(viteCacheOf(cache, "web", app), hoisted, "the nearest copy is the one the app imports")
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})
