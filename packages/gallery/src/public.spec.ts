// A built gallery gives pictures and names to whoever opens its address, and nothing the owner reads beside them.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { loadGallery } from "./load.ts"
import { buildModel } from "./model.ts"
import { publicCut } from "./public.ts"

test("the public cut keeps the name and the pictures of a screen and drops its route, frame, explanation and links", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-public-"))
    try {
        const dir = path.join(root, "pages", "demo", "home")
        fs.mkdirSync(dir, { recursive: true })
        fs.mkdirSync(path.join(root, "canvas", "pages"), { recursive: true })
        fs.writeFileSync(path.join(root, "canvas", "design.json"), JSON.stringify({ pages: { "demo/home": { status: "built" } } }))
        fs.writeFileSync(path.join(root, "canvas", "pages", "a.html"), '<section class="page" data-pid="demo/home" data-route="/secret-route"><div class="scr w390">x</div><div class="note">secret-note</div></section>')
        fs.writeFileSync(path.join(dir, "1440.png"), "png")
        const loaded = loadGallery({ root, pages: "pages", canvas: "canvas" })
        const cut = publicCut(buildModel(loaded.raw))
        const screen = cut.screens["demo/home"]
        assert.deepEqual([screen?.shots, screen?.route, screen?.doc, screen?.frame, screen?.links], [["1440"], null, null, null, []])
        assert.doesNotMatch(JSON.stringify(cut), /secret-/u)
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})
