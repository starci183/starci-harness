import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { runInNewContext } from "node:vm"
import { asTransient, isTransient, systemCodeOf } from "./errors.ts"

/** An error whose `Error` is not the one of this file: what this package sees of Node's own errors inside a test runner that gives each file a world of its own. */
const foreign = (code: string): Error => runInNewContext(`Object.assign(new Error("no such file"), { code: ${JSON.stringify(code)} })`) as Error

describe("errors of another realm", () => {
    it("are told by the code they carry", () => {
        const error = foreign("ENOENT")
        assert.equal(error instanceof Error, false)
        assert.equal(systemCodeOf(error), "ENOENT")
        assert.equal(systemCodeOf(new Error("plain")), null)
        assert.equal(systemCodeOf("ENOENT"), null)
        assert.equal(systemCodeOf(null), null)
    })

    it("can be marked as being for a moment", () => {
        assert.equal(isTransient(foreign("ECONNRESET")), false)
        assert.equal(isTransient(asTransient(foreign("ECONNRESET"))), true)
        assert.equal(isTransient(undefined), false)
    })
})
