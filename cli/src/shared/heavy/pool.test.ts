// The pool every heavy command of the host shares: what it holds, who starts next, and what is refused. The clock is the spec's own.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { withCore } from "../state/store.js"
import { cgroupMemory, commitFloorHeld, thisProcess } from "./host.js"
import type { Machine } from "./host.js"
import { acquire, admission, deadlocked, headTurn, heavySlots, hostLoad, killHeavySlot, poolCapMb, poolRoom, recordChild, recordTaken, release, waitLine } from "./pool.js"
import type { Readings } from "./pool.js"
import type { HeavyRules } from "./rules.js"
import { ownStore, rulesOf, virtualHost } from "./virtual-host-fixture.js"
import type { VirtualHost } from "./virtual-host-fixture.js"

const store = ownStore("starci-pool-")
test.after(store.remove)

const GB = 1024
/** The wait after which a nested command was once refused, however well the queue moved. */
const OLD_LIMIT_SECONDS = 1800

const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

const hostOf = (rules: Partial<HeavyRules> = {}, over: Partial<Machine> = {}): VirtualHost => {
    const merged = rulesOf({ commitRampSeconds: 0, ...rules })
    return virtualHost({ rules: () => merged, ...over })
}
const rowsOn = (host: VirtualHost): ReturnType<typeof heavySlots> => heavySlots(host.machine.rules(), host.machine)

/** Writes a row as a CLI copy older than this pool did: with the columns it knew and no other. */
const olderRow = (row: { readonly id: string; readonly state: "running" | "waiting"; readonly weight: number | null; readonly pageMb: number | null; readonly parent?: string; readonly pid?: number; readonly kind?: string }): void => {
    heavySlots()
    withCore((db) => db.prepare("INSERT INTO heavy_slots (id, pid, kind, label, cwd, weight, page_mb, parent_id, state, at) VALUES (?, ?, ?, ?, '/older', ?, ?, ?, ?, ?)").run(row.id, row.pid ?? process.pid, row.kind ?? "tsc", row.id, row.weight, row.pageMb, row.parent ?? null, row.state, "2026-12-24T00:00:00.000Z"))
}

void test("the pool is the least of the limit, the machine and its cgroup, and the page file only where the host reports its commit", () => {
    const readings: Readings = { freeMb: 60 * GB, commitMb: 100 * GB, pageFileMb: 40 * GB, totalMb: 65_380, cgroup: null }
    assert.equal(poolCapMb(rulesOf(), readings), 64 * GB, "no limit set: what the machine was sold as, and no page file")
    assert.equal(poolCapMb(rulesOf({ ramLimitMb: 48 * GB, pageLimitMb: 32 * GB }), readings), 80 * GB)
    assert.equal(poolCapMb(rulesOf({ ramLimitMb: 48 * GB, pageLimitMb: 32 * GB }), { ...readings, pageFileMb: 8 * GB }), 56 * GB, "never more page file than the host has")
    assert.equal(poolCapMb(rulesOf({ ramLimitMb: 48 * GB, pageLimitMb: 32 * GB }), { ...readings, commitMb: null }), 48 * GB)
    assert.equal(poolCapMb(rulesOf({ ramLimitMb: 48 * GB }), { ...readings, commitMb: null, cgroup: { limitMb: 4096, roomMb: 3000 } }), 4096, "a pod has its own size, not its node's")
})

void test("the room is the pool less its bookings, the free memory with the page file, and the free commit over its floor, whichever is least", () => {
    const rules = rulesOf({ ramLimitMb: 48 * GB, pageLimitMb: 32 * GB, commitFloorMb: 8 * GB })
    const readings: Readings = { freeMb: 20 * GB, commitMb: 100 * GB, pageFileMb: 40 * GB, totalMb: 64 * GB, cgroup: null }
    const none = { used: 0, page: 0, recent: 0 }
    assert.deepEqual(poolRoom(rules, readings, none), { cap: 80 * GB, physical: 20 * GB, free: 52 * GB })
    assert.equal(poolRoom(rules, readings, { ...none, page: 30 * GB }).free, 22 * GB, "page file already booked")
    assert.equal(poolRoom(rules, readings, { ...none, used: 79 * GB }).free, GB)
    assert.equal(poolRoom(rules, { ...readings, commitMb: 10 * GB }, none).free, 2 * GB)
    assert.equal(poolRoom(rules, readings, { ...none, recent: 8 * GB }).free, 44 * GB, "just admitted: not in the readings yet")
    assert.equal(poolRoom(rules, { ...readings, commitMb: null, cgroup: { limitMb: 8 * GB, roomMb: 3 * GB } }, none).free, 3 * GB)
})

