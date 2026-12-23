// The smoke: a command nothing measured starts at once to be measured, and is stopped and run again for real at its limit.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import test from "node:test"
import { pidAlive } from "../exec.js"
import { withCore } from "../state/store.js"
import { demandFor, memorySamples } from "./figure.js"
import { runOn } from "./index.js"
import type { RunRequest } from "./index.js"
import { smokeBar, smokeBookingMb, wantsSmoke } from "./smoke.js"
import { doorOn, ownStore, rulesOf, steadyMachine } from "./virtual-host-fixture.js"

const store = ownStore("starci-smoke-")
test.after(store.remove)

const smoke = { minFreeMb: 8192, maxSeconds: 4, margin: 1.5, kinds: ["tsc", "eslint", "test", "build"] as ("tsc" | "eslint" | "test" | "build")[] }
const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}

/** A git repository of its own, so every command in it has a history of its own. */
const repository = (name: string): string => {
    const root = mkdtempSync(join(store.dir, `${name}-`))
    spawnSync("git", ["init", "-q"], { cwd: root })
    return root
}

/**
 * A node process that holds `mb` MiB for `seconds` and starts a grandchild that holds 32 MiB for a minute, whose pid it writes to `pidFile`: a tree a stop must
 * take whole.
 */
const holder = (mb: number, seconds: number, pidFile: string): readonly string[] => {
    const grandchild = "const k = Buffer.alloc(32 * 1048576, 1); setTimeout(() => k.length, 60000)"
    return [process.execPath, "-e", `const fs = require("node:fs"); const { spawn } = require("node:child_process"); const keep = Buffer.alloc(${String(mb)} * 1048576, 1); const child = spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "ignore" }); fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid)); setTimeout(() => { child.kill(); process.stdout.write(String(keep.length)) }, ${String(seconds * 1000)})`]
}

/** Holds long the first time it runs in `dir`, short from then on. */
const slowOnce = (dir: string): readonly string[] => [process.execPath, "-e", `const fs = require("node:fs"); const seen = fs.existsSync("ran"); fs.writeFileSync("ran", ""); fs.writeFileSync(seen ? "second" : "first", String(process.pid)); const keep = Buffer.alloc((seen ? 64 : 160) * 1048576, 1); setTimeout(() => console.log(keep.length), seen ? 5000 : 60000)`, dir]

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
    const request: RunRequest = { kind: "tsc", label: "finished typecheck", cwd: root, argv: holder(96, 5, join(root, "pid")) }
    const door = doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 60 } }))
    const ran = await runOn(door, request)
    assert.deepEqual([ran.state, ran.exitCode, ran.stdout], ["passed", 0, String(96 * 1_048_576)])
    const peak = must(ran.peakMb)
    assert.ok(peak >= 96, `the tree held ${String(peak)} MiB`)
    assert.deepEqual(runsOf(request.label).map((row) => [row.state, row.mode, row.figure_source, row.peak_mb]), [["passed", "smoke", "cap", peak]])
    assert.deepEqual(must(historyOf(root, "tsc", request.label)).peaks, [peak])
    const demand = demandFor({ cwd: root, kind: "tsc", label: request.label, fallback: 8192 }, rulesOf().cold)
    assert.equal(must(demand).source, "history")
    assert.equal(wantsSmoke(request, rulesOf(), demand), false)
})

void test("a smoke stopped at its limit loses its tree and runs again for real at its peak with the margin, and that run replaces the figure", async () => {
    const root = repository("stopped")
    const label = "stopped typecheck"
    const ran = await runOn(doorOn(steadyMachine({ smoke })), { kind: "tsc", label, cwd: root, argv: slowOnce(root) })
    assert.deepEqual([ran.state, ran.exitCode, ran.stdout.trim()], ["passed", 0, String(64 * 1_048_576)], "the answer is the complete run's")
    assert.ok(!pidAlive(Number(readFileSync(join(root, "first"), "utf8"))))
    const [first, second] = runsOf(label)
    assert.deepEqual([must(first).state, must(first).mode], ["measured", "smoke"])
    const booked = Math.ceil(Number(must(first).peak_mb) * smoke.margin)
    assert.deepEqual([must(second).state, must(second).mode, must(second).reserved_mb, must(second).retry_of, must(second).figure_source], ["passed", "real", booked, must(first).id, "partial"])
    const row = must(historyOf(root, "tsc", label))
    assert.deepEqual(row.peaks, [must(ran.peakMb)], "replaced, never averaged with the stopped figure")
    assert.notEqual(row.partial, 1)
})

void test("a run asked to measure only ends measured, stopped or not, and never passes", async () => {
    const root = repository("only")
    const door = doorOn(steadyMachine({ smoke }))
    const pidFile = join(root, "grandchild")
    const long = await runOn(door, { kind: "eslint", label: "only long", cwd: root, argv: holder(64, 60, pidFile), smokeOnly: true })
    assert.deepEqual([long.state, long.exitCode, long.reason], ["measured", null, "smoke limit"])
    assert.ok(!pidAlive(Number(readFileSync(pidFile, "utf8"))), "the grandchild is gone too")
    assert.equal(must(historyOf(root, "eslint", "only long")).partial, 1)
    const short = await runOn(door, { kind: "eslint", label: "only short", cwd: root, argv: [process.execPath, "-e", ""], smokeOnly: true })
    assert.equal(short.state, "measured")
    assert.deepEqual(runsOf("only long").length, 1, "it does not run again")
    await assert.rejects(runOn(door, { kind: "install", label: "npm ci", cwd: root, argv: ["npm", "ci"], smokeOnly: true }), /cannot be smoked: a install is never smoked/u)
})

void test("a smoke is never stopped for the free RAM it takes, only when the free commit falls under its floor, and then runs again", async () => {
    const root = repository("growth")
    let free = 32_768
    const grows = await runOn(doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 60 } }, { freeMb: () => free })), {
        kind: "eslint", label: "growing lint", cwd: root, argv: [process.execPath, "-e", "setTimeout(() => {}, 1500)"], onStart: () => { free = 100 },
    })
    assert.equal(grows.state, "passed")
    assert.equal(runsOf("growing lint").length, 1)
    const other = join(root, "other")
    mkdirSync(other)
    let read = 0
    const watchCommitMb = (): Promise<number> => Promise.resolve(++read === 2 ? 4096 : 20_480)
    const back = await runOn(doorOn(steadyMachine({ smoke: { ...smoke, maxSeconds: 60 }, commitFloorMb: 8192, pageLimitMb: 0 }, { commitMb: () => 40_960, watchCommitMb })), { kind: "eslint", label: "floored lint", cwd: other, argv: slowOnce(other) })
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
