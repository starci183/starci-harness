// The heavy-command governor is a sum: one slot unit per heavy.gbPerSlot GB of the host's RAM, at least one; each heavy command holds its weight (its
// kind's planned MB in units, 1 to 3) while it runs; a command starts when it heads the first come, first served queue and its weight fits, so a heavy
// one is never starved by light ones behind it; the disk floor holds every start, a lone one too; a dead holder is dropped; a command a held command
// starts is admitted on its own, its ancestors left out; a CI runner never queues; a test run takes no more workers than its caller can use; the heap
// caps are passed as process limits; an out-of-memory run names the cause; the wait line says why.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { treeSample, peakProbe, sampleSource } from "../../shared/peak-rss.js"
import { readHostSettings } from "../config/host-settings.js"
import { commitFloorHeld } from "./host-floors.js"
import { HEAVY_PARENTS_ENV, HOST_HELD, withCoordinator, memorySamples, estimateMb, memoryBudget, parallelRoomMb, admission, commitNeedOf, currentHeavyRules, diskFloorOf, governed, heavyRoomMb, heavySlots, heavyWeight, killHeavySlot, kindWeights, loadHeavyRules, oomNote, slotCap, testRunSizing, testWorkerArgs, waitLine, withHeavyBound, type Governed, type Held, type HeavyKind, type HeavyRules } from "./heavy.js"
import { runtimeConfig } from "../config/runtime-config.js"
import { withCore } from "../state/store.js"
import { corePath } from "../state/ledger.js"

const state = mkdtempSync(join(tmpdir(), "starci-governor-"))
process.env.STARCI_LOCAL_ROOT = state
Reflect.deleteProperty(process.env, HEAVY_PARENTS_ENV)
delete process.env.CI

const opsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops")
const defaults = loadHeavyRules(opsDir)
assert.ok(defaults.coordinator)
const rules: HeavyRules = { ...defaults, coordinator: { ...defaults.coordinator, safetyFactor: 1, backfillSeconds: 0 }, pollSeconds: 0.05, testWorkers: "50%" }
const GB = 1024
/** A host of 16 GB: four units at 4 GB a unit. */
const host: Governed = { rules: { ...rules, gbPerSlot: 4, ramReserveMb: 0, pageBudgetMb: 0 }, freeMb: () => 20 * GB, totalMb: 16 * GB }
/** A host of 8 GB: two units. */
const small: Governed = { ...host, totalMb: 8 * GB }

test.after(() => {
    rmSync(state, { recursive: true, force: true })
})

/** A promise opened from outside, to hold a running command where it is. */
const gate = (): { readonly wait: Promise<void>; readonly open: () => void } => {
    let open = (): void => undefined
    const wait = new Promise<void>((resolve) => {
        open = resolve
    })
    return { wait, open }
}

const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The text written to stderr while `work` runs. */
const stderrOf = async (work: () => Promise<void>): Promise<string> => {
    const write = process.stderr.write.bind(process.stderr)
    let text = ""
    process.stderr.write = (chunk: string | Uint8Array): boolean => {
        text += String(chunk)
        return true
    }
    try {
        await work()
    } finally {
        process.stderr.write = write
    }
    return text
}

/** Runs `kind` on `on`; `order` records its start, `hold` keeps it running. */
const run = (on: Governed, kind: HeavyKind, name: string, order: string[], hold?: Promise<void>, seen?: (held: Held) => void): Promise<void> =>
    governed(on, kind, name, state, {}, async (held) => {
        order.push(name)
        seen?.(held)
        await hold
    })

void test("the units are one per gbPerSlot GB of RAM, at least one", () => {
    assert.equal(rules.gbPerSlot, 4, ".config/resources.yaml: 4 GB a unit")
    assert.equal(slotCap(rules, 64 * GB), 16)
    assert.equal(slotCap(rules, 65_380), 16, "64 GB installed, reported as 63.8 GB, is 16 units")
    assert.equal(slotCap(rules, 62 * GB), 15)
    assert.equal(slotCap(rules, 2 * GB), 1)
})