void test("one missing MiB holds a command, a floor holds even a lone one, and the reason names the numbers", () => {
    const room = { cap: 64 * GB, physical: 64 * GB, free: 4880 }
    const short = admission({}, { room, used: 64 * GB - 4880, running: 6, need: 4881, what: "next build" })
    assert.equal(short.admits, false)
    assert.equal(short.reason, "60656 of 65536 MiB in use; next build needs 4881 MiB")
    assert.equal(admission({}, { room, used: 64 * GB - 4880, running: 6, need: 4880 }).admits, true)
    const floored = admission({}, { room, used: 0, running: 0, need: 1, floors: ["free disk 4 GB is under diskFloorMb"], alone: true })
    assert.deepEqual([floored.admits, floored.free], [false, 0])
    assert.match(floored.reason, /diskFloorMb/u)
    assert.match(admission({}, { room, used: 0, running: 2, need: 1, cores: { used: 27, cap: 27 } }).reason, /27 of 27 cores in use/u)
    assert.match(admission({ maxHeavyCommands: 2 }, { room, used: 0, running: 2, need: 1 }).reason, /heavy command limit 2 reached/u)
})

void test("every waiting command that fits starts in the same pass, none waits for the poll of the one ahead of it", async () => {
    const host = hostOf({ pollSeconds: 60 })
    const all = [host.job("whole", { mb: 16 * GB, seconds: 30 }), ...Array.from({ length: 9 }, (_, at) => host.job(`small ${String(at)}`, { mb: 150, seconds: 10 }))]
    await host.sleep(61)
    assert.equal(host.started.length, 10, "all nine at their first poll after the pool emptied")
    await Promise.all(all)
    assert.equal(rowsOn(host).length, 0, "every row is released")
})

