// The book of shapes: what an address means, what a place of the menu holds and what the menu counts.
import assert from "node:assert/strict"
import { test } from "node:test"
import { addressOf, bottomPlaces, countsOf, defaultPlace, groupsIn, readAddress, sentences, settledOf, thingsNamed, walkOf } from "./book.ts"
import type { LoadedShapes } from "./shape.ts"

const thing = (id: string, more: Partial<LoadedShapes> = {}): LoadedShapes => {
    const [folder = "", name = ""] = id.split("/")
    return { id, kind: folder.slice(0, -1) as LoadedShapes["kind"], name, folder: name, app: "web", title: name, area: "demo", at: null, layout: [], shapes: [], considered: [], review: null, status: "none", states: {}, ...more }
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
    assert.deepEqual(readAddress("blocks/Alpha/empty"), { place: null, thing: "blocks/Alpha", shape: "empty" })
    assert.deepEqual(readAddress("blocks/Alpha/confirm/open"), { place: null, thing: "blocks/Alpha", shape: "confirm/open" })
    assert.deepEqual(readAddress("status/nothing"), { place: null, thing: null, shape: null })
    for (const address of ["blocks", "status/stale", "area/alpha"]) assert.equal(addressOf(readAddress(address).place ?? { type: "area", area: "" }), address)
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

test("the closed findings are those no longer open", () => {
    const open = { shape: "s", law: null, fix: null, says: "still", verdict: "open" as const, why: null }
    const fixed = { ...open, says: "done", verdict: "fixed" as const }
    assert.deepEqual(settledOf({ by: "a", at: null, seen: ["s"], findings: [open, fixed], ask: null }), [fixed])
    assert.deepEqual(settledOf({ by: "a", at: null, seen: ["s"], findings: null, ask: null }), [])
    assert.deepEqual(settledOf(null), [])
})

test("words put together end each sentence once", () => {
    assert.equal(sentences(["Open room", "It is drawn.", null, "", "rule.yaml"]), "Open room. It is drawn. rule.yaml")
    assert.equal(sentences(["Why?", "a"]), "Why? a")
})

test("a name of the sheet means the thing of that name, else each one whose folder is called so", () => {
    const things = [thing("pages/apps.web.src.features.pages.Gone"), thing("pages/apps.site.src.features.pages.Gone"), thing("pages/Home")]
    assert.deepEqual(["Gone", "Home", "one"].map((name) => thingsNamed(things, name).length), [2, 1, 0])
    assert.equal(thingsNamed([...things, thing("blocks/Gone")], "Gone").length, 1)
})
