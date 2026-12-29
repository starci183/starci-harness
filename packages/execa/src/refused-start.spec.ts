import assert from "node:assert/strict"
import { test } from "node:test"
import { runInNewContext } from "node:vm"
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

test("a refused start is reported where the global Error is not the one of Node, as under jest", { timeout: 5_000 }, async () => {
    const own = globalThis.Error
    // Jest runs a suite in a realm of its own: the error of the system comes from Node's realm and is no instance of the Error seen there.
    globalThis.Error = runInNewContext("Error") as ErrorConstructor
    try {
        const child = startProcess(process.execPath, ["-e", "", tooLong], { env: {} })
        const heard: unknown[] = []
        child.on("error", (error) => heard.push(error))
        await new Promise<void>((resolve) => { child.on("close", () => { resolve(); }) })
        assert.equal(heard.length, 1)
        assert.equal(heard[0] instanceof Error, false)
    } finally {
        globalThis.Error = own
    }
})
