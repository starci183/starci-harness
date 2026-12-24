// Memory reservations share a host budget in MiB.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { treeSample, peakProbe, sampleSource } from "../../shared/peak-rss.js"
import { parseDocument } from "yaml"
import { coldEstimate, demandFor, familyOf, memoryBlock, nextDemand, recordDemand, syncMemory } from "./memory-history.js"
import { readHostSettings } from "../config/host-settings.js"
import { cgroupRoomMb, commitFloorHeld } from "./host-floors.js"
import { HEAVY_PARENTS_ENV, HOST_HELD, coordinatorLabel, withCoordinator, memorySamples, estimateMb, memoryBudget, parallelRoomMb, admission, commitNeedOf, currentHeavyRules, diskFloorOf, governed, heavyRoomMb, heavySlots, heavyWeight, killHeavySlot, kindWeights, loadHeavyRules, oomNote, physicalCapMb, programOf, testRunSizing, testWorkerArgs, waitLine, withHeavyBound, type Governed, type Held, type HeavyKind, type HeavyRules } from "./heavy.js"
import { runtimeConfig } from "../config/runtime-config.js"
import { withCore } from "../state/store.js"
import { captureTool, type ToolRun } from "../../shared/exec.js"
import { corePath } from "../state/ledger.js"
import { headTurn } from "../host/load.js"

const state = mkdtempSync(join(tmpdir(), "starci-governor-"))
process.env.STARCI_LOCAL_ROOT = state
Reflect.deleteProperty(process.env, HEAVY_PARENTS_ENV)
delete process.env.CI

void test("CI lint and typecheck respect siblings in a shared runner slice", () => {
    const mib = 1_048_576
    const slice = "/sys/fs/cgroup/user.slice"
    const files = new Map([
        ["/proc/self/cgroup", "0::/user.slice/runner.service\n"],
        [slice + "/runner.service/memory.current", String(4096 * mib)],
        [slice + "/runner.service/memory.max", "max"],
        [slice + "/memory.current", String(12000 * mib + 1)],
        [slice + "/memory.high", String(22118 * mib)],
        [slice + "/memory.max", String(24576 * mib)],
    ])
    const read = (path: string): string => files.get(path) ?? ""
    assert.equal(cgroupRoomMb(33000, read), 10117)
    assert.equal(cgroupRoomMb(8000, read), 8000)
    files.set(slice + "/runner.service/memory.max", String(7168 * mib))
    assert.equal(cgroupRoomMb(33000, read), 3072)
    files.set(slice + "/memory.current", String(22200 * mib))
    assert.equal(cgroupRoomMb(33000, read), 0)
})

void test("a private cgroup root works and missing or invalid readings leave other limits intact", () => {
    const read = (path: string): string => {
        if (path === "/proc/self/cgroup") return "0::/\n"
        if (path === "/sys/fs/cgroup/memory.current") return "1048576"
        if (path === "/sys/fs/cgroup/memory.max") return "4194304"
        throw new Error("unavailable")
    }
    assert.equal(cgroupRoomMb(32, read), 3)
    assert.equal(cgroupRoomMb(32, () => "1:memory:/v1"), 32)
    assert.equal(cgroupRoomMb(32, () => "0::/../outside"), 32)
    assert.equal(cgroupRoomMb(32, (path) => path.endsWith("current") ? "" : read(path)), 32)
})

const opsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops")
const defaults = loadHeavyRules(opsDir)
assert.ok(defaults.coordinator)
const rules: HeavyRules = { ...defaults, coordinator: { ...defaults.coordinator, safetyFactor: 1, backfillSeconds: 0 }, pollSeconds: 0.05, testWorkers: "50%" }
const GB = 1024

const host: Governed = { rules: { ...rules, ramReserveMb: 0, pageBudgetMb: 0 }, freeMb: () => 20 * GB, totalMb: 16 * GB }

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

void test("installed capacity is measured in MiB and constrained by the host limit", () => {
    assert.equal(physicalCapMb(rules, 65_380), 65536)
    assert.equal(physicalCapMb(rules, 128 * GB), 81920)
    assert.equal(physicalCapMb(rules, 2 * GB), 2048)
})

void test("cold reservations use the configured defaults and worker count", () => {
    assert.deepEqual(Object.fromEntries(kindWeights(rules, 28).map((one) => [one.kind, one.weight])), { tsc: 8192, eslint: 8192, test: 23552, build: 4096, appBuild: 12288, install: 3072, uat: 4096 })
    assert.equal(heavyWeight(rules, "test", 28, 1), 3584)
    assert.equal(heavyWeight(rules, "test", 2), 3584)
    assert.equal(heavyWeight(rules, "codegen-of-another-copy", 28), 1)
    assert.equal(heavyWeight({ ...rules, caps: { ...rules.caps, tsc: { capMb: 40_000 } } }, "tsc"), 40_000)
})