void test("a command's weight is its kind's planned MB in units, rounded up without clipping, read from the caps alone", () => {
    assert.deepEqual(
        Object.fromEntries(kindWeights(rules, 28).map((one) => [one.kind, one.weight])),
        { tsc: 2, eslint: 2, test: 6, build: 1, appBuild: 3, install: 1, uat: 1 },
        "npm ci, codegen and package builds 1; tsc and an ESLint chunk 2; an app build 3, a full test run 6",
    )
    assert.equal(heavyWeight(rules, "test", 28, 1), 1, "a test run sized to one worker (the jest discovery) plans the parent and one worker")
    assert.equal(heavyWeight(rules, "test", 2), 1, "a two-core runner plans one worker")
    assert.equal(heavyWeight(rules, "codegen-of-another-copy", 28), 1, "a kind this CLI does not know weighs 1")
    assert.equal(heavyWeight({ ...rules, caps: { ...rules.caps, tsc: { capMb: 4096 } } }, "tsc"), 1, "a measured cap that drops moves the weight with it")
    assert.equal(heavyWeight({ ...rules, caps: { ...rules.caps, tsc: { capMb: 40_000 } } }, "tsc"), 10, "a large program reserves all ten units")
})

void test("the same four-unit source job waits at three free units and starts at four", () => {
    const sample = { files: 7800, bytes: 23_400_000, lockBytes: 0 }
    const weight = Math.ceil(estimateMb(rules, "eslint", sample) / (rules.gbPerSlot * GB))
    assert.equal(weight, 4)
    assert.equal(admission(rules, { used: 13, weight, totalMb: 64 * GB }).admits, false)
    assert.equal(admission(rules, { used: 12, weight, totalMb: 64 * GB }).admits, true)
    assert.equal(admission(rules, { used: 13, weight: 3, totalMb: 64 * GB }).admits, true)
    assert.equal(estimateMb(rules, "appBuild", sample), 12288)
    assert.equal(estimateMb(rules, "install", { ...sample, lockBytes: 20 * 1_048_576 }), 3584)
})

void test("a four-unit task keeps its full demand until the fourth unit is returned", async () => {
    const on = { ...host, rules: { ...host.rules, workload: { eslint: { baseMb: 16 * GB } } } }
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        const first = run(on, "install", "one", order, holder.wait)
        await pause(150)
        const next = run(on, "eslint", "four", order)
        await pause(150)
        try {
            assert.deepEqual(order, ["one"])
            assert.equal(heavySlots().find((row) => row.label === "four")?.weight, 4)
        } finally {
            holder.open()
            await Promise.all([first, next])
        }
    })
    assert.deepEqual(order, ["one", "four"])
})

void test("page credits are bounded across admissions and disappear without commit telemetry", () => {
    const machine = { ...rules, ramReserveMb: 8 * GB, commitFloorMb: 8 * GB, pageBudgetMb: 16 * GB }
    const budget = (commit: number | null, used = 0, borrowed = 0, recent = 0) => memoryBudget(machine, 31 * GB, commit, used, borrowed, recent, 64 * GB)
    assert.deepEqual(budget(60 * GB), { cap: 18, free: 9, physical: 5 })
    assert.deepEqual(budget(null), { cap: 14, free: 5, physical: 5 })
    assert.equal(budget(60 * GB, 4, 4).free, 5)
    assert.equal(budget(60 * GB, 17, 3).free, 1)
    assert.equal(budget(7 * GB).free, 0)
    assert.equal(budget(60 * GB, 2, 0, 8 * GB).free, 7)
    assert.equal(admission(machine, { used: 0, weight: 1, budget: budget(7 * GB) }).admits, false)
})

