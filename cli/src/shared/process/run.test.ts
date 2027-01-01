// run(): what a caller gets back, what the ledger keeps, and what a verb that only calls runs costs, over the built function and real processes.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { isDeepStrictEqual } from "node:util"
import { pathToFileURL } from "node:url"
import { parentKey } from "../allocation.js"
import { captureTool } from "../exec.js"
import { withCore } from "../state/store.js"
import { coordinateOn } from "./coordinate.js"
import { TIMED_OUT, asToolRun, runOn } from "./index.js"
import type { RunRequest, RunResult } from "./index.js"
import { killRun } from "./kill.js"
import { watchWork } from "./deadline.js"
import { doorOn, ownStore } from "./door-fixture.js"
import { turnsOf } from "./turns.js"

const store = ownStore("starci-run-")
test.after(store.remove)

const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}
const door = doorOn()
const node = (script: string): readonly string[] => [process.execPath, "-e", script]
const run = (request: Partial<RunRequest> & Pick<RunRequest, "label" | "argv">): Promise<RunResult> => runOn(door, { kind: "install", cwd: store.dir, ...request })
const rowsOf = (label: string): Record<string, unknown>[] => withCore((db) => db.prepare("SELECT * FROM runs WHERE label = ? ORDER BY rowid").all(label))

void test("an exit code is the run's own answer: 0 passed, any other failed with it, and the row says the same", async () => {
    const green = await run({ label: "spec green", argv: node("console.log('out')") })
    assert.deepEqual([green.state, green.exitCode, green.stdout, green.reason], ["passed", 0, "out", undefined])
    const red = await run({ label: "spec red", argv: node("console.error('why'); process.exit(3)") })
    assert.deepEqual([red.state, red.exitCode, red.stderr, red.reason], ["failed", 3, "why", "exit 3"])
    const row = must(rowsOf("spec red")[0])
    assert.deepEqual([row.id, row.state, row.exit_code, row.reason], [red.id, "failed", 3, "exit 3"])
    assert.ok(typeof row.child_pid === "number" && row.started_at !== null && row.ended_at !== null)
    assert.match(readFileSync(String(row.log_path), "utf8"), /why/u)
})

void test("a run that hangs is stopped after its budget, never failed, with what it had printed and why", async () => {
    // A loaded host may need the whole deadline to start the child: only a run whose child had printed says anything about what is handed back.
    const printed = join(store.dir, "late-printed")
    const attempt = (timeoutMs: number): Promise<RunResult> => run({ kind: "build", label: "spec late", timeoutMs, argv: node(`const fs = require("node:fs"); fs.writeSync(1, "so far\\n"); fs.writeSync(2, "note\\n"); fs.writeFileSync(${JSON.stringify(printed)}, ""); setTimeout(() => {}, 60000)`) })
    let late = await attempt(1500)
    if (!existsSync(printed)) late = await attempt(20_000)
    assert.deepEqual([late.state, late.exitCode, late.reason, late.stdout], ["stopped", null, TIMED_OUT, "so far"])
    assert.match(late.stderr, /^note\nended after \d+s without working \(no processor time, no output\); the process tree was killed$/u)
    assert.equal(asToolRun(late).timedOut, true)
    assert.notEqual(asToolRun(late).exitCode, 0)
})

void test("a slow command that works, by itself or through a child, or that prints, outlives its budget", async () => {
    const ends = async (budgetMs: number): Promise<unknown[]> => {
        const worksMs = budgetMs * 2.5
        const busy = `const until = Date.now() + ${String(worksMs)}; const step = () => { const stop = Date.now() + 60; while (Date.now() < stop); if (Date.now() < until) setTimeout(step, 40) }; step()`
        const attempt = (label: string, code: string): Promise<RunResult> => runOn(door, { kind: "build", label, cwd: store.dir, timeoutMs: budgetMs, argv: node(code) })
        const all = await Promise.all([
            attempt("spec busy", busy),
            attempt("spec busy child", `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(busy)}], { stdio: "ignore" })`),
            attempt("spec talks", `const until = Date.now() + ${String(worksMs)}; const t = setInterval(() => { console.log("."); if (Date.now() > until) clearInterval(t) }, 500)`),
        ])
        return all.map((one) => [one.state, one.reason])
    }
    const passed = [["passed", undefined], ["passed", undefined], ["passed", undefined]]
    const first = await ends(2500)
    // A loaded host may take longer than that to start a child at all.
    assert.deepEqual(isDeepStrictEqual(first, passed) ? first : await ends(20_000), passed)
})

