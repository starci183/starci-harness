// The Vite cache follows what is installed: a parts folder built from another copy of a @starci package is not used again.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { viteCacheOf } from "./cache.ts"

const makes = (root: string, file: string, text: string, at: number): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
    fs.utimesSync(path.join(root, file), at, at)
}

test("the folder changes with the app's lockfile, also when the gallery has an install and a lockfile of its own", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-cache-"))
    try {
        const app = path.join(root, "fe", "apps", "web")
        const cache = path.join(root, "fe", "gallery", "node_modules", ".cache")
        fs.mkdirSync(app, { recursive: true })
        makes(root, "fe/gallery/node_modules/.package-lock.json", "{}", 1000)
        makes(root, "package-lock.json", "one", 1000)
        const first = viteCacheOf(cache, "web", app)
        fs.mkdirSync(`${first}/deps`, { recursive: true })
        fs.mkdirSync(`${cache}/fonts`)
        makes(root, "package-lock.json", "one", 2000)
        assert.equal(viteCacheOf(cache, "web", app), first, "the same lockfile written again keeps its parts")
        assert.ok(fs.existsSync(`${first}/deps`))
        makes(root, "package-lock.json", "two", 2000)
        const raised = viteCacheOf(cache, "web", app)
        assert.notEqual(raised, first)
        assert.ok(!fs.existsSync(first))
        assert.ok(fs.existsSync(`${cache}/fonts`), "nothing but the other keys is removed")
        makes(root, "node_modules/.package-lock.json", "two", 2000)
        assert.notEqual(viteCacheOf(cache, "web", app), raised, "the install came after the lockfile")
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})

test("a package linked from outside the repository counts by the files of its build, a workspace of the repository does not", () => {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-cache-"))
    try {
        const root = path.join(top, "app")
        const cache = path.join(top, "cache")
        makes(root, "package-lock.json", "one", 1000)
        fs.mkdirSync(path.join(root, "node_modules", "@starci"), { recursive: true })
        for (const [name, folder] of [["grammar", path.join(top, "grammar")], ["own", path.join(root, "packages", "own")]] as const) {
            makes(folder, "package.json", JSON.stringify({ version: "1.0.0" }), 1000)
            makes(folder, "dist/index.js", "a", 1000)
            fs.symlinkSync(folder, path.join(root, "node_modules", "@starci", name), "junction")
        }
        const first = viteCacheOf(cache, "web", root)
        makes(root, "packages/own/dist/index.js", "b", 2000)
        assert.equal(viteCacheOf(cache, "web", root), first)
        makes(top, "grammar/dist/index.js", "b", 2000)
        const built = viteCacheOf(cache, "web", root)
        assert.notEqual(built, first, "built again at the same version")
        fs.rmSync(path.join(top, "grammar", "dist", "index.js"))
        assert.notEqual(viteCacheOf(cache, "web", root), built, "a module of it is gone")
    } finally {
        fs.rmSync(top, { recursive: true, force: true })
    }
})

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
