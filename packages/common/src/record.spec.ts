import assert from "node:assert/strict"
import { test } from "node:test"
import { isPlainRecord, isRecord } from "./index.ts"
import type { EmptyOptions } from "./index.ts"

test("isRecord admits every non-null object, arrays included", () => {
    assert.equal(isRecord({ status: 200 }), true)
    assert.equal(isRecord([]), true)
    assert.equal(isRecord(null), false)
    assert.equal(isRecord(undefined), false)
    assert.equal(isRecord("response"), false)
    assert.equal(isRecord(200), false)
})

test("isPlainRecord admits a non-null object that is no array", () => {
    assert.equal(isPlainRecord({ status: 200 }), true)
    assert.equal(isPlainRecord([]), false)
    assert.equal(isPlainRecord(null), false)
    assert.equal(isPlainRecord("response"), false)
})

test("EmptyOptions keeps the configurable module's isGlobal extra assignable", () => {
    type Register = EmptyOptions & { isGlobal?: boolean }
    const global: Register = { isGlobal: true }
    const plain: Register = {}
    // the index signature of Record<string, never> turns the extra into never, which is why it is not the empty options type
    // @ts-expect-error isGlobal is never under Record<string, never>
    const broken: Record<string, never> & { isGlobal?: boolean } = { isGlobal: true }
    assert.equal(global.isGlobal, true)
    assert.equal(plain.isGlobal, undefined)
    assert.ok(broken)
})
