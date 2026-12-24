// The config an app's gallery is: the dev server the stack expects (contexts/media/gallery/port.yaml) and the plugin that serves the data module and the entry.
import assert from "node:assert/strict"
import path from "node:path"
import { test } from "node:test"
import { defineGallery, gallery } from "./vite.ts"

test("the dev server binds the IPv4 loopback, answers localhost only and does not watch the PNGs", () => {
    const config = defineGallery({ app: "demo", allowedHosts: ["demo-gallery-dev.example.org"] })
    assert.equal(config.server?.host, "127.0.0.1")
    assert.deepEqual(config.preview?.allowedHosts, ["demo-gallery-dev.example.org"])
    assert.deepEqual([config.preview.host, config.server.allowedHosts], ["127.0.0.1", []], "a public host gets the built gallery, never the live server")
    assert.deepEqual(config.server.watch?.ignored, ["**/*.png", "**/node_modules/**"])
    assert.deepEqual(defineGallery({ app: "demo" }).server?.allowedHosts, [])
})

test("the live server serves the gallery folder and this package, never the app's source", () => {
    const allow = defineGallery({ app: "demo" }).server?.fs?.allow ?? []
    const root = process.cwd()
    assert.ok(allow.includes(root))
    assert.ok(allow.every((folder) => !root.startsWith(path.resolve(folder) + path.sep) || path.resolve(folder) === root))
})

test("the plugin resolves its data module and its entry, and nothing else", () => {
    const plugin = gallery({ app: "demo" })
    const resolve = plugin.resolveId as (id: string) => string | null
    assert.equal(resolve("virtual:starci-gallery/data"), "\0virtual:starci-gallery/data")
    const entry = resolve("/@starci-gallery/main.js") ?? ""
    assert.deepEqual([path.basename(path.dirname(entry)), path.basename(entry)], ["app", "main.js"])
    assert.equal(resolve("react"), null)
})