void test("a request waits when just one MiB is missing", () => {
    const weight = 4881
    assert.equal(admission(rules, { used: 65536 - weight + 1, weight, totalMb: 64 * GB }).admits, false)
    assert.equal(admission(rules, { used: 65536 - weight, weight, totalMb: 64 * GB }).admits, true)
    const sample = { files: 7800, bytes: 23_400_000, lockBytes: 0 }
    assert.equal(estimateMb(rules, "appBuild", sample), 12288)
    assert.equal(estimateMb(rules, "install", { ...sample, lockBytes: 20 * 1_048_576 }), 3584)
})

void test("a 16 GiB task keeps its full demand until enough memory is returned", async () => {
    const on = { ...host, rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 16 * GB } } } }
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        const first = run(on, "install", "one", order, holder.wait)
        await pause(150)
        const next = run(on, "eslint", "four", order)
        await pause(150)
        try {
            assert.deepEqual(order, ["one"])
            assert.equal(heavySlots().find((row) => row.label === "four")?.weight, 16 * GB)
        } finally {
            holder.open()
            await Promise.all([first, next])
        }
    })
    assert.deepEqual(order, ["one", "four"])
})

void test("page credits are bounded across admissions and disappear without commit telemetry", () => {
    const machine = { ...rules, ramReserveMb: 8 * GB, commitFloorMb: 8 * GB, pageBudgetMb: 16 * GB }
    const budget = (commit: number | null, used = 0, borrowed = 0, recent = 0) => memoryBudget(machine, 31 * GB, commit, used, borrowed, recent, 64 * GB, 64 * GB)
    assert.deepEqual(budget(60 * GB), { cap: 80 * GB, free: 39 * GB, physical: 23 * GB })
    assert.deepEqual(budget(null), { cap: 64 * GB, free: 23 * GB, physical: 23 * GB })
    assert.equal(budget(60 * GB, 16 * GB, 16 * GB).free, 23 * GB)
    assert.equal(budget(60 * GB, 79 * GB, 12 * GB).free, GB)
    assert.equal(budget(7 * GB).free, 0)
    assert.equal(budget(60 * GB, 2, 0, 8 * GB).free, 31 * GB)
    assert.equal(admission(machine, { used: 0, weight: 1, budget: budget(7 * GB) }).admits, false)
})

void test("parallel room respects the free physical budget, command count and tool-specific caps", () => {
    const sample = { ...rules, ramReserveMb: 8192, caps: { ...rules.caps, tsc: { capMb: 4096 } } }
    assert.equal(parallelRoomMb(sample, 31 * GB, 0, 0, 64 * GB), 23 * GB)
    assert.equal(Math.floor(parallelRoomMb(sample, 31 * GB, 0, 0, 64 * GB) / sample.caps.eslint.capMb), 2)
    assert.equal(parallelRoomMb({ ...sample, maxHeavyCommands: 3 }, 31 * GB, 3, 3, 64 * GB), 0)
    assert.equal(commitNeedOf(sample, "test", 6281), 6281)
})

