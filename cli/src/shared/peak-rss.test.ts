import assert from "node:assert/strict"
import test from "node:test"
import { peakProbe, sampleSource, treeSample } from "./peak-rss.js"

void test("tree RSS sums concurrent descendants including native grandchildren and rejects older PID links", () => {
    const row = (pid: number, ppid: number, workingSetMb: number, startedMs = pid) => ({ pid, ppid, workingSetMb, startedMs })
    const root = row(1, 0, 10)
    const first = treeSample(1, [row(3, 2, 100), row(2, 1, 20), root, row(4, 1, 15), row(7, 0, 500), row(8, 2, 500, 1)])
    const second = treeSample(1, [root, row(2, 1, 80)])
    assert.deepEqual(first, { mb: 145, processes: 4, started: 1 })
    assert.equal(second?.mb, 90)
    assert.equal(treeSample(1, []), undefined)
    assert.deepEqual(peakProbe(5000).finish(), { peak: undefined, samples: 0, processes: 0 })
})

const row = (id: number, ppid: number, workingSetMb: number, sampler = false) => ({ pid: id, ppid, workingSetMb, startedMs: 1, sampler })
const settled = () => new Promise((resolve) => { setImmediate(resolve) })

void test("a coordinator and its command share one reading and only simultaneous RSS enters the tree peak", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
    const pid = process.pid
    let reads = 0
    let table = [row(pid, 0, 5000), row(pid + 1, pid, 4000), row(pid + 2, pid, 8000, true), row(pid + 3, pid + 2, 7000)]
    const source = sampleSource(() => {
        reads += 1
        return Promise.resolve(table)
    })
    const parent = peakProbe(5000, source)
    const child = peakProbe(5000, source)
    parent.start(pid)
    await settled()
    child.start(pid + 1)
    await settled()
    assert.equal(reads, 2, "each start is read at once")
    table = [row(pid, 0, 6000), row(pid + 1, pid, 1000)]
    t.mock.timers.tick(5000)
    await settled()
    assert.equal(child.finish().peak, 4000)
    const before = reads
    t.mock.timers.tick(5000)
    await settled()
    assert.equal(reads, before + 1, "one reading an interval, however many observe")
    const { samples, ...found } = parent.finish()
    assert.deepEqual(found, { rootPeak: 6000, peak: 9000, processes: 2 })
    assert.equal(samples, reads)
    t.mock.timers.tick(60_000)
    await settled()
    assert.equal(reads, before + 1, "nobody observes, nothing reads")
})

void test("a command that ends before the first interval is over is read three times, and a reading that fails is left out", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] })
    let fails = false
    const probe = peakProbe(5000, sampleSource(() => (fails ? Promise.reject(new Error("no table")) : Promise.resolve([row(7, 1, 300)]))))
    probe.start(7)
    await settled()
    t.mock.timers.tick(1000)
    await settled()
    fails = true
    t.mock.timers.tick(500)
    await settled()
    fails = false
    t.mock.timers.tick(1000)
    await settled()
    assert.deepEqual(probe.finish(), { peak: 300, samples: 3, processes: 1 })
})
