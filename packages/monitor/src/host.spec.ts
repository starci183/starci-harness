import assert from "node:assert/strict"
import { it } from "node:test"
import { Logger } from "@nestjs/common"
import { isQuiet, NEST_LOGGER, quietly, QuietLog, textOf } from "./host.ts"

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
