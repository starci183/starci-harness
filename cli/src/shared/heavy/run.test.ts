// run(): what a caller gets back, what the ledger keeps, and what a verb that only calls runs costs, over the built function and real processes.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { isDeepStrictEqual } from "node:util"
import { pathToFileURL } from "node:url"
import { parentKey } from "../allocation.js"
import { captureTool } from "../exec.js"
import { captureGitSync } from "../git.js"
import { withCore } from "../state/store.js"
import { memorySamples } from "./figure.js"
import { TIMED_OUT, asToolRun, coordinateOn, runOn } from "./index.js"
import type { RunRequest, RunResult } from "./index.js"
import { heavySlots } from "./pool.js"
import { watchWork } from "./deadline.js"
import { doorOn, ownStore, steadyMachine } from "./virtual-host-fixture.js"

const store = ownStore("starci-run-")
test.after(store.remove)

const must = <T>(value: T | null | undefined): T => {
    assert.ok(value !== null && value !== undefined)
    return value
}
const machine = steadyMachine()
const door = doorOn(machine)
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
    assert.equal(heavySlots(machine.rules(), machine).length, 0)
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
    const eager = steadyMachine({ sampleSeconds: 1 })
    const ends = async (budgetMs: number): Promise<unknown[]> => {
        const worksMs = budgetMs * 2.5
        const busy = `const until = Date.now() + ${String(worksMs)}; const step = () => { const stop = Date.now() + 60; while (Date.now() < stop); if (Date.now() < until) setTimeout(step, 40) }; step()`
        const attempt = (label: string, code: string): Promise<RunResult> => runOn(doorOn(eager), { kind: "build", label, cwd: store.dir, timeoutMs: budgetMs, argv: node(code) })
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
        await new Promise<void>((done) => { watchWork(20, 5, { work: () => 0, look: () => Promise.resolve(answers(asked++)) }, done) })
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
    assert.match(dead.stderr, /FATAL ERROR: Reached heap limit[\s\S]*heap cap 4096 MB reached/u)
})

void test("a program that is not there is a failed row and the caller's error, and leaves nothing in the pool", async () => {
    await assert.rejects(run({ label: "spec missing", argv: [join(store.dir, "no-such-program")] }))
    assert.equal(must(rowsOf("spec missing")[0]).state, "failed")
    assert.equal(heavySlots(machine.rules(), machine).length, 0)
})

void test("only a run that passed is exit 0 to a caller that reads an exit code", () => {
    const result: RunResult = { id: "x", state: "passed", exitCode: 0, stdout: "", stderr: "", peakMb: null, queuedAt: "", startedAt: null, endedAt: "" }
    assert.equal(asToolRun(result).exitCode, 0)
    assert.equal(asToolRun({ ...result, state: "measured" }).exitCode, 1)
    assert.equal(asToolRun({ ...result, state: "stopped", exitCode: null, reason: "killed" }).exitCode, 1)
    assert.match(asToolRun({ ...result, state: "stopped", exitCode: null, reason: "killed" }).stderr, /starci: stopped \(killed\)/u)
    assert.equal(asToolRun({ ...result, state: "failed", exitCode: 7 }).exitCode, 7)
})

void test("a child runs under its heap cap, a test run with its workers, and each knows the runs it is under", async () => {
    const calls: { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> }[] = []
    const seen = doorOn(machine, (argv, cwd, options) => {
        calls.push({ argv, env: options?.env ?? {} })
        return captureTool(process.execPath, ["-e", ""], cwd, options)
    })
    await runOn(seen, { kind: "tsc", label: "spec heap", cwd: store.dir, argv: ["tsc"], env: { NODE_OPTIONS: "--trace-warnings" } })
    const jest = await runOn(seen, { kind: "test", label: "spec jest", cwd: store.dir, argv: ["node", "jest"], workers: 2 })
    assert.equal(must(calls[0]).env.NODE_OPTIONS, "--trace-warnings --max-old-space-size=8192")
    assert.equal(must(calls[0]).env[parentKey], rowsOf("spec heap")[0]?.id)
    assert.equal(jest.workers, 2)
    assert.ok(must(calls[1]).argv.includes("--maxWorkers=2"))
    assert.equal(must(calls[1]).env.STARCI_WORKER_HEAP_MB, "1536")
    await runOn(seen, { kind: "test", label: "spec typecheck, then jest", cwd: store.dir, argv: ["npm", "run", "test:integration"], compilesFirst: true })
    assert.match(String(must(calls[1]).env.NODE_OPTIONS), /--max-old-space-size=2048 /u)
    assert.match(String(must(calls[2]).env.NODE_OPTIONS), /--max-old-space-size=8192 /u, "the typecheck in front of the specs runs under the compiler's cap")
    assert.equal(must(calls[2]).env.STARCI_WORKER_HEAP_MB, "1536", "a worker keeps its own")
})

