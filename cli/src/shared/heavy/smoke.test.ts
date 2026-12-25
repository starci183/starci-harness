// The smoke: a command nothing measured starts at once to be measured, and is stopped and run again for real at its limit.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { setTimeout } from "node:timers/promises"
import { captureGitSync } from "../git.js"
import { peakProbe } from "../peak-rss.js"
import { withCore } from "../state/store.js"
import { demandFor, memorySamples } from "./figure.js"
import { runOn } from "./index.js"
import type { RunRequest, RunResult } from "./index.js"
import { firstRun, smokeBar, smokeBookingMb } from "./smoke.js"
import { doorOn, ownStore, readAs, rulesOf, steadyMachine } from "./virtual-host-fixture.js"
import type { Reading } from "./virtual-host-fixture.js"

const store = ownStore("starci-smoke-")
test.after(store.remove)

const smoke = { minFreeMb: 8192, maxSeconds: 1, margin: 1.5, kinds: ["tsc", "eslint", "test", "build"] as ("tsc" | "eslint" | "test" | "build")[] }
const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

/** A git repository of its own, so every command in it has a history of its own. */
const repository = (name: string): string => {
    const root = mkdtempSync(join(store.dir, `${name}-`))
    captureGitSync(["init", "-q"], root)
    return root
}

/**
 * A node process that holds `mb` MiB until the file `go` is there, and starts a grandchild that holds 32 MiB and writes a beat to `beats` ten times a second: a
 * tree a stop must take whole. A pid would not tell: Windows gives a dead one to another process within seconds.
 */
const holder = (mb: number, dir: string): readonly string[] => {
    const grandchild = `const k = Buffer.alloc(32 * 1048576, 1); setInterval(() => require("node:fs").appendFileSync(${JSON.stringify(join(dir, "beats"))}, k.length ? "x" : ""), 100)`
    return [process.execPath, "-e", `const keep = Buffer.alloc(${String(mb)} * 1048576, 1); const child = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" }); const ask = setInterval(() => { if (!require("node:fs").existsSync(${JSON.stringify(join(dir, "go"))})) return; clearInterval(ask); child.kill(); process.stdout.write(String(keep.length)) }, 50)`]
}

/** How long the beat of a `holder` in `dir` is. */
const beats = (dir: string): number => (existsSync(join(dir, "beats")) ? statSync(join(dir, "beats")).size : 0)

/** A command that ends at once when it is started again (`again` says so), and never before. */
const endsAgain = (dir: string): Pick<RunRequest, "argv" | "onStart"> => {
    let starts = 0
    return {
        argv: [process.execPath, "-e", 'if (require("node:fs").existsSync("again")) console.log("complete"); else setTimeout(() => {}, 600000)'],
        onStart: () => { if (++starts === 2) writeFileSync(join(dir, "again"), "") },
    }
}

interface RunRow {
    readonly id: unknown
    readonly state: unknown
    readonly mode: unknown
    readonly reserved_mb: unknown
    readonly peak_mb: unknown
    readonly retry_of: unknown
    readonly figure_source: unknown
}
const runsOf = (label: string): RunRow[] => withCore((db) => db.prepare("SELECT id, state, mode, reserved_mb, peak_mb, retry_of, figure_source FROM runs WHERE label = ? ORDER BY rowid").all(label)) as unknown as RunRow[]
const historyOf = (root: string, kind: string, label: string): { readonly peaks: number[]; readonly mb: number; readonly partial: unknown } | undefined => {
    const { key } = must(demandFor({ cwd: root, kind, label, fallback: 1 }, rulesOf().cold))
    return withCore((db) => {
        const row = db.prepare("SELECT peaks, mb, partial FROM heavy_history WHERE job = ?").get(key)
        return row === undefined ? undefined : { peaks: JSON.parse(String(row.peaks)) as number[], mb: Number(row.mb), partial: row.partial }
    })
}

