import assert from "node:assert/strict"
import { test } from "node:test"
import { JOBS_ERROR_CODES, JOBS_MESSAGES, QUEUE_ERROR_CODES } from "./index.ts"

const placeholders = (text: string): readonly string[] => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map(([, name]) => name ?? "").sort()

test("every code has a text in both languages, with the same facts in it", () => {
    const keys = [...Object.values(JOBS_ERROR_CODES), ...Object.values(QUEUE_ERROR_CODES)].map((code) => `errors.${code}` as const)
    assert.deepEqual(Object.keys(JOBS_MESSAGES.vi).sort(), [...keys].sort())
    for (const key of keys) assert.deepEqual(placeholders(JOBS_MESSAGES.en[key]), placeholders(JOBS_MESSAGES.vi[key]), key)
})