void test("admission respects the memory ceiling; a floor holds even a lone command; an oversized request is never clipped", () => {
    assert.equal(admission(rules, { used: 13, weight: 3, totalMb: 64 * GB }).admits, true)
    const full = admission(rules, { used: 65534, running: 6, weight: 3, what: "next build", totalMb: 64 * GB })
    assert.equal(full.admits, false)
    assert.equal(full.reason, "65534 of 65536 MiB in use; next build needs 3 MiB")
    assert.equal(full.running, 6)
    assert.equal(full.free, 2)
    assert.equal(admission(rules, { used: 7, totalMb: 64 * GB }).reason, "7 of 65536 MiB in use")
    const alone = admission(rules, { used: 0, weight: 8193, totalMb: 8 * GB })
    assert.equal(alone.admits, false, "an oversized job cannot enter")
    assert.equal(alone.need, 8193)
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

void test("four 4 GiB builds run at once on 16 GiB, the fifth waits", async () => {
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        const held = ["I1", "I2", "I3", "I4"].map((name) => run(host, "build", name, order, holder.wait))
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
        assert.deepEqual(order, ["A"], "8 GiB in use: next build needs 12 GiB and waits; npm ci would fit but waits behind it")
        assert.equal(must(heavySlots().find((slot) => slot.label === "next build")).weight, 12288)
        holder.open()
        await Promise.all([first, heavy, light])
    })
    assert.deepEqual(order, ["A", "next build", "npm ci"], "served in the order they came")
    assert.match(text, /next build waits for memory \(12288 of the 16384 MiB on this host\): first in the queue; 8192 of 16384 MiB in use; next build needs 12288 MiB/u)
    assert.match(text, /npm ci waits for memory \(3072 of the 16384 MiB on this host\): 1 ahead of it/u)
    assert.match(text, /running: A \(8192 MiB, pid/u)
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
    assert.match(text, /npm-ci waits for memory .*under heavy\.diskFloorMb/u)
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
        assert.equal(must(heavySlots().find((slot) => slot.id === "unweighted")).weight, 8192)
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

void test("one app check reserves the planned heap and returns all its memory", async () => {
    const planned = { ...host, rules: { ...host.rules, coordinator: { ...must(host.rules.coordinator), safetyFactor: 1.2 } } }
    await withCoordinator("check", "app check", state, () => {
        assert.deepEqual(heavySlots().map((slot) => slot.weight), [8192])
        return Promise.resolve()
    }, planned, { parentMb: 8192, source: { files: 14_037, bytes: 45_339_347 } })
    assert.deepEqual(memorySamples(1)[0]?.inputs, { files: 14_037, bytes: 45_339_347, lockBytes: 0 })
    assert.equal(heavySlots().length, 0)
    await assert.rejects(withCoordinator("check", "app check", state, () => assert.fail("cannot fit"), { ...planned, totalMb: 7 * GB }, { parentMb: 8192 }), /capacity/)
    assert.equal(heavySlots().length, 0)
})

void test("a gate and its two children each pay exactly their own cost", async () => {
    await withCoordinator("gate", "parent", state, async () => {
        const done = gate()
        const first = run(small, "install", "first", [], done.wait)
        await pause(120)
        try {
            await governed(small, "install", "sibling", state, {}, (held) => {
                assert.equal(heavySlots().find((row) => row.label === "first")?.weight, 3072)
                assert.equal(heavySlots().find((row) => row.label === "sibling")?.weight, 3072)
                assert.equal(heavyRoomMb(small), 1024)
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
    const line = waitLine("next build", 2, { cap: 16, need: 3, reason: "14 of 16 MiB in use; next build needs 3" }, ["jest (3 MiB, pid 7, since 2026-11-23T01:00:00Z)"])
    assert.match(line, /next build waits for memory \(3 of the 16 MiB on this host\): 2 ahead of it; 14 of 16 MiB in use; next build needs 3; running: jest \(3 MiB, pid 7/u)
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
    assert.match(await second, /3 GB promised to commands just admitted/u)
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
    assert.equal(commitNeedOf(big.rules, "test", 3456), 3456, "the commit need covers the whole reservation")
    assert.equal(heavySlots().length, 0)
})

void test("the npm install starts at 3 GiB", () => {
    assert.equal(rules.caps.install.capMb, 3072)
    assert.equal(heavyWeight(rules, "install"), 3072)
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
    assert.ok(outer?.runId)
    assert.equal(inner.failed, true)
    assert.equal(outer.failed, true)
    assert.equal(inner.parentRunId, outer.runId)
    assert.notEqual(inner.runId, outer.runId)
    assert.equal(inner.scope, "nested")
    assert.equal(inner.peakMb, null)
    assert.equal(inner.hostTreeMb, null)
    assert.equal(inner.deltaMb, null)
    assert.ok(outer.scope === "coordinator" && outer.peakMb !== null)
    assert.equal(outer.measurement, "root-rss")
    assert.equal(outer.deltaMb, outer.peakMb - outer.estimateMb)
})

void test("a fitting nested child frees its parent after the backfill window expired", async () => {
    const bounded = { ...host, totalMb: 13 * GB, rules: { ...host.rules, coordinator: { ...must(host.rules.coordinator), nestedWaitSeconds: 3 } } }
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
void test("two blocked gate families unwind one child and finish the other", () => blockedFamilies({ ...small, totalMb: 5 * GB }))

const paged: Governed = {
    ...host,
    freeMb: () => 0,
    pageFileMb: 20 * GB,
    commitMb: () => 32 * GB,
    rules: { ...host.rules, pageBudgetMb: 5 * GB, commitRampSeconds: 0, coordinator: { ...must(host.rules.coordinator), nestedWaitSeconds: 3 } },
}

void test("the page bookings of parents that only wait do not hold the commands they wait for", async () => {
    // Both gates book 1 GiB of the 5 GiB page allowance and wait; each child needs 4 GiB, so 3 GiB free held both for good.
    const order: string[] = []
    const ready = gate()
    let count = 0
    const family = (name: string): Promise<void> => withCoordinator("gate", name, state, async () => {
        if (++count === 2) ready.open()
        await ready.wait
        await run(paged, "uat", name, order)
    }, paged)
    await Promise.all([family("A"), family("B")])
    assert.deepEqual([...order].sort((a, b) => a.localeCompare(b)), ["A", "B"])
    // One parent whose only child is the head: nothing behind it, nothing running, and it was refused at the end of its wait.
    const wide = { ...paged, rules: { ...paged.rules, caps: { ...paged.rules.caps, uat: { capMb: 4608 } } } }
    await withCoordinator("gate", "C", state, () => run(wide, "uat", "C", order), wide)
    assert.equal(order.at(-1), "C")
    assert.equal(heavySlots().length, 0)
})

void test("the bookings of parents that wait do not hold the head while another command runs", async () => {
    // The compose case: no free RAM beyond the reserve, so the page allowance is all there is, and the bookings of waiting checks were what the head lacked,
    // although something else ran. Freeing RAM below the reserve changed nothing.
    const order: string[] = []
    const holder = gate()
    const on: Governed = { ...paged, rules: { ...paged.rules, coordinator: { ...must(paged.rules.coordinator), nestedWaitSeconds: 30 } } }
    await stderrOf(async () => {
        // The worker fits in no more than its own booking; it stays up for the whole test.
        const worker = withCoordinator("task", "worker", state, () => holder.wait, on)
        await pause(150)
        const parents = ["A", "B"].map((name) => withCoordinator("gate", name, state, () => run(on, "install", name, order), on))
        await Promise.race([Promise.all(parents), pause(5000)])
        try {
            assert.deepEqual([...order].sort((a, b) => a.localeCompare(b)), ["A", "B"])
        } finally {
            holder.open()
            await Promise.all([worker, ...parents])
        }
    })
})

void test("a 12288 MiB head enters a 16384 MiB page budget while 13 waiting slot runs, two waiting checks and a working push hold their bookings", async () => {
    // The host of 2026-12-23: no free RAM beyond the reserve, a page budget of 16384 MiB, and bookings of 4219 MiB, so 12165 MiB was left for a head that needs 12288.
    const on: Governed = { ...paged, totalMb: 64 * GB, pageFileMb: 64 * GB, commitMb: () => 64 * GB, rules: { ...paged.rules, pageBudgetMb: 16 * GB, coordinator: { ...must(paged.rules.coordinator), nestedWaitSeconds: 60 } } }
    const booked = (mb: number): Governed => ({ ...on, rules: { ...on.rules, coordinator: { ...must(on.rules.coordinator), baseMb: { ...must(on.rules.coordinator).baseMb, task: mb } } } })
    const order: string[] = []
    const [push, together] = [gate(), gate()]
    let up = 0
    let booking = 0
    const family = (name: string, mb: number): Promise<void> => withCoordinator("task", name, state, async () => {
        if (++up === 15) {
            booking = heavySlots().reduce((sum, slot) => sum + slot.weight, 0)
            together.open()
        }
        await together.wait
        // Every one of them waits for a command of its own; the first to ask is the head.
        await run(on, "appBuild", name, order)
    }, booked(mb))
    await stderrOf(async () => {
        const pushing = withCoordinator("task", "app push", state, () => push.wait, booked(149))
        await pause(150)
        const slotRuns = Array.from({ length: 13 }, (_, index) => family(`slot run ${String(index + 1)}`, 150))
        const families = [family("app check 1", 1341), family("app check 2", 779), ...slotRuns]
        const finished = Promise.all(families)
        try {
            await Promise.race([finished, pause(20_000)])
            assert.equal(booking, 4219, "the bookings of the parents and the push")
            assert.equal(order.length, 15, `every head entered, one after the other: ${order.join(", ")}`)
        } finally {
            push.open()
            await Promise.all([pushing, finished])
        }
    })
})

void test("a server that is up books what it takes, so a head its estimate held starts while it still runs", async () => {
    const order: string[] = []
    const server = { upSeconds: 0.2, measureSeconds: 0.5, margin: 1.25, idleMinutes: 20, idleCpuPercent: 3 }
    const on: Governed = { ...paged, rules: { ...paged.rules, coordinator: { ...must(paged.rules.coordinator), server } } }
    const stop = new AbortController()
    await stderrOf(async () => {
        // It books 4096 of the 5120 MiB there are, and takes some tens.
        // A server that idles until the spec stops it; the governed call below books it as the dev server it stands for.
        const idle = (held: Held): Promise<ToolRun> => captureTool(process.execPath, ["-e", "setInterval(() => undefined, 1000)"], state, { ...held.options, helperSignal: stop.signal })
        const serving = governed(on, "build", "npx next dev", state, { server: true }, idle).catch(() => undefined)
        await pause(150)
        const head = run(on, "install", "head", order)
        await Promise.race([head, pause(30_000)])
        try {
            assert.deepEqual(order, ["head"])
            const slot = must(heavySlots().find((one) => one.label === "npx next dev"))
            assert.ok(slot.weight > 0 && slot.weight < 1000, `it books its tree: ${String(slot.weight)}`)
            assert.notEqual(slot.workedAt, null)
        } finally {
            stop.abort()
            await Promise.all([serving, head])
        }
    })
    assert.equal(heavySlots().length, 0)
})

void test("a compose up is weighed by its declared weight, and its light client never lowers it", async () => {
    const seen: number[] = []
    const root = mkdtempSync(join(state, "compose-"))
    spawnSync("git", ["init", "-q"], { cwd: root })
    const on: Governed = { ...host, rules: { ...host.rules, tools: { ...host.rules.tools, "docker-compose-up": 4096 } } }
    for (let index = 0; index < 2; index += 1) {
        await governed(on, "appBuild", "demo compose up", root, { program: programOf(["docker", "compose", "-p", "demo", "up", "-d", "--build"]) }, () => {
            seen.push(...heavySlots().map((slot) => slot.weight))
            return Promise.resolve({ exitCode: 0 })
        })
        const demand = must(demandFor(root, "appBuild", "demo compose up", 4096))
        withCore((db) => recordDemand(db, demand, { peakMb: 60, success: true, oom: false, heapMb: 4096 }, 1.2, 5))
    }
    assert.deepEqual(seen, [4096, 4096])
    assert.equal(programOf(["docker", "build", "."]), "docker")
    assert.equal(programOf(["terraform", "fmt"]), "terraform")
})

void test("page bookings count again as soon as something runs that will release memory", async () => {
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        const worker = run(paged, "install", "worker", order, holder.wait)
        await pause(150)
        const parent = withCoordinator("gate", "P", state, () => run(paged, "uat", "child", order), { ...paged, rules: { ...paged.rules, coordinator: { ...must(paged.rules.coordinator), nestedWaitSeconds: 30 } } })
        await pause(400)
        assert.deepEqual(order, ["worker"])
        holder.open()
        await Promise.all([worker, parent])
    })
    assert.deepEqual(order, ["worker", "child"])
})

void test("a new command is estimated from its measured family, and light neighbours never lower an unknown one", () => {
    const wanted = { tool: "build", scope: "packages/hfs", mode: "no-cache", pool: "", family: "aaaa" }
    const row = (job: string, family: string | null, ...peaks: number[]): Record<string, unknown> => ({ job, family, peaks: JSON.stringify(peaks), mb: Math.ceil(peaks.reduce((a, b) => a + b, 0) * 1.2 / peaks.length) })
    const cold = { factor: 2, peers: 3 }
    const at = (rows: Record<string, unknown>[], over: Partial<typeof wanted> = {}): number => coldEstimate(rows, { ...wanted, ...over }, 4096, cold)
    assert.equal(at([]), 4096)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 400, 500)]), 1080)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 20)]), 256)
    // A light check of the same kind and folder says nothing about a command of another family.
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "bbbb", 20)]), 4096)
    // The folder's build took more than the cap: a new command of the folder (npm pack runs that build) starts from it.
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "bbbb", 9600)]), 11520)
    const elsewhere = ["a", "b", "c"].map((name) => row(`build.packages/${name}.no-cache.0123456789ab`, "aaaa", 500))
    assert.equal(at(elsewhere.slice(0, 2)), 4096)
    assert.equal(at(elsewhere), 1200)
    assert.equal(at([...elsewhere, row("build.packages/d.no-cache.0123456789ab", "aaaa", 9000)]), 4096)
    // Warm evidence never lowers a cold run; a warm run may use cold evidence. Another pool or tool is another command.
    assert.equal(at([row("build.packages/hfs.cache.0123456789ab", "aaaa", 100)]), 4096)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 500)], { mode: "cache" }), 1200)
    assert.equal(at([row("build.packages/hfs.no-cache.0123456789ab", "aaaa", 500)], { pool: "w8" }), 4096)
    assert.equal(at([row("test.packages/hfs.no-cache.w8.0123456789ab", "aaaa", 500)], { tool: "test", pool: "w8" }), 1200)
    assert.equal(familyOf("npm run build @starci/hfs"), familyOf("npm run build packages/grammar"))
    assert.notEqual(familyOf("npm pack @starci/hfs"), familyOf("npm run build @starci/hfs"))
    assert.equal(familyOf("app check distribution terraform validate terraform/app"), "app check distribution terraform validate")
})

