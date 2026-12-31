// The selector words of a sample's actions.
import assert from "node:assert/strict"
import { test } from "node:test"
import { fixedDate, forced, memoryOf } from "./quiet.ts"
import { pseudoOf, roleOf, splitTop, withNth } from "./selector.ts"
import { masksPage, withMargin } from "./box.ts"

test("a selector splits only outside quotes and brackets", () => {
    assert.deepEqual(splitTop('a:has-text("x, y"), b[data-x="1,2"]', ","), ['a:has-text("x, y")', 'b[data-x="1,2"]'])
    assert.deepEqual(withNth("button >> nth=-1"), { selector: "button", nth: -1 })
    assert.deepEqual(withNth("button"), { selector: "button", nth: null })
})

test("the words css does not know are read off a selector", () => {
    assert.deepEqual(pseudoOf('[role=dialog] button:has-text("Lưu")'), { head: "[role=dialog] button", tail: "", kind: "has-text", text: "Lưu" })
    assert.deepEqual(pseudoOf("li :visible a"), { head: "li *", tail: " a", kind: "visible", text: "" })
    assert.equal(pseudoOf("li > a"), null)
    assert.deepEqual(roleOf('button[name="Lưu"]'), { role: "button", name: "Lưu" })
    assert.equal(String(roleOf("menuitem[name=/kết/i]").name), "/kết/i")
})

test("a frame's clock stands at the instant its data names, and it asks for light and no motion", () => {
    const Fixed = fixedDate(Date, 1000)
    assert.equal(new Fixed().getTime(), 1000)
    assert.equal(Fixed.now(), 1000)
    assert.equal(new Fixed(5).getTime(), 5)
    assert.deepEqual([forced("(prefers-reduced-motion: reduce)"), forced("(prefers-color-scheme: dark)"), forced("(min-width: 1px)")], [true, false, null])
})

test("a frame starts with what its data says the browser remembers", () => {
    const memory = memoryOf({ words: "vi", chosen: { id: "p-an" } })
    assert.deepEqual([memory.getItem("words"), memory.getItem("chosen"), memory.getItem("other"), memory.length], ["vi", '{"id":"p-an"}', null, 2])
    memory.removeItem("words")
    memory.setItem("other", "1")
    assert.deepEqual([memory.key(0), memory.key(1), memory.getItem("words")], ["chosen", "other", null])
})

test("a shape that takes the whole window masks its page, a block keeps a margin inside the window", () => {
    assert.deepEqual([masksPage({ kind: "block", select: "body" }), masksPage({ kind: "layout", select: "body" }), masksPage({ kind: "page", select: "body" }), masksPage({ kind: "block", select: null })], [true, true, false, false])
    assert.deepEqual(withMargin({ x: 10, y: 30, width: 380, height: 20 }, 390), { x: 0, y: 6, width: 390, height: 68 })
})
