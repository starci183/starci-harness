import assert from "node:assert/strict"
import { it } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { runInNewContext } from "node:vm"
import { Logger } from "@nestjs/common"
import { codeOf, isQuiet, NEST_LOGGER, quietly, QuietLog, textOf } from "./host.ts"

it("one event is one line a minute, whatever the logger does", () => {
    const lines: string[] = []
    let now = 0
    const log = new QuietLog({ info: () => undefined, warn: (event) => { lines.push(event) } }, () => now)
    log.warn("a")
    log.warn("a")
    log.warn("b")
    now = 60_000
    log.warn("a")
    assert.deepEqual(lines, ["a", "b", "a"])
    const broken = new QuietLog({ info: () => undefined, warn: () => { throw new Error("full disk") } }, () => 0)
    broken.guard("x", () => { throw new Error("ill") })
})

it("what is quiet is so only inside", () => {
    assert.equal(quietly(() => isQuiet()), true)
    assert.equal(isQuiet(), false)
})

it("an app without a logger of its own gets that of Nest", (t) => {
    const said = [t.mock.method(Logger.prototype, "log", () => undefined), t.mock.method(Logger.prototype, "warn", () => undefined)]
    NEST_LOGGER.info("a")
    NEST_LOGGER.warn("b", { n: 1 })
    assert.deepEqual(said.map(({ mock }) => mock.calls[0]?.arguments), [["a"], ["b {\"n\":1}"]])
    assert.equal(textOf("plain"), "unknown failure")
})

it("an error of another realm still says what failed", () => {
    // what a test runner with a world of its own, or a worker, hands over: an Error that is not this realm's Error
    const foreign: unknown = runInNewContext("Object.assign(new Error('listen EACCES'), { code: 'EACCES' })")
    assert.equal(textOf(foreign), "Error: listen EACCES")
    assert.equal(codeOf(foreign), "EACCES")
    for (const without of [new Error("x"), "plain", undefined, { code: "not a code" }]) assert.equal(codeOf(without), "unknown")
})

it("a call that timed out or was aborted still says so", async () => {
    // the reasons of an AbortSignal are DOMExceptions: errors, with a tag of their own
    const expired = AbortSignal.timeout(1)
    await sleep(20)
    assert.match(textOf(expired.reason), /^TimeoutError: /u)
    assert.match(textOf(AbortSignal.abort().reason), /^AbortError: /u)
})