void test("a tool that is no node program has its own weight, and a command too short to sample is learned", async () => {
    const root = mkdtempSync(join(state, "tools-"))
    spawnSync("git", ["init", "-q"], { cwd: root })
    const on = { ...host, rules: { ...defaults, ramReserveMb: 0, pageBudgetMb: 0, pollSeconds: 0.05 } }
    const weights: number[] = []
    const once = async (label: string, program?: string): Promise<void> => {
        await governed(on, "appBuild", label, root, program === undefined ? {} : { program }, () => {
            weights.push(must(heavySlots().find((row) => row.label === label)).weight)
            return Promise.resolve({ exitCode: 0 })
        })
    }
    await once("app check distribution helm lint charts/app", "helm")
    await once("app check distribution terraform validate terraform/app", "terraform")
    await once("app check distribution kubeconform charts/app", "kubeconform.exe")
    await once("app check something quick")
    await once("app check something quick")
    // Before: 12288 each time, however often it ran; helm lint and terraform validate measure 500 to 900 MiB. The light tools after the first take the
    // figure the first one, too short to sample, left in the folder (1024 times the safety factor).
    assert.deepEqual(weights, [1024, 1229, 1229, 12288, 1229])
})

void test("a command never measured is estimated from its measured family in the folder, through the history", () => {
    const root = mkdtempSync(join(state, "family-"))
    spawnSync("git", ["init", "-q"], { cwd: root })
    const cold = { factor: 2, peers: 3 }
    const demand = (label: string) => must(demandFor(root, "build", label, 4096, undefined, "no-cache", cold))
    assert.equal(demand("npm run build packages/one").estimateMb, 4096)
    const one = demand("npm run build packages/one")
    withCore((db) => recordDemand(db, one, { peakMb: 600, success: true, oom: false, heapMb: 4096 }, 1.2, 5))
    // Before: 4096 for every new operand.
    assert.equal(demand("npm run build packages/two").estimateMb, 1440)
    assert.equal(demand("npm pack packages/two").estimateMb, 4096)
})