void test("a smoke that ends before its limit is a finished run: its answer kept, its peak recorded, one row, never smoked again", async () => {
    const root = repository("finished")
    // Really measured. It ends once this process has seen its tree four times, however slowly the host answers: the run reads the same table.
    const seen = async (pid: number): Promise<void> => {
        for (let samples = 0; samples < 4;) {
            const probe = peakProbe(5000)
            probe.start(pid)
            await setTimeout(500)
            samples += probe.finish().samples
        }
        writeFileSync(join(root, "go"), "")
    }
    let watching: Promise<void> | undefined
    const request: RunRequest = { kind: "tsc", label: "finished typecheck", cwd: root, argv: holder(96, root), onSpawn: (pid) => { watching = seen(pid) } }
    const door = doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 600 }, sampleSeconds: 0.25 }))
    const ran = await runOn(door, request)
    await watching
    assert.deepEqual([ran.state, ran.exitCode, ran.stdout], ["passed", 0, String(96 * 1_048_576)])
    const peak = must(ran.peakMb)
    assert.ok(peak >= 96, `the tree held ${String(peak)} MiB`)
    assert.deepEqual(runsOf(request.label).map((row) => [row.state, row.mode, row.figure_source, row.peak_mb]), [["passed", "smoke", "cap", peak]])
    assert.deepEqual(must(historyOf(root, "tsc", request.label)).peaks, [peak])
    const demand = demandFor({ cwd: root, kind: "tsc", label: request.label, fallback: 8192 }, rulesOf().cold)
    assert.equal(must(demand).source, "history")
    assert.equal(firstRun(request, rulesOf(), demand), undefined)
})

void test("a run a loaded host read too seldom leaves a first figure with the smoke's margin, and is not smoked for ever", async () => {
    const root = repository("sparse")
    const door = doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 600 }, shortRun: { mb: 1024, maxMs: 1 } }), undefined, readAs({ peak: 300, samples: 2 }, { peak: 280, samples: 1 }, { peak: 310, samples: 9 }, { peak: 900, samples: 1 }))
    const run = (): Promise<RunResult> => runOn(door, { kind: "tsc", label: "sparse typecheck", cwd: root, argv: [process.execPath, "-e", ""] })
    await run()
    assert.deepEqual(historyOf(root, "tsc", "sparse typecheck"), { peaks: [], mb: 450, partial: 1 })
    await run()
    assert.equal(must(historyOf(root, "tsc", "sparse typecheck")).mb, 450, "a second look as poor does not lower it")
    await run()
    assert.deepEqual(historyOf(root, "tsc", "sparse typecheck"), { peaks: [310], mb: 372, partial: null }, "the first good one replaces it")
    await run()
    assert.equal(must(historyOf(root, "tsc", "sparse typecheck")).mb, 372, "and a poor one says nothing beside good ones")
    assert.deepEqual(runsOf("sparse typecheck").map((row) => [row.mode, row.figure_source, row.reserved_mb]), [["smoke", "cap", 8192], ["real", "partial", 450], ["real", "partial", 450], ["real", "history", 372]])
})

void test("a run that ended before anything read it leaves a first figure, never its kind's cap for good", async () => {
    const root = repository("unread")
    const unread = { peak: undefined, samples: 0 }
    const run = async (label: string, given: Parameters<typeof steadyMachine>[0], ...seen: readonly Reading[]): Promise<void> => {
        const door = doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 600 }, shortRun: { mb: 1024, maxMs: 1 }, ...given }), undefined, readAs(...seen))
        await seen.reduce<Promise<unknown>>((before) => before.then(() => runOn(door, { kind: "appBuild", label, cwd: root, argv: [process.execPath, "-e", ""] })), Promise.resolve())
    }
    await run("unread step", { sampleSeconds: 60 }, unread, unread, { peak: 78, samples: 3 })
    assert.deepEqual(runsOf("unread step").map((row) => [row.figure_source, row.reserved_mb]), [["cap", 12_288], ["partial", 1024], ["partial", 1024]])
    assert.deepEqual(historyOf(root, "appBuild", "unread step"), { peaks: [78], mb: 94, partial: null }, "the first good reading replaces it")
    // A run the host answered nothing about for a whole interval is no short run: what it took is unknown, so its cap stands.
    await run("unread for long", { sampleSeconds: 0.001 }, unread)
    assert.equal(historyOf(root, "appBuild", "unread for long"), undefined)
})

void test("a smoke stopped at its limit runs again for real at its peak with the margin, and that run replaces the figure", async () => {
    const root = repository("stopped")
    const label = "stopped typecheck"
    const door = doorOn(steadyMachine({ smoke }), undefined, readAs({ peak: 160, samples: 9 }, { peak: 64, samples: 9 }))
    const ran = await runOn(door, { kind: "tsc", label, cwd: root, ...endsAgain(root) })
    assert.deepEqual([ran.state, ran.exitCode, ran.stdout.trim(), ran.peakMb], ["passed", 0, "complete", 64], "the answer is the complete run's")
    const [first, second] = runsOf(label)
    assert.deepEqual([must(first).state, must(first).mode, must(first).peak_mb], ["measured", "smoke", 160])
    assert.deepEqual([must(second).state, must(second).mode, must(second).reserved_mb, must(second).retry_of, must(second).figure_source], ["passed", "real", 240, must(first).id, "partial"])
    const row = must(historyOf(root, "tsc", label))
    assert.deepEqual(row.peaks, [64], "replaced, never averaged with the stopped figure")
    assert.notEqual(row.partial, 1)
})

