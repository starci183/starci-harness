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
    assert.deepEqual(peakProbe().finish(), { peak: undefined, samples: 0, processes: 0 })
})

void test("a coordinator and its command share one observer and only simultaneous RSS enters the tree peak", () => {
    let stopped = 0
    let starts = 0
    let emit: Parameters<Parameters<typeof sampleSource>[0]>[2] = () => assert.fail("missing observer")
    const source = sampleSource((signal, _interval, observe) => {
        starts++
        emit = observe
        return new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => { stopped++; resolve() })
        })
    })
    const parent = peakProbe(250, source)
    const child = peakProbe(250, source)
    const pid = process.pid
    const row = (id: number, ppid: number, workingSetMb: number, sampler = false) => ({ pid: id, ppid, workingSetMb, startedMs: 1, sampler })
    parent.start(pid)
    child.start(pid + 1)
    emit([row(pid, 0, 5000), row(pid + 1, pid, 4000), row(pid + 2, pid, 8000, true), row(pid + 3, pid + 2, 7000)])
    emit([row(pid, 0, 6000), row(pid + 1, pid, 1000)])
    assert.equal(starts, 1)
    assert.equal(child.finish().peak, 4000)
    assert.equal(stopped, 0)
    assert.deepEqual(parent.finish(), { rootPeak: 6000, peak: 9000, samples: 2, processes: 2 })
    assert.equal(stopped, 1)
})