void test("parallel room respects the free physical budget, command count and tool-specific caps", () => {
    const sample = { ...rules, ramReserveMb: 8192, caps: { ...rules.caps, tsc: { capMb: 4096 } } }
    assert.equal(parallelRoomMb(sample, 31 * GB, 0, 0, 64 * GB), 5 * 4096)
    assert.equal(Math.floor(parallelRoomMb(sample, 31 * GB, 0, 0, 64 * GB) / sample.caps.eslint.capMb), 2)
    assert.equal(parallelRoomMb({ ...sample, maxHeavyCommands: 3 }, 31 * GB, 3, 3, 64 * GB), 0)
    assert.equal(commitNeedOf(sample, "test", 6), 24 * GB)
})

void test("admission is used + weight <= the units; a floor holds even a lone command; an oversized request is never clipped", () => {
    assert.equal(admission(rules, { used: 13, weight: 3, totalMb: 64 * GB }).admits, true)
    const full = admission(rules, { used: 14, running: 6, weight: 3, what: "next build", totalMb: 64 * GB })
    assert.equal(full.admits, false)
    assert.equal(full.reason, "14 of 16 slot units in use; next build needs 3")
    assert.equal(full.running, 6)
    assert.equal(full.free, 2)
    assert.equal(admission(rules, { used: 7, totalMb: 64 * GB }).reason, "7 of 16 slot units in use")
    const alone = admission(rules, { used: 0, weight: 3, totalMb: 8 * GB })
    assert.equal(alone.admits, false, "a three-unit job cannot enter with two")
    assert.equal(alone.need, 3)
    const floored = admission(rules, { used: 0, floors: ["free disk 4 GB on the drive of D: is under heavy.diskFloorMb 15 GB"], totalMb: 64 * GB })
    assert.equal(floored.admits, false, "a floor holds a lone command too")
    assert.equal(floored.free, 0)
    assert.match(floored.reason, /under heavy\.diskFloorMb/u)
})

void test("a free slot starts a command at once, under its heap cap", async () => {
    const order: string[] = []
    const seen: Held[] = []
    const text = await stderrOf(() => run(host, "tsc", "tsc-a", order, undefined, (held) => seen.push(held)))
    assert.deepEqual(order, ["tsc-a"])
    assert.equal(text, "", "nothing waited, nothing was printed")
    assert.equal(must(seen[0]).heapMb, rules.caps.tsc.capMb)
    assert.match(must(seen[0]).options.env?.NODE_OPTIONS ?? "", new RegExp(`--max-old-space-size=${String(rules.caps.tsc.capMb)}`, "u"))
})

void test("a test run takes its fixed workers, with the heap caps and the idle limit passed", async () => {
    const seen: Held[] = []
    await run(host, "test", "jest-wide", [], undefined, (held) => seen.push(held))
    const held = must(seen[0])
    const expected = testRunSizing(rules, undefined, Math.floor((16 * GB - rules.testRun.parentMb) / rules.testRun.workerMb)).workers
    assert.equal(held.test?.workers, expected)
    assert.deepEqual(testWorkerArgs(["node", "jest", "--coverage"], held), ["node", "jest", "--coverage", `--maxWorkers=${String(expected)}`, `--workerIdleMemoryLimit=${String(rules.testRun.workerMb)}MB`])
    assert.match(held.options.env?.NODE_OPTIONS ?? "", new RegExp(`--max-old-space-size=${String(rules.testRun.parentMb)} --require=.*starci-jest-worker-heap`, "u"), "the parent's heap is its cap")
    assert.equal(held.options.env?.STARCI_WORKER_HEAP_MB, String(rules.testRun.workerMb), "the workers' heap cap")
})

