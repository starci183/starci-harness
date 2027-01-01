// orchestrate(): which steps run when, what each comes to, and what the ledger keeps, over fake commands on a clock that only moves when all of them wait.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { pathToFileURL } from "node:url"
import { setFlagsFromString } from "node:v8"
import { runInNewContext } from "node:vm"
import { UsageError } from "../errors.js"
import { recordPlan, runOn } from "../process/index.js"
import { coordinateOn } from "../process/coordinate.js"
import type { Coordination } from "../process/index.js"
import { doorOn, ownStore } from "../process/door-fixture.js"
import { withCore } from "../state/store.js"
import { orchestrateOn } from "./index.js"
import type { CallCommand, Called, CommandStep, JudgeStep, Step, StepResult } from "./index.js"

const store = ownStore("starci-orchestrate-")
test.after(store.remove)

/** A command of the spec: how long it takes and what it comes to. */
type Fake = Partial<Called> & { readonly seconds?: number; readonly throws?: Error }

const step = (id: string, order: Partial<CommandStep> = {}): CommandStep => ({ id, command: id, args: [], ...order })
const judge = (id: string, decide: JudgeStep["judge"], order: Partial<JudgeStep> = {}): JudgeStep => ({ id, judge: decide, ...order })

/** A clock that moves only when everything on it sleeps, so an hour is over in a moment and always in the same order. */
const clock = (): { readonly nowMs: () => number; readonly seconds: () => number; readonly sleep: (seconds: number) => Promise<void> } => {
    const from = Date.parse("2026-12-24T00:00:00.000Z")
    let now = from
    let ticking = false
    const sleeping: { readonly at: number; readonly wake: () => void }[] = []
    const tick = async (): Promise<void> => {
        ticking = true
        while (sleeping.length > 0) {
            for (let turn = 0; turn < 3; turn += 1) await new Promise((next) => { setImmediate(next) })
            sleeping.sort((a, b) => a.at - b.at)
            const first = sleeping.shift()
            now = first?.at ?? now
            first?.wake()
        }
        ticking = false
    }
    return {
        nowMs: () => now,
        seconds: () => (now - from) / 1000,
        sleep: (seconds) => new Promise((wake) => {
            sleeping.push({ at: now + seconds * 1000, wake })
            if (!ticking) void tick()
        }),
    }
}

const fixture = (fakes: Readonly<Record<string, Fake>>) => {
    const time = clock()
    const called: string[] = []
    const rows: Coordination[] = []
    const codes: number[] = []
    let running = 0
    let most = 0
    const call: CallCommand = (one) => {
        const fake = fakes[one.command]
        if (fake === undefined) throw new UsageError(`${one.command} is no command of this CLI`)
        return async () => {
            called.push(one.id)
            running += 1
            most = Math.max(most, running)
            await time.sleep(fake.seconds ?? 1)
            running -= 1
            if (fake.throws !== undefined) throw fake.throws
            return { state: fake.state ?? "passed", output: fake.output ?? one.id, runId: fake.runId, reason: fake.reason }
        }
    }
    const orchestrate = (steps: readonly Step[]): Promise<readonly StepResult[]> =>
        orchestrateOn(
            {
                nowMs: time.nowMs,
                planned: () => undefined,
                coordinate: async (asked, work) => {
                    rows.push(asked)
                    const value = await work()
                    codes.push((value as { readonly exitCode: number }).exitCode)
                    return value
                },
            },
            steps,
            { call, label: "spec check", cwd: store.dir, kind: "check" },
        )
    return { orchestrate, called, rows, codes, seconds: time.seconds, most: () => most }
}

const statesOf = (results: readonly StepResult[]): string[] => results.map((each) => `${each.id} ${each.state}`)

void test("steps that wait for nothing run at the same time, and their results come in the order they were named", async () => {
    const { orchestrate, called, seconds, most, rows, codes } = fixture({ slow: { seconds: 30 }, quick: { seconds: 5 }, middle: { seconds: 10 } })
    const results = await orchestrate([step("slow"), step("quick"), step("middle")])
    assert.deepEqual(statesOf(results), ["slow passed", "quick passed", "middle passed"])
    assert.deepEqual([called, most(), seconds()], [["slow", "quick", "middle"], 3, 30])
    assert.ok(String(results[1]?.endedAt) < String(results[2]?.endedAt) && String(results[2]?.endedAt) < String(results[0]?.endedAt))
    assert.deepEqual([rows, codes], [[{ kind: "check", label: "spec check", cwd: store.dir, lane: undefined }], [0]])
})

