// What of a wait without words counts as drawn.
import assert from "node:assert/strict"
import { test } from "node:test"
import { hasMark } from "./box.ts"

const mark = (size: number, isSeen = true, more: object = {}): object => ({ getBoundingClientRect: () => ({ width: size, height: size }), checkVisibility: () => isSeen, ...more })
const place = (...marks: object[]): Element => ({ querySelectorAll: () => marks }) as unknown as Element

test("a spinner or a loaded logo is something; nothing, a hidden mark, a speck or a broken picture is not", () => {
    assert.deepEqual([place(mark(24)), place(mark(1), mark(48, true, { naturalWidth: 300 }))].map(hasMark), [true, true])
    assert.deepEqual([place(), place(mark(24, false)), place(mark(1)), place(mark(48, true, { naturalWidth: 0 }))].map(hasMark), [false, false, false, false])
})
