import assert from "node:assert/strict"
import { test } from "node:test"
import type { EntityManager } from "typeorm"
import { insideFence, managerInFence } from "./fence.scope.ts"

const [own, tx] = [{ name: "own" }, { name: "tx" }] as unknown as readonly [EntityManager, EntityManager]

test("a write of the job goes into the transaction that holds its fence, one of another job does not", async () => {
    assert.equal(managerInFence("a", own), own)
    await insideFence({ jobId: "a", tx }, () => {
        assert.equal(managerInFence("a", own), tx)
        assert.equal(managerInFence("b", own), own)
        return Promise.resolve()
    })
    assert.equal(managerInFence("a", own), own)
})

test("a write the work did not wait for goes on its own once the transaction is over, also when the work failed", async () => {
    for (const fails of [false, true]) {
        const late: { done?: Promise<EntityManager> } = {}
        await insideFence({ jobId: "a", tx }, async () => {
            late.done = new Promise((resolve) => { setTimeout(() => { resolve(managerInFence("a", own)) }, 5) })
            await Promise.resolve()
            if (fails) throw new Error("broken")
        }).catch(() => undefined)
        assert.equal(await late.done, own)
    }
})
