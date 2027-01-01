import assert from "node:assert/strict"
import test from "node:test"
import { turnsOf } from "./turns.js"

void test("no more than its number goes at once, whoever asked first goes first, and a turn given back goes on", async () => {
    const take = turnsOf(2)
    const went: string[] = []
    const ask = async (name: string): Promise<() => void> => {
        const give = await take()
        went.push(name)
        return give
    }
    const settled = (): Promise<unknown> => new Promise((resolve) => { setImmediate(resolve) })
    const [first, second, third, fourth] = ["a", "b", "c", "d"].map(ask)
    await settled()
    assert.deepEqual(went, ["a", "b"])
    ;(await second)?.()
    await settled()
    assert.deepEqual(went, ["a", "b", "c"])
    ;(await first)?.()
    ;(await third)?.()
    ;(await fourth)?.()
    assert.equal(went.at(-1), "d")
    await Promise.all([take(), take()])
})
