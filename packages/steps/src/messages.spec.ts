import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { STEPS_ERROR_CODES, STEPS_ERROR_KINDS } from "./errors.ts"
import { STEPS_MESSAGES } from "./messages.ts"

describe("STEPS_MESSAGES", () => {
    it("has the same keys and the same places in both languages", () => {
        const { vi, en } = STEPS_MESSAGES
        const places = (text = ""): readonly string[] => [...text.matchAll(/\{\{\w+\}\}/gu)].map(([place]) => place).sort()

        assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort())
        for (const key of Object.keys(vi)) assert.deepEqual(places(vi[key]), places(en[key]), key)
    })

    it("says of every code what is wrong and what to do", () => {
        for (const code of Object.values(STEPS_ERROR_CODES)) {
            assert.ok(STEPS_MESSAGES.vi[`errors.${code}`])
            assert.ok(STEPS_MESSAGES.vi[`todo.${code}`])
            assert.ok(STEPS_ERROR_KINDS[code])
        }
    })
})