void test("a run asked to measure only ends measured, stopped or not, and never passes", async () => {
    const root = repository("only")
    const door = doorOn(steadyMachine({ smoke }), undefined, readAs({ peak: 160, samples: 9 }))
    const long = await runOn(door, { kind: "eslint", label: "only long", cwd: root, ...endsAgain(root), smokeOnly: true })
    assert.deepEqual([long.state, long.exitCode, long.reason], ["measured", null, "smoke limit"])
    assert.equal(must(historyOf(root, "eslint", "only long")).partial, 1)
    const short = await runOn(door, { kind: "eslint", label: "only short", cwd: root, argv: [process.execPath, "-e", ""], smokeOnly: true })
    assert.equal(short.state, "measured")
    assert.deepEqual(runsOf("only long").length, 1, "it does not run again")
    await assert.rejects(runOn(door, { kind: "install", label: "npm ci", cwd: root, argv: ["npm", "ci"], smokeOnly: true }), /cannot be smoked: a install is never smoked/u)
})

void test("a smoke is never stopped for the free RAM it takes, only when the free commit falls under its floor: its whole tree goes, and it runs again", async () => {
    const root = repository("growth")
    const readings = readAs({ peak: 160, samples: 9 })
    let free = 32_768
    const grows = await runOn(doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 600 } }, { freeMb: () => free }), undefined, readings), {
        kind: "eslint", label: "growing lint", cwd: root, argv: [process.execPath, "-e", "setTimeout(() => {}, 1500)"], onStart: () => { free = 100 },
    })
    assert.equal(grows.state, "passed")
    assert.equal(runsOf("growing lint").length, 1)
    const other = join(root, "other")
    mkdirSync(other)
    // The commit falls once the grandchild is up.
    let starts = 0
    const watchCommitMb = (): Promise<number> => Promise.resolve(starts === 1 && beats(other) > 0 ? 4096 : 20_480)
    let stopped = 0
    const back = await runOn(doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 600 }, commitFloorMb: 8192, pageLimitMb: 0 }, { commitMb: () => 40_960, watchCommitMb }), undefined, readings), {
        kind: "eslint", label: "floored lint", cwd: other, argv: holder(64, other),
        onStart: () => {
            if (++starts < 2) return
            stopped = beats(other)
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)
            assert.equal(beats(other), stopped, "the grandchild of the stopped one is gone")
            writeFileSync(join(other, "go"), "")
        },
    })
    assert.ok(stopped > 0)
    assert.equal(back.state, "passed")
    assert.deepEqual(runsOf("floored lint").map((row) => [row.state, row.mode]), [["stopped", "smoke"], ["passed", "real"]])
    assert.ok(memorySamples(50).some((one) => one.smoke === "commit"))
})

void test("on CI nothing is smoked: an unmeasured command books its cap and runs to its end past the limit", async () => {
    const root = repository("ci")
    const door = doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 0.2 } }, { ci: true }))
    const ran = await runOn(door, { kind: "tsc", label: "ci typecheck", cwd: root, argv: [process.execPath, "-e", "setTimeout(() => {}, 1500)"] })
    assert.equal(ran.state, "passed")
    assert.deepEqual(runsOf("ci typecheck").map((row) => [row.mode, row.reserved_mb]), [["real", 8192]])
    await assert.rejects(runOn(door, { kind: "tsc", label: "ci only", cwd: root, argv: [process.execPath, "-e", ""], smokeOnly: true }), /RUN_SMOKE_REFUSED|cannot be smoked/u)
})

