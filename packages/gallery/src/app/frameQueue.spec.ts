// Frames draw few at once, the nearest first, and only so many live.
import assert from "node:assert/strict"
import { test } from "node:test"
import { frameQueue, fromMiddle, liveSet } from "./frameQueue.ts"

const settle = (): Promise<void> => new Promise((done) => setImmediate(done))

test("the nearest frames take their turn first, and a turn given back goes to the next", async () => {
    const queue = frameQueue(() => 2)
    const started: number[] = []
    const releases = [3, 1, 2].map((distance) => queue.ask({ distance: () => distance, start: () => started.push(distance) }))
    await settle()
    assert.deepEqual(started, [1, 2])
    releases[1]?.()
    await settle()
    assert.deepEqual(started, [1, 2, 3])
    assert.equal(queue.drawing(), 2)
})

test("an ask taken back before its turn never starts, and nothing starts while the queue is held", async () => {
    const queue = frameQueue(() => 1)
    const started: number[] = []
    queue.hold(60_000)
    const first = queue.ask({ distance: () => 1, start: () => started.push(1) })
    const second = queue.ask({ distance: () => 2, start: () => started.push(2) })
    await settle()
    assert.deepEqual(started, [])
    queue.hold(0)
    await settle()
    second()
    first()
    await settle()
    assert.deepEqual(started, [1])
})

test("only the places nearest the middle live, and a live one stays a while further out", async () => {
    assert.deepEqual([fromMiddle({ top: 0, bottom: 800 }, 800), fromMiddle({ top: 500, bottom: 600 }, 800)], [0, 100])
    const tops = [900, 0, 300, 4000]
    const live = new Set<number>()
    const set = liveSet(() => 2, () => 800)
    tops.forEach((_, index) => set.join({ place: () => ({ top: tops[index] ?? 0, bottom: (tops[index] ?? 0) + 100 }), set: (isLive) => (isLive ? live.add(index) : live.delete(index)) }))
    await settle()
    assert.deepEqual([...live].sort(), [1, 2])
    tops[1] = -1500
    set.refresh()
    assert.deepEqual([...live].sort(), [0, 2], "the place far above gives its turn to the nearer one")
    tops[0] = 2000
    set.refresh()
    assert.equal(live.has(0), true, "within two screens it stays")
    tops[0] = 3000
    set.refresh()
    assert.equal(live.has(0), false)
})
