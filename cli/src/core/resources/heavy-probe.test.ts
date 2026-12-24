// The probe of the heavy governor: a command nothing measured starts at once to be measured, and is stopped and queued again at its limit.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import { coldJudgement, demandFor, recordDemand, recordPartial } from "./memory-history.js"
import { HEAVY_PARENTS_ENV, HOST_HELD, governed, heavySlots, kindWeights, loadHeavyRules, machineWorkers, memoryBudget, memorySamples, physicalCapMb, readHeavyRules, testRunSizing, withHeavyBound, type Governed, type HeavyKind, type HeavyRules } from "./heavy.js"
import { candidateConfig } from "../config/runtime-config.js"
import { captureTool, pidAlive, type RunOptions, type ToolRun } from "../../shared/exec.js"
import { withCore } from "../state/store.js"

const state = mkdtempSync(join(tmpdir(), "starci-probe-"))
process.env.STARCI_LOCAL_ROOT = state
Reflect.deleteProperty(process.env, HEAVY_PARENTS_ENV)
delete process.env.CI

test.after(() => {
    rmSync(state, { recursive: true, force: true })
})

const GB = 1024
const defaults = loadHeavyRules(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops"))
const probe = { minFreeMb: 8192, maxSeconds: 4, margin: 1.5, kinds: ["tsc", "eslint", "test"] as ("tsc" | "eslint" | "test" | "build")[] }
const rules: HeavyRules = { ...defaults, ramReserveMb: 0, pageBudgetMb: 0, pollSeconds: 0.05, probe }

/** A host of `free` MiB free RAM and 16 GiB installed, whose readings a spec may move. */
const hostOf = (reading: { free: number; commit?: number }, over: Partial<HeavyRules> = {}, watch?: () => Promise<number | null>): Governed => ({
    rules: { ...rules, ...over },
    freeMb: () => reading.free,
    totalMb: 16 * GB,
    ...(reading.commit === undefined ? {} : { commitMb: () => reading.commit ?? null }),
    ...(watch === undefined ? {} : { watchCommitMb: watch }),
})

/** A git repository of its own, so every command in it has a history of its own. */
const repository = (name: string): string => {
    const root = mkdtempSync(join(state, `${name}-`))
    spawnSync("git", ["init", "-q"], { cwd: root })
    return root
}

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

/**
 * A real node process that holds `mb` MiB for `seconds` and starts a grandchild of its own that holds 32 MiB for a minute, whose pid it writes to `pidFile`:
 * a tree a stop must take whole.
 */
const holder = (mb: number, seconds: number, pidFile: string, options: RunOptions, cwd: string): Promise<ToolRun> => {
    const grandchild = "const k = Buffer.alloc(32 * 1048576, 1); setTimeout(() => k.length, 60000)"
    const code = `const fs = require("node:fs"); const { spawn } = require("node:child_process"); const keep = Buffer.alloc(${String(mb)} * 1048576, 1); const child = spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" }); fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid)); setTimeout(() => { child.kill(); process.stdout.write(String(keep.length)) }, ${String(seconds * 1000)})`
    return captureTool(process.execPath, ["-e", code], cwd, options)
}

/** The newest heavy-memory event of `label`'s job. */
const sampleOf = (job: string): ReturnType<typeof memorySamples>[number] & { readonly probe?: string; readonly nextMb?: number } => must(memorySamples(50).find((one) => one.job === job))

/** The history row of `job`. */
const historyOf = (job: string): { readonly peaks: number[]; readonly mb: number; readonly partial: unknown } | undefined => withCore((db) => {
    const row = db.prepare("SELECT peaks, mb, partial FROM heavy_history WHERE job = ?").get(job)
    return row === undefined ? undefined : { peaks: JSON.parse(String(row.peaks)) as number[], mb: Number(row.mb), partial: row.partial }
})

const jobOf = (root: string, kind: HeavyKind, label: string): string => must(demandFor(root, kind, label, 1, undefined, "no-cache", rules.coordinator?.cold)).key

void test("of two commands nothing measured, only one probes: the other waits in the queue on its cold estimate, and probes once the seat is free", async () => {
    const root = repository("two")
    const on = { ...hostOf({ free: 20 * GB }), totalMb: 12 * GB }
    const first = gate()
    const second = gate()
    const seen: { readonly label: string; readonly probe: boolean }[] = []
    const run = (label: string, hold: Promise<void>): Promise<void> => governed(on, "tsc", label, root, {}, async () => {
        seen.push({ label, probe: must(heavySlots().find((row) => row.label === label)).probe })
        await hold
    })
    const one = run("alpha typecheck", first.wait)
    await sleep(200)
    const two = run("beta typecheck", second.wait)
    await sleep(300)
    const rows = heavySlots()
    assert.deepEqual(rows.map((row) => [row.label, row.state, row.probe]), [["alpha typecheck", "running", true], ["beta typecheck", "waiting", false]])
    // Its cold weight (the tsc cap) does not fit beside the probe's on 12 GiB, and the probe seat is taken.
    assert.equal(must(rows[1]).weight, rules.caps.tsc.capMb)
    first.open()
    await one
    await sleep(300)
    second.open()
    await two
    assert.deepEqual(seen, [{ label: "alpha typecheck", probe: true }, { label: "beta typecheck", probe: true }])
})

void test("under probe.minFreeMb free nothing probes; at it a probe starts past the sum, and no RAM reserve is subtracted", async () => {
    const root = repository("floor")
    // A cold weight of 12 GiB (the tsc cap here; a test run's weight would follow the cores of the machine) is over 8 GiB: only a probe starts it on 8 GiB free.
    const ran: number[] = []
    const work = (free: number, reserve: number): Promise<void> => governed(hostOf({ free }, { ramReserveMb: reserve, caps: { ...rules.caps, tsc: { capMb: 12 * GB } } }), "tsc", `gamma typecheck ${String(free)}`, root, {}, () => {
        ran.push(free)
        return Promise.resolve()
    })
    await stderrOf(async () => {
        await assert.rejects(withHeavyBound(300, undefined, () => work(8191, 0)), (error: { code?: string }) => error.code === HOST_HELD)
    })
    // A reserve of 4 GiB would leave a queued command 4 GiB of the 8 free; the probe judges the 8 GiB as they are.
    await work(8192, 4 * GB)
    assert.deepEqual(ran, [8192])
    assert.equal(heavySlots().length, 0)
})

void test("a probe that ends before its limit is a finished run: its answer kept, its true peak recorded, never run again", async () => {
    const root = repository("finished")
    const label = "delta typecheck"
    const job = jobOf(root, "tsc", label)
    let calls = 0
    const answer = await governed(hostOf({ free: 20 * GB }, { probe: { ...probe, maxSeconds: 20 } }), "tsc", label, root, {}, (held) => {
        calls++
        // Long enough for the process table to be sampled (its reader starts in about a second on Windows).
        return holder(96, 5, join(root, "pid"), held.options, root)
    })
    assert.equal(calls, 1)
    assert.equal(answer.exitCode, 0)
    assert.equal(answer.stdout, String(96 * 1048576))
    const sample = sampleOf(job)
    assert.equal(sample.probe, "finished")
    const peak = must(sample.peakMb)
    assert.ok(peak >= 96, `the tree held ${String(peak)} MiB`)
    const row = must(historyOf(job))
    assert.deepEqual(row.peaks, [peak])
    assert.notEqual(row.partial, 1)
    assert.equal(must(demandFor(root, "tsc", label, 1, undefined, "no-cache", rules.coordinator?.cold)).unmeasured, undefined, "measured now: never a probe again")
})

void test("a probe stopped at its limit loses its whole tree, goes back to the queue booked at its peak times the margin, and its first complete run replaces that figure", async () => {
    const root = repository("stopped")
    const label = "epsilon typecheck"
    const job = jobOf(root, "tsc", label)
    const pidFile = join(root, "grandchild")
    const pids: number[] = []
    const rows: { readonly weight: number; readonly probe: boolean }[] = []
    let during: ReturnType<typeof historyOf>
    // Read as the stopped run queues again: Windows hands a freed pid to a new process within seconds, so a later look could find another program.
    let gone: { readonly child: boolean; readonly grandchild: boolean } | undefined
    let calls = 0
    const text = await stderrOf(async () => {
        const answer = await governed(hostOf({ free: 20 * GB }), "tsc", label, root, { onSpawn: (pid) => { pids.push(pid) } }, async (held) => {
            calls++
            const row = must(heavySlots().find((one) => one.label === label))
            rows.push({ weight: row.weight, probe: row.probe })
            if (calls === 1) return holder(160, 30, pidFile, held.options, root)
            during = historyOf(job)
            gone = { child: !pidAlive(must(pids[0])), grandchild: !pidAlive(Number(readFileSync(pidFile, "utf8"))) }
            return holder(64, 5, join(root, "second"), held.options, root)
        })
        assert.equal(answer.exitCode, 0, "the answer is the complete run's")
    })
    assert.equal(calls, 2)
    assert.deepEqual(gone, { child: true, grandchild: true }, "the stopped tree is gone, its grandchild too")
    const stopped = must(memorySamples(50).find((one) => one.job === job && (one as { probe?: string }).probe === "time")) as { readonly peakMb: number | null; readonly nextMb?: number }
    const booked = Math.ceil(must(stopped.peakMb) * probe.margin)
    assert.equal(stopped.nextMb, booked)
    assert.deepEqual(rows, [{ weight: rules.caps.tsc.capMb, probe: true }, { weight: booked, probe: false }])
    assert.deepEqual(during, { peaks: [], mb: booked, partial: 1 }, "while it runs again the stopped figure is its estimate, marked partial")
    assert.match(text, new RegExp(`${label} ran as a probe until the probe's limit of 4 s \\(peak \\d+ MiB\\); it runs again, booked at ${String(booked)} MiB`, "u"))
    const complete = sampleOf(job)
    assert.equal(complete.probe, undefined)
    const row = must(historyOf(job))
    assert.deepEqual(row.peaks, [must(complete.peakMb)], "replaced, never averaged with the stopped figure")
    assert.notEqual(row.partial, 1)
})

void test("a probe is never stopped for the free RAM it takes, only by the commit floor, and then runs again", async () => {
    const root = repository("growth")
    const reading = { free: 20 * GB }
    // The free RAM falls to nothing while it runs (the probe grew past 8 GiB into the page file): it finishes all the same.
    let calls = 0
    await governed(hostOf(reading, { probe: { ...probe, maxSeconds: 20 } }), "eslint", "zeta lint", join(root), {}, async (held) => {
        calls++
        reading.free = 100
        const run = await holder(32, 1, join(root, "pid"), held.options, root)
        reading.free = 20 * GB
        return run
    })
    assert.equal(calls, 1)
    // The free commit falls under heavy.commitFloorMb: the probe is stopped and queued again, and admitted once the commit is back.
    const other = join(root, "other")
    mkdirSync(other)
    const commit = { free: 20 * GB, commit: 20 * GB }
    let watched = 0
    const watch = (): Promise<number | null> => {
        watched++
        return Promise.resolve(watched === 2 ? 4 * GB : commit.commit)
    }
    const probes: boolean[] = []
    const text = await stderrOf(async () => {
        await governed(hostOf(commit, { commitFloorMb: 8 * GB, probe: { ...probe, maxSeconds: 20 } }, watch), "eslint", "eta lint", other, {}, (held) => {
            probes.push(must(heavySlots().find((row) => row.label === "eta lint")).probe)
            return holder(32, probes.length === 1 ? 30 : 0.5, join(other, String(probes.length)), held.options, other)
        })
    })
    assert.deepEqual(probes, [true, false])
    assert.match(text, /eta lint ran as a probe until the free commit fell under heavy\.commitFloorMb/u)
    assert.equal(sampleOf(jobOf(other, "eslint", "eta lint")).probe, undefined)
    assert.ok(memorySamples(50).some((one) => (one as { probe?: string }).probe === "commit"))
})

void test("an install, a compose up, a server, a world suite and a kind probe.kinds leaves out are never probed", async () => {
    const root = repository("never")
    // Each needs more than the 4 GiB the host has: a probe would start it at once, the queue holds it.
    const on = hostOf({ free: 4 * GB + 512 }, { caps: { ...rules.caps, install: { capMb: 6 * GB }, tsc: { capMb: 6 * GB } }, tools: { "docker-compose-up": 6 * GB }, probe: { ...probe, minFreeMb: 4 * GB } })
    const tries: { readonly kind: HeavyKind; readonly label: string; readonly options: RunOptions }[] = [
        { kind: "install", label: "npm ci theta", options: {} },
        { kind: "tsc", label: "docker compose up iota", options: { program: "docker-compose-up" } },
        { kind: "tsc", label: "kappa served", options: { server: true } },
        { kind: "test", label: "npm run test:integration", options: { restartable: false } },
        { kind: "tsc", label: "lambda typecheck", options: { restartable: false } },
    ]
    for (const one of tries) {
        const text = await stderrOf(async () => {
            await assert.rejects(withHeavyBound(250, undefined, () => governed(on, one.kind, one.label, root, one.options, () => Promise.resolve())), (error: { code?: string }) => error.code === HOST_HELD)
        })
        assert.match(text, new RegExp(`${one.label.replaceAll(/[.:]/gu, ".")} waits for memory`, "u"))
    }
    await stderrOf(async () => {
        await assert.rejects(withHeavyBound(250, undefined, () => governed(hostOf({ free: 4 * GB + 512 }, { caps: { ...rules.caps, tsc: { capMb: 6 * GB } }, probe: { ...probe, minFreeMb: 4 * GB, kinds: ["eslint"] } }), "tsc", "mu typecheck", root, {}, () => Promise.resolve())), (error: { code?: string }) => error.code === HOST_HELD)
    })
    // probe.kinds names only kinds whose stop is clean: an install is refused there.
    candidateConfig.run({ name: "resources.yaml", data: { probe: { kinds: ["install"] } } }, () => {
        assert.throws(() => readHeavyRules(), /probe/u)
    })
    candidateConfig.run({ name: "resources.yaml", data: { probe: { maxSeconds: 60 } } }, () => {
        assert.deepEqual(readHeavyRules().probe, { minFreeMb: 8192, maxSeconds: 60, margin: 1.5, kinds: ["tsc", "eslint", "test"] })
    })
})

void test("nothing changes on a CI runner: a command nothing measured runs to its end, unstopped, and takes no row", async () => {
    const root = repository("ci")
    process.env.CI = "true"
    try {
        let calls = 0
        const answer = await governed(hostOf({ free: 20 * GB }, { probe: { ...probe, maxSeconds: 0.3 } }), "tsc", "nu typecheck", root, {}, (held) => {
            calls++
            assert.equal(heavySlots().length, 0)
            return holder(16, 1, join(root, "pid"), held.options, root)
        })
        assert.equal(calls, 1)
        assert.equal(answer.exitCode, 0)
    } finally {
        delete process.env.CI
    }
})

void test("the figure of a stopped probe is a first estimate only: it never lowers a reading, never enters the average and is no family evidence", () => {
    const root = repository("partial")
    const cold = must(rules.coordinator?.cold)
    const demand = must(demandFor(root, "build", "npm run build packages/one", 4096, undefined, "no-cache", cold))
    assert.equal(demand.unmeasured, true)
    withCore((db) => {
        assert.equal(recordPartial(db, demand, 900), 900)
        assert.equal(recordPartial(db, demand, 600), 900, "a later stop never lowers it")
    })
    const again = must(demandFor(root, "build", "npm run build packages/one", 4096, undefined, "no-cache", cold))
    assert.equal(again.estimateMb, 900)
    assert.equal(again.unmeasured, undefined)
    // Another command of the family takes no evidence from a partial figure: it stays unmeasured, on the cold default.
    const sibling = must(demandFor(root, "build", "npm run build packages/two", 4096, undefined, "no-cache", cold))
    assert.equal(sibling.unmeasured, true)
    assert.equal(sibling.estimateMb, 4096)
    const partialRow = { job: "build.root.no-cache.0123456789ab", family: "aaaa", peaks: "[]", mb: 9000, partial: 1 }
    assert.deepEqual(coldJudgement([partialRow], { tool: "build", scope: "root", mode: "no-cache", pool: "", family: "aaaa" }, 4096, cold), { mb: 9000, evidence: false }, "it may raise the folder's default, never stand as evidence")
    withCore((db) => recordDemand(db, again, { peakMb: 500, success: true, oom: false, heapMb: 4096 }, 1.2, 5))
    const replaced = must(demandFor(root, "build", "npm run build packages/one", 4096, undefined, "no-cache", cold))
    assert.equal(replaced.estimateMb, 600, "the first complete run replaces it: 500 times 1.2, not an average with 900")
})

void test("with no RAM reserve the cold weights, the capacity, the test sizing and the budget hold", () => {
    const zero = { ...defaults, ramReserveMb: 0 }
    const reserved = { ...defaults, ramReserveMb: 16384 }
    assert.deepEqual(kindWeights(zero, 28), kindWeights(reserved, 28), "a cold weight is a kind's cap, never the reserve")
    assert.equal(physicalCapMb(zero, 64 * GB), physicalCapMb(reserved, 64 * GB))
    const factor = must(defaults.coordinator).safetyFactor
    assert.equal(machineWorkers(zero, 64 * GB), Math.floor((64 * GB / factor - defaults.testRun.parentMb) / defaults.testRun.workerMb))
    assert.equal(machineWorkers(zero, 4 * GB), 1, "a small host still runs one worker")
    assert.ok(testRunSizing(zero, 28, machineWorkers(zero, 64 * GB)).workers <= 27)
    const budget = memoryBudget(zero, 10 * GB, null, 0, 0, 2 * GB, 64 * GB, 0)
    assert.equal(budget.physical, 8 * GB, "the free RAM less only the commands just admitted")
    assert.equal(memoryBudget(zero, 1 * GB, null, 0, 0, 2 * GB, 64 * GB, 0).physical, 0, "never under zero")
})