void test("a head that waits for memory outside the governor does not hold the small commands behind it, and still starts first when it fits", async () => {
    // 20 GiB free and nothing heavy running, a head of 24 GiB: before, everything behind it waited until some other program gave memory back.
    let free = 20 * GB
    const on: Governed = { ...host, totalMb: 64 * GB, freeMb: () => free, rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 24 * GB } } } }
    const order: string[] = []
    await stderrOf(async () => {
        const big = run(on, "eslint", "big", order)
        await pause(200)
        await Promise.race([Promise.all([run(on, "install", "small one", order), run(on, "install", "small two", order)]), pause(5000)])
        try {
            assert.deepEqual([...order].sort((a, b) => a.localeCompare(b)), ["small one", "small two"])
        } finally {
            free = 40 * GB
            await big
        }
    })
    assert.equal(order.at(-1), "big")
})

void test("a nested head that waits for memory outside the governor does not hold the small commands of others either", async () => {
    // The terraform case: a running check asks for more than the machine can free, and every other lane waited behind it.
    let free = 20 * GB
    const on: Governed = { ...host, totalMb: 64 * GB, freeMb: () => free, rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 24 * GB } } } }
    const order: string[] = []
    const started = gate()
    await stderrOf(async () => {
        const check = governed(on, "build", "check", state, {}, async () => {
            const child = run(on, "eslint", "big child", order)
            started.open()
            await child
        })
        await started.wait
        await pause(200)
        const small = run(on, "install", "small", order)
        await Promise.race([small, pause(5000)])
        try {
            assert.deepEqual(order, ["small"])
        } finally {
            free = 40 * GB
            await Promise.all([check, small])
        }
    })
    assert.deepEqual(order, ["small", "big child"])
})

