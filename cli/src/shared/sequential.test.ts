import assert from "node:assert/strict"
import { setImmediate as turn } from "node:timers/promises"
import test from "node:test"
import { atOnce } from "./sequential.js"

void test("questions run side by side up to the width, and the answers keep the order of the items", async () => {
    let open = 0
    let most = 0
    const answers = await atOnce([5, 1, 4, 2, 3], async (item, index) => {
        open += 1
        most = Math.max(most, open)
        for (let left = item; left > 0; left -= 1) await turn()
        open -= 1
        return `${String(index)}:${String(item)}`
    }, 3)
    assert.deepEqual(answers, ["0:5", "1:1", "2:4", "3:2", "4:3"])
    assert.equal(most, 3)
    assert.deepEqual(await atOnce([], () => Promise.reject(new Error("never asked"))), [])
})

void test("a failure starts no later item and the first item that failed is the one that is thrown", async () => {
    const started: number[] = []
    const failing = atOnce([4, 1, 0, 0, 0], async (item, index) => {
        started.push(index)
        for (let left = item; left > 0; left -= 1) await turn()
        throw new Error(`item ${String(index)}`)
    }, 2)
    await assert.rejects(failing, /item 0/u)
    assert.deepEqual(started, [0, 1])
})
