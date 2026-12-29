// The book of shapes: what an address means, what a place of the menu holds, what the menu counts, and the size of a picture.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { addressOf, bottomPlaces, countsOf, defaultPlace, groupsIn, readAddress, sentences, settledOf, takenAtOf, walkOf } from "./book.ts"
import { loadGallery, pngSize } from "./load.ts"
import type { LoadedShapes } from "./load.ts"
import { shapeStateOf } from "./shape.ts"

const thing = (id: string, more: Partial<LoadedShapes> = {}): LoadedShapes => {
    const [folder = "", name = ""] = id.split("/")
    return {
        id, kind: folder.slice(0, -1) as LoadedShapes["kind"], name, title: name, source: null, with: [], component: name, select: null, area: "demo", app: null, at: null, data: null,
        layout: [], shapes: [], considered: [], review: null, shots: [], status: "none", states: {}, pictures: {}, takenAt: null, ...more,
    }
}
const THINGS = [
    thing("pages/Home"),
    thing("blocks/Zeta", { area: "alpha", status: "open" }),
    thing("blocks/Alpha", { area: "beta" }),
    thing("blocks/NotFound", { area: "alpha" }),
    thing("overlays/Ask", { status: "open" }),
]

test("an address names a place, a thing or one shape of a thing, and reads back", () => {
    assert.deepEqual(readAddress(""), { place: null, thing: null, shape: null })
    assert.deepEqual(readAddress("blocks"), { place: { type: "kind", kind: "block" }, thing: null, shape: null })
    assert.deepEqual(readAddress("status/open"), { place: { type: "status", status: "open" }, thing: null, shape: null })
    assert.deepEqual(readAddress("area/alpha"), { place: { type: "area", area: "alpha" }, thing: null, shape: null })
    assert.deepEqual(readAddress("flows"), { place: { type: "flows" }, thing: null, shape: null })
    assert.deepEqual(readAddress("blocks/Alpha/empty"), { place: null, thing: "blocks/Alpha", shape: "empty" })
    assert.deepEqual(readAddress("status/nothing"), { place: null, thing: null, shape: null })
    for (const address of ["blocks", "status/stale", "area/alpha", "flows"]) assert.equal(addressOf(readAddress(address).place ?? { type: "flows" }), address)
})

test("a place holds its things kind by kind, pages first, and the system pages last", () => {
    const ids = (groups: ReturnType<typeof groupsIn>) => groups.map((group) => [group.kind, group.things.map((one) => one.name)])
    assert.deepEqual(ids(groupsIn(THINGS, { type: "kind", kind: "block" }, "")), [["block", ["Zeta", "Alpha", "NotFound"]]])
    assert.deepEqual(ids(groupsIn(THINGS, { type: "status", status: "open" }, "")), [["block", ["Zeta"]], ["overlay", ["Ask"]]])
    assert.deepEqual(ids(groupsIn(THINGS, { type: "area", area: "demo" }, "")), [["page", ["Home"]], ["overlay", ["Ask"]]])
    assert.deepEqual(ids(groupsIn(THINGS, { type: "kind", kind: "page" }, " alph ")), [["block", ["Alpha"]]], "a search looks in every kind")
    assert.deepEqual(groupsIn(THINGS, { type: "kind", kind: "page" }, "no such"), [])
})

test("previous and next walk the place a thing was opened from, else its kind", () => {
    const names = (id: string, type: "status" | "kind") => walkOf(THINGS, type === "status" ? { type, status: "open" } : { type, kind: "page" }, id).map((one) => one.name)
    assert.deepEqual(names("blocks/Zeta", "status"), ["Zeta", "Ask"])
    assert.deepEqual(names("blocks/Alpha", "kind"), ["Zeta", "Alpha", "NotFound"])
})

test("the menu counts the kinds, the statuses and the areas, and the book opens on the pages", () => {
    const counts = countsOf(THINGS)
    assert.deepEqual(counts.kinds, [["page", 1], ["block", 3], ["overlay", 1]])
    assert.equal(counts.statuses.open, 2)
    assert.equal(counts.statuses.none, 3)
    assert.deepEqual(counts.areas, ["alpha", "beta", "demo"])
    assert.deepEqual(defaultPlace(THINGS), { type: "kind", kind: "page" })
    assert.deepEqual(defaultPlace(THINGS.slice(1)), { type: "kind", kind: "block" })
})

