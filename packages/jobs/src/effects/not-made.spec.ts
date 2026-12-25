import assert from "node:assert/strict"
import { test } from "node:test"
import { isNotMade } from "./not-made.ts"

const failure = (fields: object, cause?: unknown): Error => Object.assign(new Error("failed", { cause }), fields)

test("a connection that was never opened and an answer that refuses prove that the act was not made", () => {
    for (const fields of [
        { code: "ECONNREFUSED" }, { code: "ENOTFOUND" }, { code: "UND_ERR_CONNECT_TIMEOUT" }, { code: "ETIMEDOUT", syscall: "connect" },
        { status: 400 }, { statusCode: 429 }, { response: { status: 403 } }, { responseCode: 550 }, { notMade: true },
    ]) assert.equal(isNotMade(failure(fields)), true, JSON.stringify(fields))
    assert.equal(isNotMade(failure({}, failure({ code: "ECONNREFUSED" }))), true, "as fetch wraps it")
})

test("nothing else proves it: the request may have been taken", () => {
    for (const fields of [{}, { code: "ECONNRESET" }, { code: "ETIMEDOUT" }, { status: 500 }, { status: 503 }, { responseCode: 550, accepted: ["a@example.com"] }, { status: 408 }, { statusCode: 409 }, { response: { status: 409 } }, { response: { status: 408 } }, { notMade: "yes" }])
        assert.equal(isNotMade(failure(fields)), false, JSON.stringify(fields))
    for (const cause of [undefined, null, "refused", new DOMException("late", "TimeoutError")]) assert.equal(isNotMade(cause), false)
})

test("an answer that does not decide is not covered by the status of the error around it", () => {
    assert.equal(isNotMade(failure({ status: 422 }, failure({ response: { status: 409 } }))), false)
    assert.equal(isNotMade(failure({ status: 422 }, failure({ statusCode: 403 }))), true)
})

test("the word of the owner counts before the error, and a chain of causes has an end", () => {
    assert.equal(isNotMade(failure({ notMade: false }, failure({ status: 400 }))), false)
    assert.equal(isNotMade(failure({ notMade: true }, failure({ code: "ECONNRESET" }))), true)
    const round = failure({})
    round.cause = round
    assert.equal(isNotMade(round), false)
})