void test("the first run of an app's build starts ahead of the queue, is stopped by nothing, and its peak is its figure", async () => {
    // miamia, 2026-12-24: `types build app-api` booked the 12,288 MiB of its kind, waited eight minutes, ran for three seconds and took 355.
    const root = repository("whole")
    const free = 10_240
    const machine = steadyMachine({ smoke: { ...smoke, maxSeconds: 0.2 }, pollSeconds: 0.05 }, { totalMb: 65_536, freeMb: () => free })
    const door = doorOn(machine, undefined, readAs({ peak: 355, samples: 9 }))
    const label = "app check types build app-api"
    const build = (): Promise<RunResult> => runOn(door, { kind: "appBuild", label, cwd: root, argv: [process.execPath, "-e", "setTimeout(() => {}, 700)"] })
    const ran = await build()
    assert.deepEqual([ran.state, ran.peakMb], ["passed", 355], "past the limit of a smoke")
    assert.deepEqual(must(historyOf(root, "appBuild", label)).peaks, [355])
    await build()
    assert.deepEqual(runsOf(label).map((row) => [row.mode, row.figure_source, row.reserved_mb]), [["real", "cap", 12_288], ["real", "history", 426]])
    const install = await runOn(door, { kind: "install", label: "npm ci", cwd: root, argv: [process.execPath, "-e", ""] })
    assert.equal(install.state, "passed")
})

void test("a first run measured whole goes on under the commit floor and says so, and nothing else starts until the commit recovers", async () => {
    const root = repository("floor")
    let commit = 40_960
    const machine = steadyMachine({ smoke: { ...smoke, maxSeconds: 600 }, commitFloorMb: 8192, pollSeconds: 0.05 }, { commitMb: () => commit, watchCommitMb: () => Promise.resolve(commit) })
    const said: string[] = []
    const door = doorOn(machine, undefined, readAs({ peak: 500, samples: 9 }))
    const loud = { ...door, log: (...given: Parameters<typeof door.log>) => { const log = door.log(...given); return { ...log, event: (...line: Parameters<typeof log.event>) => { said.push(line[1]); log.event(...line) } } } }
    const order: string[] = []
    const first = runOn(loud, { kind: "install", label: "npm ci", cwd: root, argv: [process.execPath, "-e", 'const ask = setInterval(() => { if (require("node:fs").existsSync("go")) clearInterval(ask) }, 50)'], onSpawn: () => { commit = 4096 } }).then((ran) => { order.push("install"); return ran })
    while (!said.some((line) => line.includes("under commitFloorMb"))) await setTimeout(20)
    const other = runOn(door, { kind: "build", label: "other build", cwd: root, argv: [process.execPath, "-e", ""], onStart: () => { order.push("other") } })
    await setTimeout(500)
    assert.deepEqual(order, [], "it is held, and the install lives")
    writeFileSync(join(root, "go"), "")
    assert.equal((await first).state, "passed")
    commit = 40_960
    await other
    assert.deepEqual(order, ["install", "other"])
})

void test("a command nothing measured is smoked, or measured whole where a stop would leave work half done; a server and a daemon's client take their turn", () => {
    const rules = rulesOf()
    const argv = ["node", "x.js"]
    const of = (request: Partial<RunRequest>, source: "cap" | "kind" | "family" = "cap"): unknown => firstRun({ kind: "tsc", label: "x", cwd: ".", argv, ...request }, rules, { project: "p", key: "k", estimateMb: 1, source, heapMb: 0, family: "f" })
    assert.deepEqual([of({}), of({}, "kind"), of({}, "family")], ["smoke", "smoke", undefined])
    for (const kind of ["install", "appBuild", "uat"] as const) assert.equal(of({ kind }), "whole")
    assert.equal(of({ restartable: false }), "whole")
    assert.equal(of({ kind: "build", server: true }), undefined)
    assert.equal(of({ kind: "appBuild", argv: ["docker", "compose", "up"] }), undefined)
})

void test("an install, an app's build, a container, a server, what cannot be restarted and a kind left out of the rules are never smoked", () => {
    const rules = { smoke }
    const argv = ["node", "x.js"]
    for (const kind of ["install", "appBuild", "uat"] as const) assert.match(must(smokeBar({ kind, argv }, rules)), /never smoked/u)
    assert.match(must(smokeBar({ kind: "build", argv, server: true }, rules)), /server/u)
    assert.match(must(smokeBar({ kind: "test", argv, restartable: false }, rules)), /does not undo/u)
    assert.match(must(smokeBar({ kind: "build", argv: ["docker", "compose", "up"] }, rules)), /daemon/u)
    assert.match(must(smokeBar({ kind: "tsc", argv }, { smoke: { ...smoke, kinds: ["eslint"] } })), /never smoked/u)
    for (const kind of smoke.kinds) assert.equal(smokeBar({ kind, argv }, rules), undefined)
})

void test("the real run is booked at the peak so far with the margin, never above the pool", () => {
    assert.equal(smokeBookingMb({ smoke }, 1001, 48_000), 1502)
    assert.equal(smokeBookingMb({ smoke }, 40_000, 48_000), 48_000)
    assert.equal(smokeBookingMb({ smoke }, null, 48_000), undefined)
})