void test("a test run has the workers it asked for however many run beside it, hears them at its start, and teaches the figure of a run of that size", async () => {
    const cwd = mkdtempSync(join(store.dir, "workers-"))
    captureGitSync(["init", "-q"], cwd)
    const three = steadyMachine({ testWorkers: "100%", shortRun: { maxMs: 60_000, mb: 512 } }, { cores: 8 })
    const argvs: (readonly string[])[] = []
    const seen = doorOn(three, (argv, at, options) => {
        argvs.push(argv)
        return captureTool(process.execPath, ["-e", "setTimeout(() => {}, 1500)"], at, options)
    })
    const heard: (number | undefined)[] = []
    const jest = (label: string, workers: number): Promise<RunResult> => runOn(seen, { kind: "test", label, cwd, argv: ["node", "jest"], workers, restartable: false, onStart: ({ workers }) => { heard.push(workers) } })
    const both = await Promise.all([jest("first", 4), jest("second", 2)])
    assert.deepEqual(heard.toSorted((a, b) => Number(a) - Number(b)), [2, 4])
    assert.deepEqual(both.map((one) => one.workers).toSorted((a, b) => Number(a) - Number(b)), [2, 4])
    assert.deepEqual(argvs.map((argv) => argv.find((part) => part.startsWith("--maxWorkers"))).toSorted((a, b) => String(a).localeCompare(String(b))), ["--maxWorkers=2", "--maxWorkers=4"])
    const jobs = withCore((db) => db.prepare("SELECT job FROM heavy_history WHERE job LIKE 'test.%'").all().map((row) => String(row.job).split(".")[3] ?? "")).toSorted((a, b) => a.localeCompare(b))
    assert.deepEqual(jobs, ["w2", "w4"])
})

void test("the peak of a docker client is never its figure, and one read from outside is", async () => {
    const cwd = mkdtempSync(join(store.dir, "docker-"))
    captureGitSync(["init", "-q"], cwd)
    const client = doorOn(machine, (_argv, at, options) => captureTool(process.execPath, ["-e", "setTimeout(() => {}, 100)"], at, options))
    const plain = await runOn(client, { kind: "uat", label: "spec up", cwd, argv: ["docker", "compose", "up"] })
    assert.equal(plain.peakMb, null)
    const read = await runOn(client, { kind: "uat", label: "spec up", cwd, argv: ["docker", "compose", "up"], containerPeakMb: () => Promise.resolve(1000) })
    assert.equal(read.peakMb, 1000)
    const none = await runOn(client, { kind: "uat", label: "spec other", cwd, argv: ["docker", "compose", "up"], containerPeakMb: () => Promise.resolve(null) })
    assert.equal(none.peakMb, null)
    assert.deepEqual(withCore((db) => db.prepare("SELECT peaks FROM heavy_history WHERE job LIKE 'uat.%'").all().map((row) => row.peaks)), ["[1000]"], "nothing is learned from a client, nor from no reading")
})

// Verbs that only call other runs.

