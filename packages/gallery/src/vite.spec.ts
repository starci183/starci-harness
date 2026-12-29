// The config an app's gallery is: the dev server the stack expects (contexts/media/gallery/port.yaml) and the plugin that serves the data module and the entry.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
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

test("a built gallery says nothing of reviews unless the app asks for it, and never gets the design frames or the dev address", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-build-"))
    try {
        const dir = path.join(root, "shapes", "pages", "Demo")
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, "shape.yaml"), "schema: 2\nshapes: { a: { widths: [390] } }\nreview: { builder: a, reviewer: b, rounds: [{ n: 1, shots: {}, findings: [{ shape: a, says: found-fault, verdict: open }] }] }\n")
        fs.mkdirSync(path.join(root, "canvas", "pages"), { recursive: true })
        fs.writeFileSync(path.join(root, "canvas", "pages", "a.html"), '<section class="page" data-pid="a/b"><div class="scr w390">x</div></section>')
        const built = (publicReviews: boolean | undefined, mode: string): { data: string; files: string[] } => {
            const plugin = gallery({ app: "demo", canvas: "canvas", devUrl: "http://dev.example.org", ...(publicReviews === undefined ? {} : { publicReviews }) })
            ;(plugin.configResolved as (config: unknown) => void)({ root, command: "build", mode })
            const files: string[] = []
            ;(plugin.generateBundle as (this: unknown) => void).call({ emitFile: (file: { fileName: string }) => files.push(file.fileName) })
            return { data: (plugin.load as (id: string) => string)("\0virtual:starci-gallery/data"), files }
        }
        for (const without of [built(undefined, "production"), built(false, "production")]) {
            assert.doesNotMatch(without.data, /found-fault|dev\.example/u)
            assert.match(without.data, /"showsReviews":false/u)
            assert.deepEqual(without.files.filter((file) => file.startsWith("__frames")), [])
        }
        const shown = built(true, "production")
        assert.match(shown.data, /found-fault/u)
        assert.match(shown.data, /"showsReviews":true/u)
        assert.doesNotMatch(shown.data, /dev\.example/u)
        assert.deepEqual(shown.files.filter((file) => file.startsWith("__frames")), [])
        const full = built(undefined, "full")
        assert.match(full.data, /found-fault/u)
        assert.match(full.data, /dev\.example/u)
        assert.ok(full.files.includes("__frames/frames.css"))
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})

test("the plugin resolves its data module and its entry, and nothing else", () => {
    const plugin = gallery({ app: "demo" })
    const resolve = plugin.resolveId as (id: string) => string | null
    assert.equal(resolve("virtual:starci-gallery/data"), "\0virtual:starci-gallery/data")
    const entry = resolve("/@starci-gallery/main.js") ?? ""
    assert.deepEqual([path.basename(path.dirname(entry)), path.basename(entry)], ["app", "main.js"])
    assert.equal(resolve("react"), null)
})