void test("a chain keeps its order, however it is written down", async () => {
    const { orchestrate, called, most } = fixture({ prepare: {}, lint: {}, build: {}, test: {} })
    const results = await orchestrate([step("test", { needs: ["build"] }), step("build", { after: ["lint"] }), step("lint", { needs: ["prepare"] }), step("prepare")])
    assert.deepEqual(called, ["prepare", "lint", "build", "test"])
    assert.equal(most(), 1)
    assert.deepEqual(statesOf(results), ["test passed", "build passed", "lint passed", "prepare passed"])
})

void test("a step that failed skips what needs it and what needs that, and nothing else", async () => {
    const { orchestrate, called, codes } = fixture({ build: { state: "failed", reason: "exit 2" }, unit: {}, report: {}, lint: { seconds: 9 }, last: {} })
    const results = await orchestrate([step("build"), step("unit", { needs: ["build"] }), step("report", { needs: ["unit"] }), step("lint"), step("last", { needs: ["lint"], after: ["report"] })])
    assert.deepEqual(statesOf(results), ["build failed", "unit skipped", "report skipped", "lint passed", "last passed"])
    assert.deepEqual([results[0]?.reason, results[1]?.reason, results[2]?.reason], ["exit 2", "build was failed", "unit was skipped"])
    assert.deepEqual([results[1]?.startedAt, results[1]?.endedAt], [null, null])
    assert.deepEqual([called, codes], [["build", "lint", "last"], [1]])
})

void test("a red lint does not hide what a later step finds, when that one only runs after it", async () => {
    const { orchestrate } = fixture({ lint: { state: "failed" }, build: { state: "failed", output: "TS2322" } })
    const results = await orchestrate([step("lint"), step("build", { after: ["lint"] })])
    assert.deepEqual([statesOf(results), results[1]?.output], [["lint failed", "build failed"], "TS2322"])
})

void test("a step that ends stopped or lost never counts as passed", async () => {
    for (const state of ["stopped", "lost"] as const) {
        const { orchestrate, codes, called } = fixture({ build: { state, runId: "0123456789abcdef" }, unit: {}, note: {} })
        const results = await orchestrate([step("build"), step("unit", { needs: ["build"] }), step("note", { after: ["build"] })])
        assert.deepEqual([statesOf(results), results[0]?.runId, codes, called], [[`build ${state}`, "unit skipped", "note passed"], "0123456789abcdef", [1], ["build", "note"]])
    }
})

void test("a command that throws is a failed step with its reason", async () => {
    const { orchestrate } = fixture({ gone: { throws: new UsageError("no such script") }, broken: { throws: new Error("disk full") }, fine: {} })
    const results = await orchestrate([step("gone"), step("broken"), step("fine")])
    assert.deepEqual(results.map((each) => [each.state, each.reason]), [["failed", "CLI_USAGE: no such script"], ["failed", "disk full"], ["passed", undefined]])
})

void test("a plan with anything wrong is refused with all of it named, before a row is written or a step starts", async () => {
    const { orchestrate, called, rows } = fixture({ lint: {}, build: {} })
    const refused = async (steps: readonly Step[], ...words: readonly RegExp[]): Promise<void> => {
        await assert.rejects(orchestrate(steps), (error: unknown) => {
            assert.ok(error instanceof Error && "code" in error && error.code === "ORCHESTRATE_PLAN_WRONG")
            for (const word of words) assert.match(error.message, word)
            return true
        })
    }
    await refused([step("lint"), step("paint"), step("build", { after: ["typo"], needs: ["other"] })], /paint is no command/u, /build waits for typo, other/u)
    await refused([step("lint", { after: ["build"] }), step("build", { needs: ["lint"] })], /lint, build wait for each other/u)
    await refused([step("lint", { needs: ["lint"] })], /lint wait for each other/u)
    await refused([step("lint"), step("lint")], /two steps are called lint/u)
    await refused([step("", { command: "lint" })], /no id/u)
    assert.deepEqual([called, rows], [[], []])
})

