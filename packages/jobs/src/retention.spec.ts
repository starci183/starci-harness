import assert from "node:assert/strict"
import { test } from "node:test"
import { databaseRetention, DEFAULT_RETENTION, retentionOf } from "./retention.ts"

test("a queue has its own window or the default, and an inherited name is no queue", () => {
    assert.equal(retentionOf(DEFAULT_RETENTION, "platform.jobs.sweep").doneDays, 1)
    assert.equal(retentionOf(DEFAULT_RETENTION, "mail"), DEFAULT_RETENTION.default)
    assert.equal(retentionOf(DEFAULT_RETENTION, "constructor"), DEFAULT_RETENTION.default)
    assert.equal(databaseRetention(DEFAULT_RETENTION), '{"defaultDays":7,"days":{"platform.jobs.sweep":1}}')
})