test("the bottom bar holds the first places and puts the rest behind one more", () => {
    assert.deepEqual(bottomPlaces(["a", "b", "c", "o"], ["a", "b", "c", "o"]), { items: ["a", "b", "c", "o"], more: [] })
    assert.deepEqual(bottomPlaces(["a", "b", "c", "o"], ["a", "b", "c", "o", "x"]), { items: ["a", "b", "c", "o"], more: ["x"] })
    assert.deepEqual(bottomPlaces(["a", "b"], ["a", "b"]), { items: ["a", "b"], more: ["a", "b"] })
    assert.equal(bottomPlaces(["a"], ["a"]), null)
})

test("the closed findings are those the last round does not hold open", () => {
    const open = { shape: "s", law: null, says: "still", verdict: "open" as const, why: null }
    const fixed = { ...open, says: "done", verdict: "fixed" as const }
    const review = { builder: "a", reviewer: "b", rounds: 2, at: null, isWaiting: false, isForOwner: false, isOld: false, findings: [open, fixed], open: [open], shots: {} }
    assert.deepEqual(settledOf(review), [fixed])
    assert.deepEqual(settledOf(null), [])
})

test("a picture has the size its file says, and the book says when the last was taken", () => {
    const png = Buffer.alloc(24)
    png.write("\x89PNG\r\n\x1a\n", 0, "latin1")
    png.writeUInt32BE(13, 8)
    png.write("IHDR", 12, "latin1")
    png.writeUInt32BE(390, 16)
    png.writeUInt32BE(68, 20)
    assert.deepEqual(pngSize(png), { width: 390, height: 68 })
    assert.equal(pngSize(Buffer.from("png")), null)
    assert.equal(takenAtOf([thing("pages/A", { takenAt: 5 }), thing("pages/B", { takenAt: 9 }), thing("pages/C")]), 9)
    assert.equal(takenAtOf([thing("pages/C")]), null)

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-book-"))
    try {
        const dir = path.join(root, "shapes", "pages", "Demo")
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, "shape.yaml"), "schema: 2\nshapes: { a: { widths: [390] } }\nreview: { builder: a, reviewer: b, rounds: [{ n: 1, at: 2026-12-22T18:35:44.000Z, shots: {}, findings: [] }] }\n")
        fs.writeFileSync(path.join(dir, "a.390.png"), png)
        const [demo] = loadGallery({ root, pages: "pages", canvas: "canvas" }).shapes
        assert.deepEqual(demo?.pictures, { "a.390.png": { width: 390, height: 68 } })
        assert.equal(demo.review?.at, "2026-12-22T18:35:44.000Z")
        assert.ok((demo.takenAt ?? 0) > 0)
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
})

test("each shape of a thing says where its own review stands", () => {
    const fault = { shape: "open", law: null, says: "x", verdict: "open" as const, why: null }
    const review = { builder: "a", reviewer: "b", rounds: 1, at: null, isWaiting: false, isForOwner: false, isOld: false, findings: [fault], open: [fault], shots: { "open.390": "1", "fine.390": "2", "moved.390": "3" } }
    const state = (id: string, sha: string, more: Partial<typeof review> = {}) => shapeStateOf({ ...review, ...more }, id, { [`${id}.390`]: sha }, [`${id}.390`])
    assert.equal(state("open", "1"), "open")
    assert.equal(state("fine", "2"), "reviewed")
    assert.equal(state("moved", "other"), "stale")
    assert.equal(state("new", "4"), "none", "no round saw it")
    assert.equal(state("fine", "2", { isWaiting: true }), "waiting")
    assert.equal(state("open", "1", { isForOwner: true }), "owner")
    assert.equal(state("fine", "2", { isForOwner: true }), "reviewed")
    assert.equal(shapeStateOf(null, "open", {}, ["open.390"]), "none")
})

test("words put together end each sentence once", () => {
    assert.equal(sentences(["Open room", "It is drawn.", null, "", "rule.yaml"]), "Open room. It is drawn. rule.yaml")
    assert.equal(sentences(["Why?", "a"]), "Why? a")
})