void test("a judge asks for steps twice, the second time from what the first came to", async () => {
    const { orchestrate, called, rows } = fixture({ whole: { state: "failed", reason: "heap" }, half: {}, plan: {}, report: {} })
    const results = await orchestrate([
        step("plan"),
        judge("lint", async (more) => {
            const [first] = await more([step("whole")])
            if (first?.reason !== "heap") return { ok: true }
            const halves = await more([step("half-1", { command: "half" }), step("half-2", { command: "half" })])
            return { ok: halves.every((each) => each.state === "passed"), ran: halves.length }
        }, { needs: ["plan"] }),
        step("report", { needs: ["lint"] }),
    ])
    assert.deepEqual(called, ["plan", "whole", "half-1", "half-2", "report"])
    // The whole failed and the halves passed: what a judge splits for.
    assert.deepEqual([statesOf(results), results[1]?.output], [["plan passed", "lint passed", "report passed"], { ok: true, ran: 2 }])
    assert.equal(rows.length, 1, "what a judge asks for hangs from the same row")
})

void test("a judge is never better than the worst of its own steps, however deep they are", async () => {
    const { orchestrate } = fixture({ fine: {}, killed: { state: "stopped" }, gone: { state: "lost" }, red: { state: "failed" }, after: {} })
    const over = (...names: readonly string[]): JudgeStep["judge"] => async (more) => {
        await more(names.map((name) => step(name)))
        return { ok: true }
    }
    const results = await orchestrate([
        judge("a", over("fine", "killed")), judge("b", over("killed", "red")), judge("c", over("killed", "gone")), judge("d", over("fine", "red")),
        judge("e", async (more) => more([judge("inner", over("killed"))])),
        judge("f", async (more) => { await more([step("killed")]); return { ok: false } }),
        step("after", { needs: ["a"] }),
    ])
    assert.deepEqual(statesOf(results), ["a stopped", "b stopped", "c lost", "d passed", "e stopped", "f failed", "after skipped"], "d answers ok: true for its failed step")
    assert.equal(results[0]?.reason, "killed was stopped")
})

void test("a judge that says nothing of a step that failed is failed itself; only its own ok: true says the work was done another way", async () => {
    const { orchestrate, codes } = fixture({ red: { state: "failed" }, fine: {}, killed: { state: "stopped" }, next: {} })
    const over = (answer: unknown, ...names: readonly string[]): JudgeStep["judge"] => async (more) => {
        await more(names.map((name) => step(name)))
        return answer
    }
    const results = await orchestrate([
        judge("silent", over(undefined, "fine", "red")), judge("talks", over({ findings: 2 }, "red")), judge("zero", over({ exitCode: 0 }, "red")), judge("vouches", over({ ok: true }, "red")),
        judge("nothing", () => Promise.resolve(undefined)), judge("green", over(undefined, "fine")),
        judge("both", over(undefined, "killed", "red")), judge("killed too", over({ ok: true }, "killed", "red")),
        step("next", { needs: ["silent"] }),
    ])
    assert.deepEqual(statesOf(results), ["silent failed", "talks failed", "zero failed", "vouches passed", "nothing passed", "green passed", "both failed", "killed too stopped", "next skipped"])
    assert.deepEqual([results[0]?.reason, results[0]?.output, codes], ["red failed", undefined, [1]])
})

void test("what a step answered is the judge's alone: nothing keeps it once the judge lets it go", async () => {
    setFlagsFromString("--expose-gc")
    const collect = runInNewContext("gc") as () => void
    const large: CallCommand = () => () => Promise.resolve({ state: "passed", output: { text: "x".repeat(100_000) } })
    const letsGo: JudgeStep["judge"] = async (more) => {
        // Read in a function of its own, so that nothing of this one still names it.
        const read = async (): Promise<WeakRef<object>> => {
            const [ended] = await more([step("large"), judge("deep", async (deeper) => (await deeper([step("large")]))[0]?.output)])
            assert.equal((ended?.output as { readonly text: string }).text.length, 100_000)
            return new WeakRef(ended?.output as object)
        }
        const kept = await read()
        for (let turn = 0; turn < 3; turn += 1) {
            await new Promise((later) => setImmediate(later))
            collect()
        }
        return { ok: kept.deref() === undefined }
    }
    const results = await orchestrateOn({ nowMs: Date.now, planned: () => undefined, coordinate: (_asked, work) => work() }, [judge("reads", letsGo)], { call: large, label: "spec memory", cwd: store.dir })
    assert.deepEqual([statesOf(results), results[0]?.output], [["reads passed"], { ok: true }])
})