void test("four builds of 4 GiB run at once in 16 GiB and the fifth waits, saying why and who runs", async () => {
    const host = hostOf()
    await Promise.all(["A", "B", "C", "D", "E"].map((name) => host.job(name, { mb: 4 * GB })))
    assert.equal(host.mostMb(), 16 * GB)
    assert.deepEqual(host.started, ["A", "B", "C", "D", "E"])
    assert.match(must(host.said[0]), /^E waits for memory \(4096 of the 16384 MiB of the pool\): first in the queue; 16384 of 16384 MiB in use; E needs 4096 MiB; running: A \(4096 MiB, pid/u)
    assert.match(waitLine("x", 2, { cap: 16, need: 3, reason: "full" }, []), /2 ahead of it; full; running: none$/u)
})

void test("twenty parts of one check with room for two, each longer than the old limit of a wait, all finish", async () => {
    const host = hostOf({ pollSeconds: 60 })
    const parts = Array.from({ length: 20 }, (_, at) => `part ${String(at)}`)
    await host.job("check", { mb: 1 * GB, inside: () => Promise.all(parts.map((name) => host.job(name, { mb: 7 * GB, seconds: OLD_LIMIT_SECONDS + 60, parents: ["check"] }))) })
    assert.deepEqual(host.started, ["check", ...parts])
    assert.equal(host.mostMb(), 15 * GB)
    assert.ok(host.seconds() >= 10 * OLD_LIMIT_SECONDS)
})

void test("of parents that hold the pool while each waits for a child that cannot fit, the youngest child is refused and the rest finish", async () => {
    const host = hostOf()
    let up = 0
    const family = (name: string): Promise<void> => host.job(name, {
        mb: 7 * GB,
        inside: async () => {
            up += 1
            while (up < 2) await host.sleep(1)
            await host.job(`${name} child`, { mb: 4 * GB, parents: [name] })
        },
    })
    const ended = await Promise.allSettled([family("A"), family("B")])
    // B found both up and asked for its child at once; A saw it a second later, so its child is the youngest.
    assert.deepEqual(ended.map((one) => one.status), ["rejected", "fulfilled"])
    assert.match(String(ended.flatMap((one) => (one.status === "rejected" ? [String(one.reason)] : []))), /A child needs 4096 MiB and can never start: .*It gives way, being the youngest/u)
    assert.equal(rowsOn(host).length, 0)
})

void test("a deadlock is proven only when every running command waits and nothing that waits fits", () => {
    const running = [{ id: "a", weight: 7 }, { id: "b", weight: 7 }]
    const waiting = [{ parent: "a", weight: 4 }, { parent: "b", weight: 4 }]
    const parents = new Set(["a", "b"])
    assert.equal(deadlocked(running, waiting, parents, 16), true)
    assert.equal(deadlocked([...running, { id: "works", weight: 1 }], waiting, parents, 16), false, "one that waits for nothing can end")
    assert.equal(deadlocked(running, [{ parent: "a", weight: 2 }, ...waiting], parents, 16), false, "one of them fits")
})

void test("a command larger than the pool, or a child larger than what its parents leave, runs alone instead of being refused", async () => {
    const host = hostOf()
    await Promise.all([host.job("first", { mb: 4 * GB }), host.job("huge", { mb: 40 * GB }), host.sleep(1).then(() => host.job("late", { mb: GB }))])
    assert.ok(host.started.includes("huge"))
    await host.job("parent", { mb: 10 * GB, inside: () => host.job("child", { mb: 12 * GB, parents: ["parent"] }) })
    assert.deepEqual(host.started.slice(-2), ["parent", "child"])
})

void test("a head that running commands will make room for is passed for the backfill window, then holds the others back", async () => {
    const host = hostOf({ backfillSeconds: 100, pollSeconds: 5 })
    const all = [host.job("runs", { mb: 8 * GB, seconds: 300 })]
    await host.sleep(1)
    all.push(host.job("large", { mb: 12 * GB }))
    await host.sleep(50)
    all.push(host.job("in the window", { mb: 2 * GB, seconds: 10 }))
    await host.sleep(100)
    all.push(host.job("after it", { mb: 5 * GB, seconds: 10 }))
    await Promise.all(all)
    assert.deepEqual(host.started, ["runs", "in the window", "large", "after it"])
})

void test("a head that waits for memory outside the pool holds nobody, its own family's head included, and starts once it fits", async () => {
    let free = 20 * GB
    const host = hostOf({ backfillSeconds: 0 }, { totalMb: 64 * GB, freeMb: () => free })
    const big = host.job("big", { mb: 24 * GB })
    await host.sleep(5)
    await Promise.all([host.job("one", { mb: 3 * GB }), host.job("two", { mb: 3 * GB })])
    assert.deepEqual(host.started, ["one", "two"])
    free = 40 * GB
    await big
    const check = host.job("check", { mb: GB, inside: () => host.job("big child", { mb: 24 * GB, parents: ["check"] }) })
    free = 20 * GB
    await host.sleep(5)
    await host.job("three", { mb: 3 * GB })
    assert.equal(host.started.at(-1), "three")
    free = 40 * GB
    await check
})

void test("with nothing at work a head too large for the memory there is holds nobody back, not even in its drain window", async () => {
    // 2026-12-24 05:08 to 05:29: nothing ran, a head of 14 GiB could not fit in the 7.7 there were, and 13 commands that fit waited 21 minutes.
    let free = 7700
    const host = hostOf({ backfillSeconds: 0, outside: { passSeconds: 1, drainSeconds: 3000 } }, { totalMb: 64 * GB, freeMb: () => free })
    const big = host.job("big", { mb: 14 * GB })
    const check = host.job("check", { mb: 100, inside: () => host.job("big child", { mb: 14 * GB, parents: ["check"] }) })
    await host.sleep(100)
    for (const name of ["one", "two", "three"]) await host.job(name, { mb: 3 * GB, seconds: 5 })
    assert.ok(host.seconds() < 140, `all three were through after ${String(host.seconds())} s`)
    assert.deepEqual(host.started, ["check", "one", "two", "three"])
    free = 40 * GB
    await Promise.all([big, check])
})

void test("a command that takes far less than it booked promises no room to come: a large one waits for nothing and holds nobody", async () => {
    let free = 5 * GB
    const host = hostOf({}, { totalMb: 32 * GB, freeMb: () => free })
    const booked = host.job("booked", { mb: 4 * GB, seconds: 900 })
    await host.sleep(1)
    withCore((db) => db.prepare("UPDATE heavy_slots SET weight = ? WHERE id = 'booked'").run(12 * GB))
    const large = host.job("large", { mb: 10 * GB })
    await host.sleep(200)
    const small = host.job("small", { mb: GB, seconds: 10 })
    await host.sleep(20)
    assert.deepEqual(host.started, ["booked"], "nothing measured it yet: its 12 GiB would let the large one in")
    recordTaken("booked", 355)
    await host.sleep(20)
    assert.deepEqual(host.started, ["booked", "small"])
    free = 32 * GB
    await Promise.all([booked, small, large])
})

void test("small commands that take more than they book cannot keep a large one out for good", async () => {
    // 26 GiB free on an idle host, a head of 24. Each small one books 3 and takes 6, so while one runs the head looks as if no emptied pool could hold it.
    let taken = 0
    let supply = true
    const host = hostOf({ outside: { passSeconds: 60, drainSeconds: 60 }, backfillSeconds: 10 }, { totalMb: 64 * GB, freeMb: () => 26 * GB - taken })
    const stream = async (name: string): Promise<void> => {
        for (let at = 0; supply && at < 200; at += 1) {
            await host.job(`${name} ${String(at)}`, { mb: 3 * GB, inside: async () => { taken += 6 * GB; await host.sleep(20); taken -= 6 * GB } })
        }
    }
    const streams = [stream("a"), host.sleep(10).then(() => stream("b"))]
    await host.sleep(15)
    await host.job("big", { mb: 24 * GB })
    assert.ok(host.started.indexOf("big") > 3, "small ones passed while it could not fit")
    assert.ok(host.seconds() < 1000, `it started after ${String(host.seconds())} s`)
    supply = false
    await Promise.all(streams)
})

void test("the page bookings of parents that only wait do not hold what they wait for, and count again beside a command that works", async () => {
    // Nothing of RAM is free: all there is is a page file of 5 GiB. Both parents book 1 of it and wait, each for a child of 4.
    const page = { freeMb: () => 0, pageFileMb: () => 20 * GB, commitMb: () => 32 * GB }
    const host = hostOf({ pageLimitMb: 5 * GB, commitFloorMb: 8 * GB }, page)
    let up = 0
    const family = (name: string): Promise<void> => host.job(name, { mb: GB, inside: async () => {
        up += 1
        while (up < 2) await host.sleep(1)
        await host.job(`${name} child`, { mb: 4 * GB, parents: [name] })
    } })
    await Promise.all([family("A"), family("B")])
    assert.equal(host.started.length, 4)
    const beside = hostOf({ pageLimitMb: 5 * GB, commitFloorMb: 8 * GB }, page)
    const worker = beside.job("worker", { mb: 3 * GB, seconds: 100 })
    await beside.sleep(1)
    const child = beside.job("P", { mb: GB, inside: () => beside.job("P child", { mb: 4 * GB, parents: ["P"] }) })
    await beside.sleep(50)
    assert.deepEqual(beside.started, ["worker", "P"], "the worker's booking counts: it will give memory back")
    await Promise.all([worker, child])
})

void test("the commit floor counts what was just admitted, before its pages show in the reading", async () => {
    assert.deepEqual(commitFloorHeld(null, 8192, 2048), [], "a host that reports no commit has no floor of it")
    assert.deepEqual(commitFloorHeld(20 * GB, 8192, 2048), [])
    assert.match(must(commitFloorHeld(12 * GB, 8192, 2048, 4 * GB)[0]), /free commit 12 GB, 4 GB promised to commands just admitted, less the 2 GB this command plans, leaves 6 GB: under commitFloorMb 8 GB/u)
    const host = hostOf({ commitFloorMb: 8 * GB, commitRampSeconds: 60 }, { commitMb: () => 12 * GB })
    const all = ["one", "two"].map((name) => host.job(name, { mb: 3 * GB, seconds: 300 }))
    await host.sleep(50)
    assert.deepEqual(host.started, ["one"])
    await host.sleep(20)
    assert.deepEqual(host.started, ["one", "two"], "the ramp is over: the reading shows what the first one took")
    await Promise.all(all)
})

void test("a floor holds a start until it is over, the rules are read again at every poll, and one held by its own disk holds nobody else", async () => {
    let floorMb = 999_999
    const base = rulesOf({ commitRampSeconds: 0 })
    const host = virtualHost({ rules: () => ({ ...base, diskFloorMb: floorMb }), floors: (cwd, rules) => (rules.diskFloorMb > 1 && cwd === process.cwd() ? [`free disk 1 GB is under diskFloorMb ${String(rules.diskFloorMb)}`] : []) })
    const held = host.job("held", { mb: GB })
    await host.sleep(10)
    assert.deepEqual(host.started, [])
    assert.match(must(host.said[0]), /diskFloorMb 999999/u)
    await acquire(host.machine, { id: "elsewhere", projectId: null, kind: "build", label: "elsewhere", cwd: "/another/drive", mb: GB, cores: 1, parents: [] }, thisProcess(), { say: () => assert.fail("it has its own disk") })
    release("elsewhere")
    floorMb = 0
    await held
    assert.deepEqual(host.started, ["held"])
})

void test("one smoke runs at a time, ahead of the queue and past the sum, at the free memory it asks and not a MiB under", async () => {
    let free = 8191
    const host = hostOf({}, { freeMb: () => free })
    const full = host.job("full", { mb: 8191, seconds: 500 })
    await host.sleep(1)
    const smokes = ["alpha", "beta"].map((name) => host.job(name, { mb: 16 * GB, seconds: 100, smokeAtMb: 8192 }))
    await host.sleep(10)
    assert.deepEqual(host.started, ["full"])
    free = 8192
    await host.sleep(10)
    assert.deepEqual(rowsOn(host).map((row) => [row.label, row.state, row.smoke]), [["full", "running", false], ["alpha", "running", true], ["beta", "waiting", false]])
    await Promise.all([full, ...smokes])
    assert.deepEqual(host.started, ["full", "alpha", "beta"])
})

// Cores.

void test("two checks of single-thread children share the cores less one, however much memory is free", async () => {
    const host = hostOf({}, { cores: 28, totalMb: 512 * GB })
    let most = 0
    const both = ["a", "b"].flatMap((root) => Array.from({ length: 27 }, (_, at) => host.job(`${root}${String(at)}`, { mb: 100, parents: [root], inside: async () => { most = Math.max(most, host.running.size); await host.sleep(60) } })))
    await host.sleep(30)
    assert.equal(host.running.size, 27)
    assert.match(must(host.said.at(-1)), /27 of 27 cores in use/u)
    await Promise.all(both)
    assert.equal(most, 27)
})

void test("a test run is given the cores that are free, one at least, and a command that only waits for its child holds none", async () => {
    const host = hostOf({}, { cores: 8 })
    const check = host.job("check", { mb: 100, inside: () => Promise.all([
        host.job("wide", { mb: 100, cores: 5, parents: ["check"], seconds: 100 }),
        host.sleep(1).then(() => host.job("rest", { mb: 100, cores: 5, parents: ["check"], seconds: 50 })),
        host.sleep(2).then(() => host.job("late", { mb: 100, cores: 5, parents: ["check"], seconds: 10 })),
    ]) })
    await host.sleep(20)
    assert.deepEqual([...host.cored], [["check", 1], ["wide", 5], ["rest", 2]])
    await check
    assert.equal(host.cored.get("late"), 2, "it waited until a core was free")
    const tiny = hostOf({}, { cores: 1 })
    await tiny.job("one core", { mb: 100, cores: 4 })
    assert.equal(tiny.cored.get("one core"), 1)
})

void test("a row of an older copy books the workers its test run can have, none for a verb that calls others, else one core", async () => {
    const host = hostOf({ testWorkers: "3" }, { cores: 6 })
    olderRow({ id: "older test", state: "running", weight: 100, pageMb: 0, kind: "test" })
    olderRow({ id: "older tsc", state: "running", weight: 100, pageMb: 0 })
    olderRow({ id: "older slot run", state: "running", weight: 100, pageMb: 0, kind: "task" })
    assert.deepEqual(rowsOn(host).map((row) => row.cores), [3, 1, 0])
    await host.job("ours", { mb: 100, cores: 9 })
    assert.equal(host.cored.get("ours"), 1)
    withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id LIKE 'older%'").run())
})

// The queue between families: a run and everything it starts, however deep.

/** A verb that only calls other runs books nothing: its children name it, and it has no row. */
const children = (host: VirtualHost, root: string, count: number, mb: number, seconds: number): Promise<unknown> => Promise.all(Array.from({ length: count }, (_, at) => host.job(`${root}${String(at)}`, { mb, seconds, parents: [root] })))

void test("two checks started together share the pool about evenly", async () => {
    const host = hostOf()
    const both = Promise.all([children(host, "a", 20, 2 * GB, 60), children(host, "b", 20, 2 * GB, 60)])
    await host.sleep(1)
    // The first was there alone for its first pass; from then on the family that holds less goes next.
    await host.sleep(200)
    const held = [...host.running.keys()].map((name) => name[0])
    assert.deepEqual([held.filter((root) => root === "a").length, held.filter((root) => root === "b").length], [4, 4])
    await both
})

void test("a small command of another lane passes twenty-seven waiting children, however long they waited", async () => {
    const host = hostOf({ pollSeconds: 20 })
    const check = children(host, "check", 30, 5 * GB, 400)
    await host.sleep(1000)
    const before = host.started.length
    const asked = host.seconds()
    const small = host.job("other lane", { mb: 4 * GB })
    await small
    assert.ok(host.started.indexOf("other lane") <= before + 3, `started as ${String(host.started.indexOf("other lane"))}, ${String(before)} before it`)
    assert.ok(host.seconds() - asked < 500, "at the first end of a running child, not after the queue")
    await check
    assert.equal(host.started.length, 31)
})

void test("one check alone gets the whole pool", async () => {
    const host = hostOf()
    const check = children(host, "only", 12, 2 * GB, 60)
    await host.sleep(1)
    assert.equal(host.running.size, 8)
    await check
})

void test("a priority orders the rows of one family and never crosses to another", async () => {
    const host = hostOf()
    const all = [host.job("whole", { mb: 16 * GB, seconds: 10 })]
    await host.sleep(1)
    all.push(host.job("a low", { mb: 9 * GB, parents: ["a"] }), host.job("b plain", { mb: 9 * GB, parents: ["b"] }), host.job("a high", { mb: 9 * GB, parents: ["a"], priority: 5 }))
    await Promise.all(all)
    assert.deepEqual(host.started, ["whole", "b plain", "a high", "a low"], "it came after b and does not pass it; in its own family it goes first")
})

void test("a row of this copy waits under a word older copies do not queue behind, and says `waiting` only while it is owed the next room and fits nowhere", async () => {
    let free = 8 * GB
    const host = hostOf({}, { freeMb: () => free })
    const stateOf = (id: string): unknown => withCore((db) => db.prepare("SELECT state FROM heavy_slots WHERE id = ?").get(id))?.state
    const runs = host.job("runs", { mb: 8 * GB, seconds: 400 })
    await host.sleep(1)
    const large = host.job("large", { mb: 9 * GB })
    await host.sleep(60)
    assert.deepEqual([stateOf("large"), rowsOn(host).find((row) => row.id === "large")?.state], ["waits", "waiting"])
    await host.sleep(120)
    assert.equal(stateOf("large"), "waiting", "others hold for it now, older copies too")
    free = 10 * GB
    await host.sleep(20)
    assert.equal(stateOf("large"), "waits", "an older copy with other settings could find that it fits, and wait for a start this one does not allow")
    await Promise.all([runs, large])
})

void test("room is kept for the head of the older copies every other backfill window, while a command works", async () => {
    const host = hostOf()
    olderRow({ id: "older waits", state: "waiting", weight: 10 * GB, pageMb: 0 })
    const runs = host.job("runs", { mb: 8 * GB, seconds: 700 })
    await host.sleep(130)
    const held = host.job("held", { mb: GB, seconds: 10 })
    await host.sleep(60)
    assert.deepEqual(host.started, ["runs"])
    await host.sleep(70)
    assert.deepEqual(host.started, ["runs", "held"], "never for good: it may not take it")
    await Promise.all([runs, held])
    await host.job("nothing works", { mb: GB, seconds: 10 })
    withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id LIKE 'older%'").run())
})

// Copies of every age share the table.

void test("rows of older copies count: a weight in MiB as it is, none as its kind's cap, a count of units as the whole pool", async () => {
    const host = hostOf({}, { totalMb: 32 * GB })
    olderRow({ id: "mib", state: "running", weight: 5000, pageMb: 0 })
    olderRow({ id: "bare", state: "running", weight: null, pageMb: null })
    assert.deepEqual(rowsOn(host).map((row) => [row.id, row.weight]), [["mib", 5000], ["bare", 8192]])
    olderRow({ id: "units", state: "running", weight: 3, pageMb: null })
    assert.equal(must(rowsOn(host).find((row) => row.id === "units")).weight, 32 * GB)
    const waits = host.job("waits", { mb: 1 })
    await host.sleep(30)
    assert.deepEqual(host.started, [])
    withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id IN ('mib', 'bare', 'units')").run())
    await waits
})

void test("an older copy reads a new row with its own query: the MiB, the page part, the state and the holder", async () => {
    const host = hostOf()
    const running = host.job("new row", { mb: 3 * GB, seconds: 60, priority: 2 })
    await host.sleep(1)
    const row = withCore((db) => db.prepare("SELECT id, label, pid, at, kind, weight, page_mb, parent_id FROM heavy_slots WHERE state = 'running'").get())
    assert.deepEqual({ ...row }, { id: "new row", label: "new row", pid: process.pid, at: must(row).at, kind: "build", weight: 3 * GB, page_mb: 0, parent_id: null })
    assert.ok(Number.isFinite(Date.parse(String(must(row).at))))
    await running
})

void test("the row of a process that is gone is dropped at admission, so nothing waits for a dead holder", async () => {
    const host = hostOf()
    olderRow({ id: "ghost", state: "running", weight: 16 * GB, pageMb: 0, pid: must(spawnSync(process.execPath, ["-e", ""]).pid) })
    await host.job("after", { mb: 16 * GB })
    assert.deepEqual(host.said, [])
    assert.equal(rowsOn(host).length, 0)
})

void test("the row of a holder whose pid runs a later process is dropped by the command next in line, one the OS says nothing of is kept", async () => {
    const other = process.ppid
    const recorded = Date.parse("2026-12-24T00:00:00Z")
    const seen: { start: number | undefined } = { start: undefined }
    const host = hostOf({}, { startsOf: () => new Map(seen.start === undefined ? [] : [[other, seen.start]]) })
    olderRow({ id: "reused", state: "running", weight: 16 * GB, pageMb: 0, pid: other })
    withCore((db) => db.prepare("UPDATE heavy_slots SET pid_start = ? WHERE id = 'reused'").run(new Date(recorded).toISOString()))
    const next = host.job("next", { mb: GB })
    await host.sleep(200)
    seen.start = recorded + 1500
    await host.sleep(200)
    assert.deepEqual(host.started, [], "the same process, read twice")
    seen.start = recorded + 60_000
    await next
    assert.equal(rowsOn(host).length, 0)
})

void test("the load is judged for the head of the queue and names what holds it", async () => {
    let free = 20 * GB
    const host = hostOf({}, { totalMb: 64 * GB, freeMb: () => free })
    const big = host.job("big", { mb: 24 * GB })
    await host.sleep(1)
    const load = hostLoad(host.machine.rules(), host.machine)
    assert.deepEqual([load.admits, load.need, load.running], [false, 24 * GB, 0])
    assert.match(load.reason, /0 of 65536 MiB in use, 20480 free now; big needs 24576 MiB/u)
    free = 40 * GB
    await big
})

void test("a kill takes only a process proven to be the row's own, the command before its holder", async () => {
    const host = hostOf()
    const running = host.job("kill me", { mb: GB, seconds: 60 })
    await host.sleep(1)
    recordChild("kill me", 424_242)
    const row = must(rowsOn(host)[0])
    assert.ok(row.pidStart !== null && row.childStart !== null)
    const alive = (pid: number): boolean => pid === process.pid || pid === 424_242
    const childStart = Date.parse(row.childStart)
    const never = (): boolean => assert.fail("nothing is killed")
    assert.throws(() => killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => childStart + 600_000, kill: never }), /nothing is killed/u)
    assert.throws(() => killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => null, kill: never }), /cannot be proven/u)
    assert.equal(killHeavySlot(row.id, { execute: false, by: "spec", alive, startOf: () => childStart, kill: never }).target, 424_242)
    const killed: number[] = []
    assert.equal(killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => childStart, kill: (pid) => killed.push(pid) > 0 }).killed, true)
    assert.deepEqual(killed, [424_242])
    assert.equal(rowsOn(host).length, 0, "the row is freed")
    await running
    assert.throws(() => killHeavySlot("no such row", { execute: true, by: "spec", startOf: () => null }), /no heavy slot/u)
})