void test("light commands share the units: four of weight 1 run at once on four units, the fifth waits", async () => {
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        const held = ["I1", "I2", "I3", "I4"].map((name) => run(host, "install", name, order, holder.wait))
        await pause(300)
        const fifth = run(host, "build", "I5", order)
        await pause(300)
        assert.deepEqual(order, ["I1", "I2", "I3", "I4"])
        holder.open()
        await Promise.all([...held, fifth])
    })
    assert.deepEqual(order, ["I1", "I2", "I3", "I4", "I5"])
    assert.equal(heavySlots().length, 0, "every row is released")
})

void test("a heavy command that does not fit heads the queue, and a light one behind it never jumps it, so the heavy one is never starved", async () => {
    const order: string[] = []
    const holder = gate()
    const text = await stderrOf(async () => {
        const first = run(host, "tsc", "A", order, holder.wait)
        await pause(300)
        const heavy = run(host, "appBuild", "next build", order)
        await pause(300)
        const light = run(host, "install", "npm ci", order)
        await pause(400)
        assert.deepEqual(order, ["A"], "2 of 4 units in use: next build needs 3 and waits; npm ci would fit but waits behind it")
        assert.equal(must(heavySlots().find((slot) => slot.label === "next build")).weight, 3)
        holder.open()
        await Promise.all([first, heavy, light])
    })
    assert.deepEqual(order, ["A", "next build", "npm ci"], "served in the order they came")
    assert.match(text, /next build waits for a heavy-command slot \(3 of the 4 slot units on this host\): first in the queue; 2 of 4 slot units in use; next build needs 3/u)
    assert.match(text, /npm ci waits for a heavy-command slot \(1 of the 4 slot units on this host\): 1 ahead of it/u)
    assert.match(text, /running: A \(2 units, pid/u)
    assert.equal(heavySlots().length, 0, "every row is released")
})

void test("a command that ended frees its slot at once, though the next shares its process", async () => {
    await run(host, "tsc", "finished-step", [])
    assert.deepEqual(withCore((db) => db.prepare("SELECT id FROM heavy_slots").all(), corePath()), [], "the row went with the command, not with its process")
})

void test("the disk floor holds a start: a verify's bound ends the wait as HOST_HELD, no verdict", async () => {
    const floored: Governed = { ...host, floors: () => ["free disk 4 GB on the drive of D: is under heavy.diskFloorMb 15 GB (.config/resources.yaml)"] }
    const order: string[] = []
    const text = await stderrOf(async () => {
        await assert.rejects(withHeavyBound(300, undefined, () => run(floored, "install", "npm-ci", order)), (error: { code?: string }) => error.code === HOST_HELD)
    })
    assert.deepEqual(order, [])
    assert.match(text, /npm-ci waits for a heavy-command slot .*under heavy\.diskFloorMb/u)
    assert.equal(heavySlots().length, 0)
})

void test("the disk floor is the host's settings.yaml host.diskFloorMb when set, else the .config/resources.yaml default, and a waiting command reads it again at every attempt", async () => {
    assert.deepEqual(diskFloorOf({ diskFloorMb: 15_360 }, { source: "settings.yaml" }), { diskFloorMb: 15_360, source: "heavy.diskFloorMb (.config/resources.yaml)" })
    assert.deepEqual(diskFloorOf({ diskFloorMb: 15_360 }, { diskFloorMb: 8192, source: "D:/.claude/.config/settings.yaml" }), { diskFloorMb: 8192, source: "host.diskFloorMb (D:/.claude/.config/settings.yaml)" })
    const machines = (host: object | undefined) => () => ({ file: "C:/state/settings.yaml", exists: true, doc: { schema: "starci/machines" as const, ...(host === undefined ? {} : { host }), machines: {} } })
    assert.equal(readHostSettings(machines({ diskFloorMb: 4096 })).diskFloorMb, 4096)
    assert.equal(readHostSettings(machines(undefined)).diskFloorMb, undefined)
    // A host whose floor the owner lowers while a command waits: the next attempt reads the new floor and admits it, no restart of the waiting process.
    let floorMb = 999_999
    let reads = 0
    const changing: Governed = {
        ...host,
        reread: (last) => {
            reads += 1
            if (reads === 3) floorMb = 0
            return currentHeavyRules(last, () => last, () => ({ diskFloorMb: floorMb, source: "settings.yaml" }))
        },
        floors: (_cwd, now) => (now.diskFloorMb > 0 ? [`free disk 1 GB is under host.diskFloorMb ${String(now.diskFloorMb)}`] : []),
    }
    const order: string[] = []
    const text = await stderrOf(() => run(changing, "install", "waits-for-floor", order))
    assert.deepEqual(order, ["waits-for-floor"])
    assert.ok(reads >= 3, "the rules were read again at each attempt")
    assert.match(text, /under host\.diskFloorMb 999999/u)
    assert.equal(heavySlots().length, 0)
})

void test("a row of a process that is gone is dropped at admission, so nothing waits for a dead holder", async () => {
    heavySlots()
    const dead = spawnSync(process.execPath, ["-e", ""]).pid
    withCore((db) => db.prepare("INSERT INTO heavy_slots (id, pid, kind, label, cwd, state, at) VALUES ('ghost', ?, 'tsc', 'ghost', ?, 'running', ?)").run(dead, state, new Date().toISOString()), corePath())
    const order: string[] = []
    const text = await stderrOf(() => run(small, "tsc", "after-ghost", order))
    assert.deepEqual(order, ["after-ghost"])
    assert.equal(text, "")
    assert.equal(heavySlots().length, 0)
})

void test("a row written without a weight (by a CLI copy that has none) holds its kind's weight", () => {
    heavySlots()
    withCore((db) => db.prepare("INSERT INTO heavy_slots (id, pid, kind, label, cwd, state, at) VALUES ('unweighted', ?, 'eslint', 'unweighted', ?, 'running', ?)").run(process.pid, state, new Date().toISOString()), corePath())
    try {
        assert.equal(must(heavySlots().find((slot) => slot.id === "unweighted")).weight, 2)
    } finally {
        withCore((db) => db.prepare("DELETE FROM heavy_slots WHERE id = 'unweighted'").run(), corePath())
    }
})

void test("an impossible parent and child fail without dropping the parent charge", async () => {
    await governed(small, "tsc", "parent", state, {}, async () => {
        assert.equal(heavyRoomMb(small), 0)
        await assert.rejects(run(small, "install", "child", []), /exceeds host capacity/)
        assert.equal(heavySlots().length, 1)
    })
    assert.equal(heavySlots().length, 0)
})

void test("one app check reserves the planned heap plus safety and returns all its units", async () => {
    const planned = { ...host, rules: { ...host.rules, coordinator: { ...must(host.rules.coordinator), safetyFactor: 1.15 } } }
    await withCoordinator("check", "app check", state, () => {
        assert.deepEqual(heavySlots().map((slot) => slot.weight), [3])
        return Promise.resolve()
    }, planned, { parentMb: 8192, source: { files: 14_037, bytes: 45_339_347 } })
    assert.deepEqual(memorySamples(1)[0]?.inputs, { files: 14_037, bytes: 45_339_347, lockBytes: 0 })
    assert.equal(heavySlots().length, 0)
    await assert.rejects(withCoordinator("check", "app check", state, () => assert.fail("cannot fit"), { ...planned, totalMb: 8 * GB }, { parentMb: 8192 }), /capacity/)
    assert.equal(heavySlots().length, 0)
})

void test("a gate borrows its unused fraction once and releases it even on failure", async () => {
    await withCoordinator("gate", "parent", state, async () => {
        const done = gate()
        const first = run(small, "install", "first", [], done.wait)
        await pause(120)
        try {
            await governed(small, "install", "sibling", state, {}, (held) => {
                assert.equal(heavySlots().find((row) => row.label === "first")?.weight, 0)
                assert.equal(heavySlots().find((row) => row.label === "sibling")?.weight, 1)
                assert.equal(heavyRoomMb(small), 0)
                assert.equal(held.options.env?.[HEAVY_PARENTS_ENV]?.split(",").length, 2)
                return Promise.resolve()
            })
        } finally {
            done.open()
            await first
        }
        assert.equal(heavySlots().length, 1)
    }, small)
    assert.equal(heavySlots().length, 0)
})

void test("nested gate and land outrank an unrelated queue head", async () => {
    const ready = gate()
    const go = gate()
    const order: string[] = []
    const batch = withCoordinator("batch", "batch", state, async () => {
        ready.open()
        await go.wait
        await withCoordinator("gate", "gate", state, () => withCoordinator("land", "land", state, () => {
            order.push("land")
            return Promise.resolve()
        }, small), small)
    }, small)
    await ready.wait
    const earlier = run(small, "tsc", "outside", order)
    await pause(120)
    go.open()
    await Promise.all([earlier, batch])
    assert.deepEqual(order, ["land", "outside"])
    assert.equal(heavySlots().length, 0)
})

void test("a test run never plans more workers than its caller can use", async () => {
    assert.equal(testRunSizing(rules, 28, 3).workers, 3)
    assert.equal(testRunSizing(rules, 2, 0).workers, 1, "one worker is the floor")
    const seen: Held[] = []
    await governed(host, "test", "capped", state, { workers: 2 }, (held) => {
        seen.push(held)
        return Promise.resolve()
    })
    assert.equal(must(seen[0]).test?.workers, 2)
})

void test("a CI runner keeps no queue: its command runs at once and takes no row", async () => {
    const one = small
    const order: string[] = []
    const holder = gate()
    const parent = run(one, "tsc", "busy", order, holder.wait)
    await pause(300)
    process.env.CI = "true"
    try {
        const seen: Held[] = []
        await run(one, "tsc", "ci-job", order, undefined, (held) => seen.push(held))
        assert.deepEqual(order, ["busy", "ci-job"])
        assert.equal(must(seen[0]).heapMb, rules.caps.tsc.capMb)
        assert.equal(heavySlots().length, 1, "no row was taken")
    } finally {
        delete process.env.CI
        holder.open()
        await parent
    }
})

void test("a command that runs out of memory names the heap cap it hit and the RAM free at its admission", () => {
    const held = { heapMb: 8192, freeMb: 20_000, test: undefined }
    assert.match(oomNote("FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", held), /heap cap 8192 MB reached; free RAM was 20000 MB at admission/u)
    assert.equal(oomNote("Tests: 3 failed", held), "")
    assert.match(oomNote("ERR_WORKER_OUT_OF_MEMORY", { ...held, test: testRunSizing(rules, 28) }), /workers 1536 MB each/u)
})

void test("a waiting command prints its place, why it waits and who runs", () => {
    const line = waitLine("next build", 2, { cap: 16, need: 3, reason: "14 of 16 slot units in use; next build needs 3" }, ["jest (3 units, pid 7, since 2026-11-23T01:00:00Z)"])
    assert.match(line, /next build waits for a heavy-command slot \(3 of the 16 slot units on this host\): 2 ahead of it; 14 of 16 slot units in use; next build needs 3; running: jest \(3 units, pid 7/u)
})

void test("the commit floor holds a start while the free commit, less what just-admitted commands and this one plan, is under heavy.commitFloorMb", async () => {
    assert.deepEqual(commitFloorHeld(null, 8192, 2048), [], "a host that reports no free commit has no commit floor")
    assert.deepEqual(commitFloorHeld(20 * GB, 8192, 2048), [])
    assert.match(must(commitFloorHeld(6 * GB, 8192, 2048)[0]), /free commit 6 GB, less the 2 GB this command plans, leaves 4 GB: under heavy\.commitFloorMb 8 GB/u)
    assert.match(must(commitFloorHeld(12 * GB, 8192, 2048, 4 * GB)[0]), /4 GB promised to commands just admitted/u, "installs admitted together count before their pages show")
    // Six installs at once on a host with 6 GB of free commit: every one waits (the live failure: the next process could not start, 0xC000012D).
    const tight: Governed = { ...host, rules: { ...host.rules, commitFloorMb: 8192 }, commitMb: () => 6 * GB }
    const order: string[] = []
    const text = await stderrOf(async () => {
        await assert.rejects(withHeavyBound(300, undefined, () => run(tight, "install", "npm-ci-tight", order)), (error: { code?: string }) => error.code === HOST_HELD)
    })
    assert.deepEqual(order, [])
    assert.match(text, /npm-ci-tight waits .*under heavy\.commitFloorMb 8 GB/u)
    // With room, one install starts; a second admitted right after counts the first's planned 3 GB against the reading.
    const roomy: Governed = { ...host, rules: { ...host.rules, commitFloorMb: 8192, commitRampSeconds: 60 }, commitMb: () => 12 * GB }
    const ran: string[] = []
    const holder = gate()
    const first = run(roomy, "install", "first-install", ran, holder.wait)
    await pause(200)
    const second = stderrOf(async () => {
        await assert.rejects(withHeavyBound(300, undefined, () => run(roomy, "install", "second-install", ran)), (error: { code?: string }) => error.code === HOST_HELD)
    })
    assert.match(await second, /4 GB promised to commands just admitted/u)
    holder.open()
    await first
    assert.deepEqual(ran, ["first-install"])
    assert.equal(heavySlots().length, 0)
})

void test("a test head charges every planned unit before starting", async () => {
    // The live stall: a test run planning 23 GB (every worker's heap cap) on a host with 24 GB free commit waited for an hour at the head of the queue.
    const big: Governed = { ...host, rules: { ...host.rules, commitFloorMb: 8192 }, commitMb: () => 24 * GB }
    const ran: string[] = []
    await run(big, "test", "big-test-alone", ran)
    assert.deepEqual(ran, ["big-test-alone"], "nothing runs, the free commit is over the floor: the head starts")
    assert.equal(commitNeedOf(big.rules, "test", 3), 3 * big.rules.gbPerSlot * 1024, "the commit need covers all the units held")
    assert.equal(heavySlots().length, 0)
})

void test("the npm install weight matches its measured memory: one unit (cap 3 GB, measured 0.2 to 2.3 GB live, a unit 4 GB)", () => {
    assert.equal(rules.caps.install.capMb, 3072)
    assert.equal(heavyWeight(rules, "install"), 1)
})

void test("a heavy row names its holder and the command it runs, each with its start, and a kill takes only a proven process", async () => {
    const order: string[] = []
    const holder = gate()
    let child = 0
    const running = governed(host, "build", "kill-me", state, { onSpawn: (pid) => (child = pid) }, async (held) => {
        order.push("kill-me")
        held.options.onSpawn?.(424_242)
        await holder.wait
    })
    await pause(200)
    const row = must(heavySlots().find((slot) => slot.label === "kill-me"))
    assert.equal(row.pid, process.pid)
    assert.equal(row.childPid, 424_242, "the child doing the work is on the row")
    assert.equal(child, 424_242, "the caller's own spawn hook still runs")
    assert.ok(row.pidStart !== null && row.childStart !== null)
    const alive = (pid: number): boolean => pid === process.pid || pid === 424_242
    const childStart = Date.parse(must(row.childStart))
    assert.throws(() => killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => childStart + 600_000, kill: () => assert.fail("a reused pid is never killed") }), /SLOT_KILL_REUSED|nothing is killed/u)
    assert.throws(() => killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => null, kill: () => assert.fail("an unproven pid is never killed") }), /cannot be proven/u)
    const dry = killHeavySlot(row.id, { execute: false, by: "spec", alive, startOf: () => childStart })
    assert.equal(dry.target, 424_242, "the heavy command is the target, not the CLI holding the row")
    const killed: number[] = []
    const done = killHeavySlot(row.id, { execute: true, by: "spec", alive, startOf: () => childStart, kill: (pid) => killed.push(pid) > 0 })
    assert.equal(done.killed, true)
    assert.deepEqual(killed, [424_242])
    assert.equal(heavySlots().some((slot) => slot.id === row.id), false, "the row is freed")
    holder.open()
    await running
    assert.throws(() => killHeavySlot("no-such-row", { execute: true, by: "spec", startOf: () => null }), /HEAVY_SLOT_UNKNOWN|no heavy slot/u)
})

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

