import assert from "node:assert/strict"
import { test } from "node:test"
import { startProcess } from "./index.ts"

/** One argument longer than Windows (32 767 characters) and Linux (128 KiB) accept, so the system refuses the start itself. */
const tooLong = "x".repeat(200_000)

test("a start the system refuses ends with one error and one close and names no argument", { timeout: 5_000 }, async () => {
    const child = startProcess(process.execPath, ["-e", "", tooLong], { env: {} })
    const heard: string[] = []
    child.on("error", (error) => heard.push(error.message))
    await new Promise<void>((resolve) => { child.on("close", () => { resolve(); }) })
    assert.equal(heard.length, 1)
    assert.match(heard[0] ?? "", /ENAMETOOLONG|E2BIG/)
    assert.doesNotMatch(heard[0] ?? "", /xxx/)
})

test("a refused start without an error listener still closes", { timeout: 5_000 }, async () => {
    const child = startProcess(process.execPath, ["-e", "", tooLong], { env: {} })
    await new Promise<void>((resolve) => { child.on("close", () => { resolve(); }) })
    assert.equal(child.pid, undefined)
})