// What a pod or a job container has.

const MIB = 1_048_576

void test("the least limit of a process and every ancestor counts, less what the kernel gives back on demand", () => {
    const slice = "/sys/fs/cgroup/user.slice"
    const files = new Map([
        ["/proc/self/cgroup", "0::/user.slice/runner.service\n"],
        [`${slice}/runner.service/memory.current`, String(4096 * MIB)],
        [`${slice}/runner.service/memory.max`, "max"],
        [`${slice}/memory.current`, String(12_000 * MIB + 1)],
        [`${slice}/memory.high`, String(22_118 * MIB)],
        [`${slice}/memory.max`, String(24_576 * MIB)],
    ])
    const read = (path: string): string => files.get(path) ?? ""
    assert.deepEqual(cgroupMemory(read), { limitMb: 22_118, roomMb: 10_117 })
    files.set(`${slice}/memory.stat`, `anon 5\ninactive_file ${String(2000 * MIB + 1)}\n`)
    assert.deepEqual(cgroupMemory(read), { limitMb: 22_118, roomMb: 12_118 }, "a full page cache is no taken memory")
    files.set(`${slice}/runner.service/memory.max`, String(7168 * MIB))
    assert.deepEqual(cgroupMemory(read), { limitMb: 7168, roomMb: 3072 })
})