void test("an in-process coordinator records its own RSS once and its nested land stays unmeasured on failure", async () => {
    await assert.rejects(withCoordinator("gate", "outer", state, () =>
        withCoordinator("land", "inner", state, () => Promise.reject(new Error("stop")), small), small), /stop/u)
    const [outer, inner] = memorySamples(2)
    assert.ok(inner)
    assert.equal(inner.scope, "nested")
    assert.equal(inner.peakMb, null)
    assert.equal(inner.hostTreeMb, null)
    assert.equal(inner.deltaMb, null)
    assert.ok(outer?.scope === "coordinator" && outer.peakMb !== null)
    assert.equal(outer.measurement, "root-rss")
    assert.equal(outer.deltaMb, outer.peakMb - outer.estimateMb)
})

void test("a fitting nested child frees its parent after the backfill window expired", async () => {
    const bounded = { ...host, rules: { ...host.rules, coordinator: { ...must(host.rules.coordinator), nestedWaitSeconds: 3 } } }
    const order: string[] = []
    const ready = gate()
    const first = withCoordinator("gate", "A", state, async () => {
        await ready.wait
        await run(bounded, "appBuild", "large", order)
    }, bounded)
    const second = withCoordinator("gate", "B", state, async () => {
        ready.open()
        await pause(150)
        assert.ok(heavySlots().some((row) => row.label === "large" && row.state === "waiting"))
        await run(bounded, "install", "small", order)
    }, bounded)
    await Promise.all([first, second])
    assert.deepEqual(order, ["small", "large"])
    assert.equal(heavySlots().length, 0)
})

