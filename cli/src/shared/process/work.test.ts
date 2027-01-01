import assert from "node:assert/strict"
import test from "node:test"
import { treeOf, workMeter } from "./work.js"

const row = (pid: number, ppid: number, cpuMs: number | null = 0, startedMs = pid) => ({ pid, ppid, cpuMs, startedMs })

void test("the tree of a process holds its grandchildren, and no process that started before its parent", () => {
    const rows = [row(3, 2), row(2, 1), row(1, 0), row(4, 1), row(7, 0), row(8, 2, 0, 1)]
    assert.deepEqual(treeOf(1, rows).map((each) => each.pid).toSorted((a, b) => a - b), [1, 2, 3, 4])
    assert.deepEqual(treeOf(9, rows), [])
})

void test("the work of a tree grows with its processor time and with every process it starts, and a reading that fails says nothing", async () => {
    const tables = [[row(1, 0, 500), row(7, 0, 9000)], [row(1, 0, 500), row(2, 1, 10)], undefined, [row(1, 0, 750)], [row(1, 0, 750), row(2, 1, 5, 9)], [row(1, 0, null)]]
    const left = [...tables]
    const meter = workMeter(1, () => Promise.resolve(left.shift()))
    const read: (number | undefined)[] = []
    while (left.length > 0) read.push(await meter())
    assert.deepEqual(read, [500, 600, undefined, 850, 950, 950])
    assert.equal(await workMeter(1, () => Promise.reject(new Error("no table")))(), undefined)
})
