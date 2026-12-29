import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { JOBS_TEST_ERROR_CODES, JobsTestError } from "./testing.errors.ts"
import { idsToPromote, isTickId, keysUnder, lossOf, scoreUpTo, targetOf } from "./testing.policy.ts"
import type { BrokerLoss } from "./testing.contracts.ts"

const broker = { redisUrl: "redis://127.0.0.1:6379/3", prefix: "queue:app" }
const refuses = (code: string) => (error: unknown): boolean => error instanceof JobsTestError && error.code === code

describe("targetOf", () => {
    it("reads host, port, database, credentials and TLS", () => {
        assert.deepEqual(targetOf(broker), { host: "127.0.0.1", port: 6379, db: 3, tls: false })
        assert.deepEqual(targetOf({ redisUrl: "rediss://app:p%40ss@cache", prefix: "queue" }), { host: "cache", port: 6379, db: 0, tls: true, username: "app", password: "p@ss" })
        assert.deepEqual(targetOf({ redisUrl: "redis://[::1]:7000/", prefix: "queue" }), { host: "::1", port: 7000, db: 0, tls: false })
    })

    it("refuses what is no address, and an empty prefix", () => {
        for (const redisUrl of ["", "cache:6379", "http://cache", "redis://cache/one", "redis://cache/1/2", "redis://cache/1?db=2", "redis:///1"]) {
            assert.throws(() => targetOf({ redisUrl, prefix: "queue" }), refuses(JOBS_TEST_ERROR_CODES.AddressInvalid), redisUrl)
        }
        assert.throws(() => targetOf({ redisUrl: broker.redisUrl, prefix: "  " }), refuses(JOBS_TEST_ERROR_CODES.AddressInvalid))
    })
})

describe("lossOf", () => {
    it("takes the prefix of the broker or the database of its address", () => {
        assert.equal(lossOf(broker, { prefix: "queue:app" }).match, "queue:app:*")
        const whole = lossOf(broker, { database: 3 })
        assert.deepEqual([whole.target.db, whole.match], [3, undefined])
    })

    it("refuses a missing or wrong name", () => {
        const wrong = [undefined, null, {}, { prefix: "queue" }, { prefix: "" }, { prefix: "queue:app:" }, { database: 0 }, { database: "3" }, { prefix: "queue:app", database: 3 }]
        for (const loss of wrong) assert.throws(() => lossOf(broker, loss as BrokerLoss), refuses(JOBS_TEST_ERROR_CODES.LossRefused), JSON.stringify(loss))
    })

    it("takes every wildcard of a prefix literally", () => {
        assert.equal(keysUnder("a*b?c[d]e\\"), "a\\*b\\?c\\[d\\]e\\\\:*")
    })
})

describe("what is promoted", () => {
    it("knows both forms of a tick id", () => {
        assert.deepEqual(["repeat:s:1", "repeat%3As%3A1", "repeated", "0f.r1"].map(isTickId), [true, true, false, false])
    })

    it("takes the past ticks and the due deliveries, each once", () => {
        const delayed = ["repeat:s:1", "repeat%3At%3A2", "old", "current", "repeat:u:9"]
        assert.deepEqual(idsToPromote(["repeat:s:1", "repeat%3At%3A2", "old"], delayed, new Set(["current", "repeat:s:1", "gone"])), ["repeat:s:1", "repeat%3At%3A2", "current"])
    })

    it("scores a moment as the broker does, its last counter included", () => {
        assert.equal(scoreUpTo(new Date(2)), 2 * 4096 + 4095)
    })
})