void test("a command nobody can read is not ended for idling before the host left the question open ten times in a row", async () => {
    const ended = async (answers: (asked: number) => boolean): Promise<number> => {
        let asked = 0
        await new Promise<void>((done) => { watchWork(1, () => Promise.resolve(answers(asked++) ? 0 : undefined), done) })
        return asked
    }
    assert.equal(await ended(() => true), 1)
    assert.equal(await ended((asked) => asked === 4), 5, "the first answer proves it")
    assert.equal(await ended(() => false), 10)
})

void test("output past maxOutputBytes fails the run with the reason, and is never cut silently", async () => {
    const loud = await run({ kind: "build", label: "spec loud", maxOutputBytes: 1000, argv: node("console.error('first'); setInterval(() => console.log('x'.repeat(400)), 20)") })
    assert.deepEqual([loud.state, loud.exitCode, loud.reason], ["failed", null, "output over 1000 bytes"])
    assert.match(loud.stderr, /^first/u)
    assert.match(asToolRun(loud).stderr, /output over 1000 bytes/u)
    assert.equal(asToolRun(loud).exitCode, 1)
})

void test("a child that aborts hands its diagnostic back in stderr, with the cap it hit", async () => {
    const script = "console.error('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'); process.abort()"
    const dead = await run({ kind: "build", label: "spec abort", maxOutputBytes: 100_000, argv: node(script) })
    assert.equal(dead.state, "failed")
    assert.match(dead.stderr, /FATAL ERROR: Reached heap limit[\s\S]*heap cap 12288 MB reached/u)
})

void test("a program that is not there is a failed row and the caller's error, and its turn goes on", async () => {
    const one = doorOn({ takeTurn: turnsOf(1) })
    await assert.rejects(runOn(one, { kind: "install", label: "spec missing", cwd: store.dir, argv: [join(store.dir, "no-such-program")] }))
    assert.equal(must(rowsOf("spec missing")[0]).state, "failed")
    assert.equal((await runOn(one, { kind: "install", label: "after it", cwd: store.dir, argv: node("") })).state, "passed")
})

void test("only a run that passed is exit 0 to a caller that reads an exit code", () => {
    const result: RunResult = { id: "x", state: "passed", exitCode: 0, stdout: "", stderr: "", queuedAt: "", startedAt: null, endedAt: "" }
    assert.equal(asToolRun(result).exitCode, 0)
    assert.equal(asToolRun({ ...result, state: "stopped", exitCode: null, reason: "killed" }).exitCode, 1)
    assert.match(asToolRun({ ...result, state: "stopped", exitCode: null, reason: "killed" }).stderr, /starci: stopped \(killed\)/u)
    assert.equal(asToolRun({ ...result, state: "failed", exitCode: 7 }).exitCode, 7)
})

void test("a child runs under one heap cap, a test run with its workers, and each knows the runs it is under", async () => {
    const calls: { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> }[] = []
    const seen = doorOn({
        capture: (argv, cwd, options) => {
            calls.push({ argv, env: options?.env ?? {} })
            return captureTool(process.execPath, ["-e", ""], cwd, options)
        },
    })
    await runOn(seen, { kind: "tsc", label: "spec heap", cwd: store.dir, argv: ["tsc"], env: { NODE_OPTIONS: "--trace-warnings" } })
    await runOn(seen, { kind: "tsc", label: "spec own heap", cwd: store.dir, argv: ["tsc"], baseEnv: { NODE_OPTIONS: "--max-old-space-size=6144" } })
    const jest = await runOn(seen, { kind: "test", label: "spec jest", cwd: store.dir, argv: ["node", "jest"], workers: 1 })
    assert.deepEqual(calls.map((call) => call.env.NODE_OPTIONS), ["--trace-warnings --max-old-space-size=12288", "--max-old-space-size=6144", "--max-old-space-size=12288"])
    assert.equal(must(calls[0]).env[parentKey], rowsOf("spec heap")[0]?.id)
    assert.equal(jest.workers, 1)
    assert.ok(must(calls[2]).argv.includes("--maxWorkers=1"))
    assert.equal(must(calls[2]).env.STARCI_TEST_WORKERS, "1")
})

void test("the children of one process go by turns, in the order they were asked for, and each hears its start", async () => {
    const started: string[] = []
    let running = 0
    let most = 0
    const one = doorOn({
        takeTurn: turnsOf(1),
        capture: async (argv, cwd, options) => {
            running += 1
            most = Math.max(most, running)
            const ran = await captureTool(process.execPath, argv.slice(1), cwd, options)
            running -= 1
            return ran
        },
    })
    const ask = (label: string): Promise<RunResult> => runOn(one, { kind: "install", label, cwd: store.dir, argv: node("setTimeout(() => {}, 200)"), onStart: () => { started.push(label) } })
    await Promise.all(["turn 1", "turn 2", "turn 3"].map(ask))
    assert.deepEqual([started, most], [["turn 1", "turn 2", "turn 3"], 1])
    const refused = runOn(one, { kind: "install", label: "turn refused", cwd: store.dir, argv: node(""), onStart: () => { throw new Error("not now") } })
    await assert.rejects(refused, /not now/u)
    assert.deepEqual([must(rowsOf("turn refused")[0]).state, must(rowsOf("turn refused")[0]).child_pid], ["failed", null])
    assert.equal((await ask("turn 5")).state, "passed")
})

