import assert from "node:assert/strict"
import { it } from "node:test"
import { parentOf } from "./parent.ts"

it("a request and the job it wrote make the same trace of the same id", () => {
    const hex = "4bf92f3577b34da6a3ce929d0e0e4736"
    assert.equal(parentOf(hex), `00-${hex}-${hex.slice(0, 16)}-01`)
    assert.equal(parentOf("4BF92F35-77B3-4DA6-A3CE-929D0E0E4736").split("-")[1], hex)
    assert.equal(parentOf("req-1"), parentOf("req-1"))
    assert.notEqual(parentOf("req-1"), parentOf("req-2"))
    assert.match(parentOf("req-1"), /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/u)
})

it("an id of zeros becomes a trace the standard allows", () => {
    assert.equal(parentOf("0".repeat(32)), `00-${"0".repeat(31)}1-0000000000000001-01`)
})
