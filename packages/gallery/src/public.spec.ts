// A built gallery gives pictures and names to whoever opens its address, and nothing the owner reads beside them.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { loadGallery } from "./load.ts"
import { buildModel } from "./model.ts"
import { publicCut } from "./public.ts"

const RECORD = `schema: 2
kind: page
title: Trang mau
area: demo
at: /secret-route
data: demo/secret-sample
source: fe/secret-source
parts:
  - { id: list, says: secret-part, place: open, why: secret-why }
shapes:
  steady: { title: Co du lieu, has: [list] }
considered:
  - { option: secret-option, chosen: true, why: secret-why }
review:
  builder: claude-sonnet-5-6
  reviewer: claude-opus-5-6
  rounds:
    - findings:
        - { shape: steady, root: page, says: secret-finding, verdict: open }
`

test("the public cut keeps the name and the pictures of a thing and drops its route, source, sample, review and reasons", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-public-"))
    try {
        const dir = path.join(root, "shapes", "pages", "DemoPage")
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, "shape.yaml"), RECORD)
        fs.writeFileSync(path.join(dir, "steady.1440.png"), "png")
        const loaded = loadGallery({ root, pages: "pages", canvas: "canvas" })
        assert.match(JSON.stringify(loaded.shapes), /secret-/u, "the record is read whole before the cut")
        const cut = publicCut(buildModel(loaded.raw), loaded)
        assert.doesNotMatch(JSON.stringify(cut), /secret-|claude-/u)
        assert.deepEqual(cut.shapes.map((thing) => [thing.id, thing.title, thing.shots]), [["pages/DemoPage", "Trang mau", ["steady.1440.png"]]])
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})