void test("a large head is not starved by small commands that keep passing it, although they take more than they reserve", async () => {
    // 26 GiB free on an idle machine, a head of 24 GiB. Each small command reserves 3 GiB and takes 6, so while one runs the head looks as if it could not fit
    // even on an emptied queue, and the next small one passes: with a steady supply of them the head never started.
    let taken = 0
    let supply = true
    const on: Governed = {
        ...host, totalMb: 64 * GB, freeMb: () => 26 * GB - taken,
        rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 24 * GB } }, coordinator: { ...must(host.rules.coordinator), outside: { passSeconds: 1, drainSeconds: 1 } } },
    }
    const order: string[] = []
    const stream = async (name: string): Promise<void> => {
        for (let index = 0; supply; index += 1) {
            await governed(on, "install", `${name} ${String(index)}`, state, {}, async () => {
                order.push("small")
                taken += 6 * GB
                await pause(400)
                taken -= 6 * GB
            })
        }
    }
    await stderrOf(async () => {
        const streams = [stream("a")]
        await pause(200)
        streams.push(stream("b"))
        await pause(100)
        const big = run(on, "eslint", "big", order)
        await Promise.race([big, pause(8000)])
        const inTime = order.includes("big")
        const before = order.length
        supply = false
        await Promise.all([...streams, big])
        assert.ok(before > 2, "small commands did pass while the head could not fit")
        assert.ok(inTime, "the head started while the supply of small commands went on")
    })
})

void test("with nothing at work, a head too large for the memory the host has lets the commands that fit pass at every poll, and starts once memory comes free", async () => {
    // The jam of 2026-12-24 05:08-05:29: nothing ran, a 14 GiB test head could not fit in the 7.7 GB available, and 13 commands that fit waited 21 minutes.
    // A drain window (here from 0.3 s of every 0.3 + 30 s) holds nothing new back while no command is at work: it would only hold the queue.
    let free = 7700
    const on: Governed = {
        ...host, totalMb: 64 * GB, freeMb: () => free,
        rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 14 * GB } }, coordinator: { ...must(host.rules.coordinator), backfillSeconds: 0, outside: { passSeconds: 0.3, drainSeconds: 30 } } },
    }
    const order: string[] = []
    await stderrOf(async () => {
        const big = run(on, "eslint", "big", order)
        await pause(200)
        try {
            for (let index = 0; index < 4; index += 1) {
                // One after another, past the pass window: each finds nothing at work and the head no closer to fitting.
                await Promise.race([run(on, "install", `small ${String(index)}`, order), pause(3000)])
                await pause(150)
            }
            assert.deepEqual(order, ["small 0", "small 1", "small 2", "small 3"])
        } finally {
            free = 20 * GB
            await big
        }
    })
    assert.equal(order.at(-1), "big")
})