void test("a coordinator books nothing and never waits, has a row its children name, and a verdict of not ok is a failed run", async () => {
    const full = steadyMachine({}, { totalMb: 4096 })
    const tight = doorOn(full)
    const letGo = join(store.dir, "let-go")
    const untilLetGo = `const end = Date.now() + 60000; const timer = setInterval(() => { if (Date.now() > end || require("node:fs").existsSync(${JSON.stringify(letGo)})) clearInterval(timer) }, 20)`
    const holding = runOn(tight, { kind: "install", label: "holds all", cwd: store.dir, argv: node(untilLetGo) })
    while (!heavySlots(full.rules(), full).some((row) => row.state === "running")) await new Promise((resolve) => setTimeout(resolve, 20))
    await Promise.all(Array.from({ length: 9 }, (_, at) => coordinateOn(tight, { kind: "task", label: `lane lock ${String(at)}`, cwd: store.dir }, () => Promise.resolve({ exitCode: 0 }))))
    assert.equal(must(rowsOf("holds all")[0]).state, "running", "nine of them went by a full pool")
    writeFileSync(letGo, "")
    await holding
    const answer = await coordinateOn(tight, { kind: "gate", label: "spec gate", cwd: store.dir, lane: "h-spec" }, async () => {
        assert.equal(heavySlots(full.rules(), full).length, 0)
        await runOn(tight, { kind: "install", label: "gate child", cwd: store.dir, argv: node("") })
        await coordinateOn(tight, { kind: "land", label: "spec land", cwd: store.dir }, () => runOn(tight, { kind: "install", label: "land child", cwd: store.dir, argv: node("") }))
        return { ok: false }
    })
    assert.deepEqual(answer, { ok: false })
    const [gate, land] = [must(rowsOf("spec gate")[0]), must(rowsOf("spec land")[0])]
    assert.deepEqual([gate.mode, gate.state, gate.reserved_mb, gate.exit_code, gate.lane], ["coordinator", "failed", 0, 1, "h-spec"])
    assert.equal(must(rowsOf("gate child")[0]).parent_id, gate.id)
    assert.equal(land.parent_id, gate.id)
    assert.equal(must(rowsOf("land child")[0]).parent_id, land.id)
})

void test("a verb that still judges in its own process books that, and gives it back when it throws", async () => {
    await assert.rejects(coordinateOn(door, { kind: "check", label: "app check", cwd: store.dir, ownMb: 5000 }, () => {
        assert.deepEqual(heavySlots(machine.rules(), machine).map((row) => row.weight), [5000])
        return Promise.reject(new Error("stop"))
    }), /stop/u)
    assert.equal(heavySlots(machine.rules(), machine).length, 0)
    assert.deepEqual([must(rowsOf("app check")[0]).state, must(rowsOf("app check")[0]).reason], ["failed", "stop"])
    assert.equal(memorySamples(1)[0]?.failed, true)
})

void test("without a store a run goes on alone, unrecorded, and still has its limits", async () => {
    const ran = await runOn(door, { kind: "install", label: "storeless", cwd: store.dir, argv: node("console.log(process.env.NODE_OPTIONS)") }, () => false)
    assert.deepEqual([ran.state, ran.stdout], ["passed", "--max-old-space-size=3072"])
    assert.deepEqual(rowsOf("storeless"), [])
})

void test("the processes of one CI job share one pool: none is refused, no two overlap when only one fits, and all finish", async () => {
    // A job container of 6 GiB; three processes, each with a build of 4096.
    const spans = join(store.dir, "spans")
    writeFileSync(spans, "")
    const at = (file: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, file)).href)
    const child = `const fs = require("node:fs"); fs.appendFileSync(${JSON.stringify(spans)}, "start\\n"); setTimeout(() => fs.appendFileSync(${JSON.stringify(spans)}, "end\\n"), 700)`
    const script = `const { runOn } = await import(${at("index.js")}); const { doorOn, steadyMachine } = await import(${at("virtual-host-fixture.js")})
const machine = steadyMachine({}, { ci: true, totalMb: 65536, cgroup: () => ({ limitMb: 6144, roomMb: 6000 }) })
const ran = await runOn(doorOn(machine), { kind: "build", label: "ci build", cwd: ${JSON.stringify(store.dir)}, argv: [process.execPath, "-e", ${JSON.stringify(child)}] })
console.log(ran.state)`
    const job = await Promise.all(Array.from({ length: 3 }, () => captureTool(process.execPath, ["--input-type=module", "-e", script], store.dir, { env: { CI: "true", STARCI_LOCAL_ROOT: store.dir } })))
    assert.deepEqual(job.map((one) => [one.exitCode, one.stdout, one.stderr.includes("HEAVY_DEFERRED")]), Array.from({ length: 3 }, () => [0, "passed", false]))
    assert.equal(readFileSync(spans, "utf8"), "start\nend\n".repeat(3))
})