void test("a judge that throws, or answers that it is red, is a failed step; what it had started ends first", async () => {
    const { orchestrate } = fixture({ long: { seconds: 60 }, next: {} })
    const results = await orchestrate([
        judge("throws", async (more) => {
            void more([step("long")])
            await Promise.resolve()
            throw new Error("no such file")
        }),
        judge("red", () => Promise.resolve({ ok: false })),
        judge("code", () => Promise.resolve({ exitCode: 3 })),
        judge("forgets", (more) => { void more([step("long")]); return Promise.resolve("done") }),
        step("next", { needs: ["throws"] }),
    ])
    assert.deepEqual(results.map((each) => [each.state, each.reason]), [["failed", "no such file"], ["failed", "its verdict is not ok"], ["failed", "exit 3"], ["passed", undefined], ["skipped", "throws was failed"]])
    const lasted = (each: StepResult | undefined): number => (Date.parse(String(each?.endedAt)) - Date.parse(String(each?.startedAt))) / 1000
    assert.deepEqual([lasted(results[0]), lasted(results[3])], [60, 60])
})

void test("a cycle or an unknown command inside more is refused before any of its steps, and more is closed once the judge answered", async () => {
    const { orchestrate, called } = fixture({ one: {}, two: {} })
    let late: Parameters<JudgeStep["judge"]>[0] | undefined
    const results = await orchestrate([
        judge("cycle", (more) => more([step("one", { after: ["two"] }), step("two", { after: ["one"] })])),
        judge("unknown", (more) => more([step("one"), step("three")])),
        judge("outside", (more) => more([step("one", { after: ["cycle"] })])),
        judge("careless", async (more) => { void more([step("three")]); await new Promise((next) => setImmediate(next)); return { ok: true } }),
        judge("keeps", (more) => { late = more; return Promise.resolve(true) }),
    ])
    assert.deepEqual(statesOf(results), ["cycle failed", "unknown failed", "outside failed", "careless failed", "keeps passed"])
    assert.match(String(results[0]?.reason), /ORCHESTRATE_PLAN_WRONG: no step was started: one, two wait for each other/u)
    assert.throws(() => late?.([step("one")]), /after it had answered/u)
    assert.deepEqual(called, [])
})

const door = doorOn()
const live = { nowMs: Date.now, planned: recordPlan, coordinate: <T>(asked: Coordination, work: () => Promise<T>): Promise<T> => coordinateOn(door.ledger, asked, work) }
const rowsOf = (label: string): Record<string, unknown>[] => withCore((db) => db.prepare("SELECT * FROM runs WHERE label = ? ORDER BY rowid").all(label))
const callRun: CallCommand = (one) => async () => {
    const ran = await runOn(door, { kind: "install", label: one.id, cwd: store.dir, argv: [process.execPath, "-e", one.args.join(" ")] })
    return { state: ran.state === "queued" || ran.state === "running" ? "lost" : ran.state, runId: ran.id, output: ran.stdout, reason: ran.reason }
}