void test("a waiting coordinator is no command at work: the commands that fit pass a head too large while only the commands that started them run", async () => {
    let free = 7700
    const on: Governed = {
        ...host, totalMb: 64 * GB, freeMb: () => free,
        rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 14 * GB } }, coordinator: { ...must(host.rules.coordinator), backfillSeconds: 0, outside: { passSeconds: 0.3, drainSeconds: 30 } } },
    }
    const order: string[] = []
    const started = gate()
    await stderrOf(async () => {
        const check = governed(on, "build", "check", state, {}, async () => {
            const child = run(on, "eslint", "big child", order)
            started.open()
            await child
        })
        await started.wait
        await pause(600)
        const small = run(on, "install", "small", order)
        await Promise.race([small, pause(3000)])
        try {
            assert.deepEqual(order, ["small"], "past the pass window, with only the check that waits for its child running")
        } finally {
            free = 20 * GB
            await Promise.all([check, small])
        }
    })
    assert.deepEqual(order, ["small", "big child"])
})

void test("a head that running commands will make room for keeps its turn", async () => {
    let held = 0
    const on: Governed = { ...host, totalMb: 64 * GB, freeMb: () => 26 * GB - held, rules: { ...host.rules, caps: { ...host.rules.caps, eslint: { capMb: 24 * GB } } } }
    const order: string[] = []
    const holder = gate()
    await stderrOf(async () => {
        held = 3 * GB
        const first = run(on, "install", "runs", order, holder.wait.then(() => { held = 0 }))
        await pause(150)
        const big = run(on, "eslint", "big", order)
        await pause(150)
        const small = run(on, "install", "small", order)
        await pause(300)
        try {
            assert.deepEqual(order, ["runs"])
        } finally {
            holder.open()
            await Promise.all([first, big, small])
        }
    })
    assert.deepEqual(order, ["runs", "big", "small"])
})

void test("the status names what holds the head, not a start that does not come", () => {
    const on = { ...rules, ramReserveMb: 0, pageBudgetMb: 0 }
    const load = admission(on, { used: 0, weight: 24 * GB, what: "big", budget: memoryBudget(on, 20 * GB, null, 0, 0, 0, 64 * GB), totalMb: 64 * GB })
    assert.equal(load.admits, false)
    assert.match(headTurn(load), /MiB/u)
    assert.doesNotMatch(headTurn(load), /next poll/u)
    assert.equal(headTurn({ ...load, pressure: false }), "admitted at its next poll")
})

void test("private overrides merge fields, absent settings fall back, broken settings refuse", () => {
    const dir = mkdtempSync(join(state, "config-"))
    const file = join(dir, "resources.yaml")
    assert.equal(runtimeConfig("resources.yaml", dir).memoryLimitMb, 81920)
    writeFileSync(file, "memoryLimitMb: 2")
    const merged = runtimeConfig("resources.yaml", dir)
    assert.equal(merged.memoryLimitMb, 2)
    assert.equal(merged.pageBudgetMb, 16384)
    writeFileSync(file, "memoryLimitMb: [")
    assert.throws(() => runtimeConfig("resources.yaml", dir), /resources.yaml/)
})

void test("rolling demand averages the last five peaks with one 20 percent margin", () => {
    const observation = { peakMb: 5000, success: true, oom: false, heapMb: 8192 }
    assert.deepEqual(nextDemand([], 8192, observation, 1.2, 5), { peaks: [5000], mb: 6000 })
    assert.deepEqual(nextDemand([9000, 4000, 5000, 5000, 6000], 9000, observation, 1.2, 5), { peaks: [4000, 5000, 5000, 6000, 5000], mb: 6000 })
    assert.equal(nextDemand([5000], 6000, { ...observation, peakMb: 7000 }, 1.2, 5)?.mb, 7200)
    assert.equal(nextDemand([], 8192, { ...observation, success: false }, 1.2, 5), undefined)
    assert.equal(nextDemand([], 8192, { ...observation, peakMb: null }, 1.2, 5), undefined)
    assert.deepEqual(nextDemand([100], 8192, { ...observation, success: false, oom: true }, 1.2, 5), { peaks: [], mb: 9831 })
})

void test("hook commands never train the full check budget or persist arguments in its label", () => {
    const app = mkdtempSync(join(state, "app-hook-"))
    mkdirSync(join(app, ".starcistacks"))
    writeFileSync(join(app, ".starcistacks", "application-stacks.yaml"), "schema: starci/application-stacks\nstacks: {}\n")
    const check = (args: string[]) => must(demandFor(app, "check", coordinatorLabel("app check", args), 8192))
    const keys = new Set([check([]).key])
    for (const flag of ["--profile", "--staged", "--ratchet"]) {
        assert.equal(coordinatorLabel("app check", [flag, "--gate", "lint"]), "app check " + flag)
        const hook = check([flag])
        keys.add(hook.key)
        withCore((db) => recordDemand(db, hook, { peakMb: 150, success: true, oom: false, heapMb: 8192 }, 1.2, 5))
        assert.equal(check([flag]).estimateMb, 180)
    }
    assert.equal(keys.size, 4)
    assert.equal(check(["--env", "local"]).estimateMb, 8192)
    assert.equal(coordinatorLabel("lane gate", ["--profile", "app"]), "lane gate")
})