const blockedFamilies = async (machine: Governed): Promise<void> => {
    const ready = gate()
    let count = 0
    const family = (name: string): Promise<void> => withCoordinator("gate", name, state, async () => {
        if (++count === 2) ready.open()
        await ready.wait
        await run(machine, "uat", name + " child", [])
    }, machine)
    const results = await Promise.allSettled([family("A"), family("B")])
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
    const rejected = results.find((r) => r.status === "rejected")
    assert.match(String(rejected?.reason), /blocked parent reservation/)
    assert.equal(heavySlots().length, 0)
}
void test("two blocked gate families unwind one child and finish the other", () => blockedFamilies(small))

void test("blocked parents cannot strand the last page units when physical memory is already reserved", () => blockedFamilies({
    ...host,
    freeMb: () => 1024,
    commitMb: () => 32 * GB,
    rules: { ...host.rules, pageBudgetMb: 8 * GB, commitRampSeconds: 0, coordinator: { ...must(host.rules.coordinator), nestedWaitSeconds: 3 } },
}))

void test("private overrides merge fields, absent settings fall back, broken settings refuse", () => {
    const dir = mkdtempSync(join(state, "config-"))
    const file = join(dir, "resources.yaml")
    assert.equal(runtimeConfig("resources.yaml", dir).gbPerSlot, 4)
    writeFileSync(file, "gbPerSlot: 2")
    const merged = runtimeConfig("resources.yaml", dir)
    assert.equal(merged.gbPerSlot, 2)
    assert.equal(merged.pageBudgetMb, 16384)
    writeFileSync(file, "gbPerSlot: [")
    assert.throws(() => runtimeConfig("resources.yaml", dir), /resources.yaml/)
})