void test("one coordinator row is the parent of every run, those of a judge too, and an orchestrator inside another hangs its own from it", async () => {
    const inner: CallCommand = (one) => one.command === "nested"
        ? async () => {
            const results = await orchestrateOn(live, [{ id: "deep child", command: "node", args: ["console.log('deep')"] }], { call: inner, label: "inner check", cwd: store.dir, kind: "check" })
            return { state: results[0]?.state === "passed" ? "passed" : "failed", output: results }
        }
        : callRun(one)
    const results = await orchestrateOn(live, [
        { id: "plain child", command: "node", args: ["console.log('plain')"] },
        judge("j", async (more) => { await more([{ id: "judged child", command: "node", args: ["process.exit(3)"] }]); return { ok: true } }),
        { id: "n", command: "nested", args: [] },
    ], { call: inner, label: "outer gate", cwd: store.dir, kind: "gate" })
    assert.deepEqual([statesOf(results), results[0]?.output], [["plain child passed", "j passed", "n passed"], "plain"])
    const [outer] = rowsOf("outer gate")
    const [nested] = rowsOf("inner check")
    assert.deepEqual([outer?.kind, outer?.state, outer?.parent_id, outer?.child_pid], ["gate", "passed", null, null])
    assert.equal(nested?.parent_id, outer?.id)
    assert.deepEqual(["plain child", "judged child", "deep child"].map((label) => rowsOf(label).map((row) => [row.parent_id, row.state])), [[[outer?.id, "passed"]], [[outer?.id, "failed"]], [[nested?.id, "passed"]]])
    assert.equal(rowsOf("plain child")[0]?.id, results[0]?.runId)
    const plansOf = (row: Record<string, unknown> | undefined): unknown[] =>
        readFileSync(String(row?.log_path), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { readonly type: string; readonly steps?: unknown }).filter((line) => line.type === "plan").map((line) => line.steps)
    assert.deepEqual(plansOf(outer), [
        [{ id: "plain child", label: "node console.log('plain')" }, { id: "j", label: "j", kind: "judge" }, { id: "n", label: "nested" }],
        [{ id: "judged child", label: "node process.exit(3)" }],
    ], "its log names the steps before they start, those of a judge once it asks")
    assert.deepEqual(plansOf(nested), [[{ id: "deep child", label: "node console.log('deep')" }]])
})

void test("Ctrl+C ends every child, starts nothing more and leaves no row running", () => {
    const at = (file: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, file)).href)
    // A run that never ends by itself, with a child of its own; one that waits for its turn beside it, and one that waits for the first.
    const script = `
        import { runOn } from ${at("../process/index.js")}
        import { coordinateOn } from ${at("../process/coordinate.js")}
        import { turnsOf } from ${at("../process/turns.js")}
        import { doorOn } from ${at("../process/door-fixture.js")}
        import { orchestrateOn } from ${at("index.js")}
        const door = doorOn({ takeTurn: turnsOf(1) })
        const cwd = ${JSON.stringify(store.dir)}
        const pids = []
        const tree = "const c = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); console.log(c.pid); setInterval(() => {}, 1000)"
        const seen = (chunk) => { pids.push(Number(String(chunk))); if (pids.length === 2) setTimeout(() => process.emit("SIGINT"), 300) }
        const call = (one) => async () => {
            const ran = await runOn(door, { kind: "install", label: one.id, cwd, argv: [process.execPath, "-e", tree], onOutput: seen, onSpawn: (pid) => pids.unshift(pid) })
            return { state: ran.state, runId: ran.id, output: null, reason: ran.reason }
        }
        const host = { nowMs: Date.now, planned: () => undefined, coordinate: (asked, work) => coordinateOn(door.ledger, asked, work) }
        const steps = [{ id: "held", command: "x", args: [] }, { id: "queued", command: "x", args: [] }, { id: "waiting", command: "x", args: [], after: ["held"] }]
        const gone = (pid) => { try { process.kill(pid, 0); return false } catch { return true } }
        try {
            await orchestrateOn(host, steps, { call, label: "interrupted gate", cwd })
            console.log("not refused")
        } catch (error) {
            // Windows drops an ended process when it gets to it; a child nobody ended lives past any limit.
            const until = Date.now() + 20_000
            while (!pids.every(gone) && Date.now() < until) await new Promise((next) => setTimeout(next, 50))
            console.log(JSON.stringify({ code: error.code, exitCode: error.exitCode, children: pids.length, gone: pids.every(gone), listeners: process.listenerCount("SIGINT") }))
        }`
    const ran = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", timeout: 60_000, env: process.env })
    assert.deepEqual(JSON.parse(ran.stdout), { code: "RUN_INTERRUPTED", exitCode: 130, children: 2, gone: true, listeners: 0 }, ran.stderr)
    assert.deepEqual([rowsOf("interrupted gate"), rowsOf("held"), rowsOf("queued")].map((rows) => rows.map((row) => row.state)), [["stopped"], ["stopped"], ["stopped"]])
    assert.deepEqual([rowsOf("held")[0]?.reason, rowsOf("interrupted gate")[0]?.reason, rowsOf("waiting").length], ["interrupted", "interrupted", 0])
    assert.equal(withCore((db) => db.prepare("SELECT count(*) AS open FROM runs WHERE state IN ('queued', 'running')").get())?.open, 0)
})