void test("a run that is killed by its id ends stopped and says so", async () => {
    const killed = await run({ kind: "build", label: "spec killed", argv: node("setInterval(() => {}, 1000)"), onSpawn: () => {
        setTimeout(() => {
            const row = must(rowsOf("spec killed")[0])
            killRun(String(row.id), { execute: true, by: "spec", startOf: () => Date.parse(String(row.child_start)) })
        }, 300)
    } })
    assert.deepEqual([killed.state, killed.exitCode, killed.reason], ["stopped", null, "killed"])
    assert.deepEqual([must(rowsOf("spec killed")[0]).state, must(rowsOf("spec killed")[0]).reason], ["stopped", "killed"])
})

void test("Ctrl+C ends the whole tree of a run started alone, and nothing starts after it", () => {
    const at = (file: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, file)).href)
    const script = `
        import { runOn } from ${at("index.js")}
        import { doorOn } from ${at("door-fixture.js")}
        const pids = []
        const tree = "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); console.log(c.pid); setInterval(() => {}, 1000)"
        const onOutput = (chunk) => { pids.push(Number(String(chunk))); setTimeout(() => process.emit("SIGINT"), 200) }
        const code = (label, argv) => runOn(doorOn(), { kind: "install", label, cwd: process.cwd(), argv, onOutput, onSpawn: (pid) => pids.push(pid) }).then(() => "none", (error) => error.code)
        const gone = (pid) => { try { process.kill(pid, 0); return false } catch { return true } }
        const codes = [await code("spec interrupted", [process.execPath, "-e", tree]), await code("spec after", [process.execPath, "-e", ""])]
        const until = Date.now() + 20_000
        while (!pids.every(gone) && Date.now() < until) await new Promise((next) => setTimeout(next, 50))
        console.log(JSON.stringify({ codes, children: pids.length, gone: pids.every(gone), listeners: process.listenerCount("SIGINT") }))`
    const ran = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: store.dir, encoding: "utf8", timeout: 60_000, env: process.env })
    assert.deepEqual(JSON.parse(ran.stdout), { codes: ["RUN_INTERRUPTED", "RUN_INTERRUPTED"], children: 2, gone: true, listeners: 0 }, ran.stderr)
    assert.deepEqual(["spec interrupted", "spec after"].map((label) => [must(rowsOf(label)[0]).state, must(rowsOf(label)[0]).reason]), [["stopped", "interrupted"], ["stopped", "interrupted"]])
})

// Verbs that only call other runs.

void test("a verb that only calls runs takes no turn, has a row its children name, and a verdict of not ok is a failed run", async () => {
    const one = doorOn({ takeTurn: turnsOf(1) })
    const child = (label: string): Promise<RunResult> => runOn(one, { kind: "install", label, cwd: store.dir, argv: node("") })
    const answer = await coordinateOn(one.ledger, { kind: "gate", label: "spec gate", cwd: store.dir, lane: "h-spec" }, async () => {
        await child("gate child")
        await coordinateOn(one.ledger, { kind: "land", label: "spec land", cwd: store.dir }, () => child("land child"))
        return { ok: false }
    })
    assert.deepEqual(answer, { ok: false })
    const [gate, land] = [must(rowsOf("spec gate")[0]), must(rowsOf("spec land")[0])]
    assert.deepEqual([gate.child_pid, gate.state, gate.exit_code, gate.lane], [null, "failed", 1, "h-spec"])
    assert.equal(must(rowsOf("gate child")[0]).parent_id, gate.id)
    assert.equal(land.parent_id, gate.id)
    assert.equal(must(rowsOf("land child")[0]).parent_id, land.id)
    await assert.rejects(coordinateOn(one.ledger, { kind: "check", label: "app check", cwd: store.dir }, () => Promise.reject(new Error("stop"))), /stop/u)
    assert.deepEqual([must(rowsOf("app check")[0]).state, must(rowsOf("app check")[0]).reason], ["failed", "stop"])
})

void test("without a store a run goes on alone, unrecorded, and still has its limits", async () => {
    const ran = await runOn(door, { kind: "install", label: "storeless", cwd: store.dir, argv: node("console.log(process.env.NODE_OPTIONS)") }, () => false)
    assert.deepEqual([ran.state, ran.stdout], ["passed", "--max-old-space-size=12288"])
    assert.deepEqual(rowsOf("storeless"), [])
})