void test("the same app shares a budget across runs and isolates other apps, folders, tools and pools", async () => {
    const app = mkdtempSync(join(state, "app-"))
    const other = mkdtempSync(join(state, "other-"))
    const yaml = "schema: starci/application-stacks\n# keep the stack intact\nstacks: {}\n"
    for (const root of [app, other]) {
        mkdirSync(join(root, ".starcistacks"))
        writeFileSync(join(root, ".starcistacks", "application-stacks.yaml"), yaml)
        mkdirSync(join(root, "be"))
        mkdirSync(join(root, "fe"))
    }
    const get = (root = app, side = "be", kind = "eslint", workers?: number) => must(demandFor(join(root, side), kind, "lint", 8192, workers))
    const task = get()
    assert.equal(task.estimateMb, 8192)
    withCore((db) => recordDemand(db, task, { peakMb: 4067, success: true, oom: false, heapMb: 8192 }, 1.2, 5))
    assert.equal(get().estimateMb, 4881)
    assert.equal(get(other).estimateMb, 8192)
    assert.equal(get(app, "fe").estimateMb, 8192)
    const lint = (label: string) => must(demandFor(join(app, "fe"), "eslint", "app check lint " + label, 8192))
    const styles = lint("stylelint fe")
    assert.equal(styles.key, "stylelint.fe.no-cache")
    assert.equal(must(demandFor(join(app, "fe"), "eslint", "stylelint slot run npm: npx stylelint", 8192)).key, styles.key)
    withCore((db) => recordDemand(db, styles, { peakMb: 81, success: true, oom: false, heapMb: 8192 }, 1.2, 5))
    assert.equal(lint("stylelint fe").estimateMb, 98)
    assert.equal(lint("eslint fe chunk 1/7").estimateMb, 8192)
    assert.equal(lint("eslint fe chunk 7/7").key, "eslint.fe.no-cache")
    assert.equal(get(app, "be", "tsc").estimateMb, 8192)
    assert.notEqual(get(app, "be", "test", 2).key, get(app, "be", "test", 8).key)
    await governed(host, "eslint", "lint", join(app, "be"), {}, () => {
        assert.equal(heavySlots().at(0)?.weight, 4881)
        assert.equal(heavySlots().at(0)?.projectId, task.project)
        return Promise.resolve()
    })
    const sample = memorySamples(1)[0]
    assert.equal(sample?.job, task.key)
    assert.equal(sample.projectId, task.project)
    assert.equal(get(app, "fe").project, task.project)
    assert.notEqual(get(other).project, task.project)
    assert.doesNotMatch(task.project, /[\\/]/u)
    syncMemory(task)
    assert.equal(readFileSync(task.file, "utf8"), yaml)
})

void test("a warm measurement never seeds cold work, and scoped YAML round-trips without raw labels", () => {
    const root = mkdtempSync(join(state, "budget-"))
    const file = join(root, ".starcistacks", "application-stacks.yaml")
    mkdirSync(dirname(file))
    const yaml = "schema: starci/application-stacks\nheavyMemoryMiB:\n  eslint.fe: 512\n  eslint:\n    be:\n      cache: 3100\n"
    writeFileSync(file, yaml)
    const demand = (mode: "cache" | "no-cache") => must(demandFor(join(root, "fe"), "eslint", "lint", 8192, undefined, mode))
    assert.equal(demand("no-cache").estimateMb, 8192)
    const warm = demand("cache")
    withCore((db) => recordDemand(db, warm, { peakMb: 500, success: true, oom: false, heapMb: 8192 }, 1.2, 5))
    assert.equal(demand("cache").estimateMb, 600)
    assert.equal(demand("no-cache").estimateMb, 8192)
    const doc = parseDocument(yaml)
    const rows = [{ job: "eslint.fe.unknown", mb: 121 }, { job: "eslint.fe", mb: 123 }, { job: "eslint.fe.cache", mb: 600 }, { job: "eslint.fe.no-cache", mb: 9000 }, { job: "test.be.cache.w2.0123", mb: 4200 }]
    const block = must(memoryBlock(doc, rows))
    assert.deepEqual(parseDocument(block).toJS(), { heavyMemoryMiB: { eslint: { fe: { cache: 600, "no-cache": 9000 }, be: { cache: 3100 } }, test: { be: { cache: { "w2.0123": 4200 } } } } })
    assert.equal(memoryBlock(parseDocument(block), rows), undefined)
    writeFileSync(file, "schema: starci/application-stacks\n" + block)
    assert.equal(demand("no-cache").estimateMb, 9000)
})

void test("the page fraction uses the measured allocation and the machine cap", () => {
    const budget = (page: number) => memoryBudget(rules, 64 * GB, 128 * GB, 0, 0, 0, 64 * GB, page)
    assert.equal(budget(62 * GB).cap, 81408)
    assert.equal(budget(100 * GB).cap, 81920)
    assert.equal(budget(0).cap, 65536)
    assert.equal(budget(62 * GB).free, 65024)
})

void test("a gate refusal is a failed run even when the coordinator returns normally", async () => {
    await withCoordinator("gate", "verdict", state, () => Promise.resolve({ ok: false }), small)
    const sample = memorySamples(1)[0]
    assert.equal(sample?.failed, true)
    assert.equal(sample.exitCode, null)
})