void test("a container's own root is read, and no limit or an unreadable hierarchy says nothing", () => {
    const pod = (path: string): string => {
        if (path === "/proc/self/cgroup") return "0::/\n"
        if (path === "/sys/fs/cgroup/memory.current") return String(MIB)
        if (path === "/sys/fs/cgroup/memory.max") return String(4 * MIB)
        throw new Error("unavailable")
    }
    assert.deepEqual(cgroupMemory(pod), { limitMb: 4, roomMb: 3 })
    assert.equal(cgroupMemory(() => "1:memory:/v1"), null)
    assert.equal(cgroupMemory(() => "0::/../outside"), null)
    assert.equal(cgroupMemory((path) => (path.endsWith("current") ? "" : pod(path))), null)
})

void test("the status names what holds the head, never a start that does not come", () => {
    assert.equal(headTurn({ admits: false, reason: "0 of 65536 MiB in use; big needs 24576 MiB" }), "0 of 65536 MiB in use; big needs 24576 MiB")
    assert.equal(headTurn({ admits: true, reason: "" }), "admitted at its next poll")
})

void test("on CI a floor holds a command only while another works: alone it starts on what there is, for nothing outside the job gives disk back", async () => {
    const held = { totalMb: 16_384, cores: 5, floors: () => ["free disk 14.7 GB is under diskFloorMb 15 GB"] }
    const job = virtualHost({ ...held, ci: true })
    await Promise.all([job.job("build", { mb: 4096, seconds: 60 }), job.job("lint", { mb: 2048, seconds: 60 })])
    assert.deepEqual(job.started, ["build", "lint"])
    assert.equal(job.seconds() >= 120, true, "one after the other")
    let full = true
    const host = virtualHost({ ...held, floors: () => (full ? held.floors() : []) })
    const waits = host.job("build", { mb: 4096, seconds: 60 })
    await host.sleep(600)
    assert.deepEqual(host.started, [], "a person's machine frees disk, and the command waits for it")
    full = false
    await waits
    assert.deepEqual(host.started, ["build"])
})
