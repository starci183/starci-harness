// The caller of the registry: a step is the command line a person would type, refused before it runs when it is none, and its answer goes back unprinted.
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { callerOf, profileOf } from "./call.js"
import { readCommandLine } from "../command-line.js"
import { Refusal } from "../errors.js"
import { runOn } from "../heavy/index.js"
import type { RunRequest, RunResult } from "../heavy/index.js"
import { doorOn, ownStore, steadyMachine } from "../heavy/virtual-host-fixture.js"
import { STEP_FACTS, orchestrate } from "./index.js"
import type { CommandStep, StepFacts } from "./index.js"
import { withCore } from "../state/store.js"
import { WRITERS } from "../verb.js"
import type { AnyVerb, RawFlagValues, VerbContext, VerbResult } from "../verb.js"

const store = ownStore("starci-call-")
test.after(store.remove)
const other = join(store.dir, "other")
mkdirSync(other)

const seen: { readonly path: string; readonly context: VerbContext; readonly flags: RawFlagValues }[] = []
const verb = (path: AnyVerb["path"], more: Partial<AnyVerb> = {}, answer: VerbResult<unknown> = { data: path.join(" "), message: "said" }): AnyVerb => ({
    path, summary: "a verb of the spec", effect: "read", roles: WRITERS, schema: "starci/spec", flags: {}, ...more,
    run: (context, flags) => {
        seen.push({ path: path.join(" "), context, flags })
        return Promise.resolve(answer)
    },
})
const run = (state: NonNullable<VerbResult<unknown>["run"]>["state"], exitCode: number, reason?: string): VerbResult<unknown> => ({ data: state, message: "", exitCode, run: { id: "0123456789abcdef", state, reason } })
const verbs: readonly AnyVerb[] = [
    verb(["npm", "exec"], { flags: { command: { kind: "rest", required: true, summary: "" }, kind: { kind: "string", summary: "" }, smoke: { kind: "boolean", summary: "" } } }),
    verb(["app", "check"], { forward: true, flags: { args: { kind: "rest", summary: "" } } }),
    verb(["check"], { flags: { base: { kind: "string", summary: "" } } }),
    verb(["check", "one"], { flags: { file: { kind: "string", positional: true, required: true, summary: "" } } }),
    verb(["os", "exec"], { flags: { cwd: { kind: "string", summary: "" } } }),
    verb(["say", "red"], {}, { data: { findings: 2 }, message: "", exitCode: 3 }),
    verb(["say", "measured"], {}, run("measured", 4)), verb(["say", "stopped"], {}, run("stopped", 124, "timeout")), verb(["say", "lost"], {}, run("lost", 1)),
    verb(["say", "passed"], {}, run("passed", 0)), verb(["say", "odd"], {}, run("passed", 1)), verb(["say", "running"], {}, run("running", 1)),
    verb(["deps", "write"], { effect: "local-write" }),
]
const call = callerOf({ cwd: store.dir, verbs })
const step = (command: string, args: readonly string[] = [], more: Partial<CommandStep> = {}): CommandStep => ({ id: command, command, args, ...more })
const last = (): (typeof seen)[number] => {
    const at = seen.at(-1)
    assert.ok(at !== undefined)
    return at
}

void test("a step is read as the command line a person types, and the command is told what the orchestrator knows of it", async () => {
    const answered = await call(step("npm exec", ["--kind", "build", "--", "node", "worker.mjs", "--job", "x"], { kind: "build", env: { A: "1" }, timeoutMs: 5000, maxOutputBytes: 9, restartable: false, priority: 2 }))()
    assert.deepEqual(answered, { state: "passed", output: "npm exec" })
    const { context, flags } = last()
    assert.deepEqual(flags, { command: ["node", "worker.mjs", "--job", "x"], kind: "build", smoke: false })
    assert.deepEqual(context.step, { kind: "build", env: { A: "1" }, timeoutMs: 5000, maxOutputBytes: 9, restartable: false, priority: 2 })
    // It prints nothing of its own: the answer is the orchestrator's to show.
    assert.deepEqual([context.json, context.cwd, context.verbs], [true, store.dir, verbs])
    await call(step("app check", ["--level", "dev", "--help"]))()
    assert.deepEqual([last().path, last().flags], ["app check", { args: ["--level", "dev", "--help"] }])
    await call(step("check one", ["a.ts"]))()
    assert.deepEqual(last().flags, { file: "a.ts" })
})

void test("each fact a step names reaches the request of the run its command starts, and one it leaves out replaces nothing", async () => {
    const machine = steadyMachine()
    const asked: RunRequest[] = []
    const own: RunRequest = { kind: "build", label: "npm exec node", cwd: store.dir, argv: [process.execPath, "-e", "console.log(process.env.KEPT, process.env.ADDED, process.env.STARCI_LOCAL_ROOT)"], timeoutMs: 60_000 }
    const heavy: AnyVerb = {
        ...verb(["npm", "exec"]),
        run: async (context) => {
            const request = { ...own, ...context.step }
            asked.push(request)
            const ran = await runOn(doorOn(machine), request)
            return { data: ran, message: "", exitCode: ran.exitCode ?? 1, run: ran }
        },
    }
    const callHeavy = callerOf({ cwd: store.dir, verbs: [heavy] })
    const facts: Required<StepFacts> = {
        kind: "test", label: "lint be part 2", env: { ADDED: "added" }, baseEnv: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, KEPT: "kept" }, timeoutMs: 30_000, maxOutputBytes: 1000,
        restartable: false, priority: 4, cacheMode: "cache", workers: 1, workloadDir: other,
    }
    assert.deepEqual(Object.keys(facts).sort((a, b) => a.localeCompare(b)), [...STEP_FACTS].sort((a, b) => a.localeCompare(b)))
    const { state, output, runId } = await callHeavy(step("npm exec", [], facts))()
    assert.deepEqual(asked[0], { ...own, ...facts })
    const { stdout, workers } = output as RunResult
    assert.deepEqual([state, stdout.trim(), workers], ["passed", "kept added undefined", 1])
    const row = withCore((db) => db.prepare("SELECT label, kind FROM runs WHERE id = ?").get(runId ?? ""))
    assert.deepEqual([row?.label, row?.kind], ["lint be part 2", "test"])
    await callHeavy(step("npm exec", [], { label: "alone" }))()
    assert.deepEqual(asked[1], { ...own, label: "alone" })
})

void test("a step runs in its own folder, else in the orchestrator's, and --cwd counts from there as when typed", async () => {
    const cwdOf = async (one: CommandStep): Promise<string> => {
        await call(one)()
        return last().context.cwd
    }
    assert.equal(await cwdOf(step("check")), store.dir)
    assert.equal(await cwdOf(step("check", [], { cwd: other })), other)
    assert.equal(await cwdOf(step("check", ["--cwd", "other"])), other)
    assert.equal(await cwdOf(step("os exec", ["--cwd", "other"])), store.dir)
    assert.equal(last().flags.cwd, "other")
})

void test("a step that is no command, or a wrong one, is refused before anything runs", () => {
    const before = seen.length
    const refused = (one: CommandStep, word: RegExp): void => {
        assert.throws(() => call(one), (error: unknown) => error instanceof Refusal && error.code === "CLI_USAGE" && word.test(error.message))
    }
    refused(step("npm fly"), /npm fly is no command/u)
    refused(step("npm exec --kind", ["build"]), /is no command/u)
    refused(step("npm exec"), /missing required argument/u)
    refused(step("check one", ["a.ts", "--deep"]), /unknown option/u)
    refused(step("check", ["one", "a.ts"]), /is check one, not check/u)
    refused(step("check", ["--help"]), /./u)
    assert.equal(seen.length, before)
})

void test("a step has the state of its run, else what its exit code says, and is never better than either", async () => {
    const said = async (command: string): Promise<unknown[]> => {
        const { state, runId, reason } = await call(step(command))()
        return [state, runId, reason]
    }
    const id = "0123456789abcdef"
    assert.deepEqual(await said("say measured"), ["measured", id, undefined])
    assert.deepEqual(await said("say stopped"), ["stopped", id, "timeout"])
    assert.deepEqual(await said("say lost"), ["lost", id, undefined])
    assert.deepEqual(await said("say passed"), ["passed", id, undefined])
    assert.deepEqual(await said("say odd"), ["failed", undefined, "exit 1"])
    assert.deepEqual(await said("say running"), ["failed", undefined, "exit 1"])
    assert.deepEqual(await call(step("say red"))(), { state: "failed", output: { findings: 2 }, reason: "exit 3" })
})

void test("a step whose verb has a row of its own when typed has it here too, under the orchestrator's", async () => {
    const results = await orchestrate([step("deps write"), step("check one", ["a.ts"], { needs: ["deps write"] })], { call, label: "spec outer", cwd: store.dir })
    assert.deepEqual(results.map((each) => each.state), ["passed", "passed"])
    const all = withCore((db) => db.prepare("SELECT id, parent_id, label, mode, state FROM runs ORDER BY rowid").all())
    const rows = all.slice(all.findIndex((row) => row.label === "spec outer"))
    const [outer] = rows
    assert.deepEqual(rows.map((row) => [row.label, row.mode, row.state, row.parent_id]), [["spec outer", "coordinator", "passed", null], ["deps write", "coordinator", "passed", outer?.id], ["check one", "coordinator", "passed", outer?.id]])
})

void test("app check has a row for its own process, and app emit none beside the one its plan writes", () => {
    assert.equal(profileOf(verb(["app", "check"], { effect: "local-write" }), {}), "check")
    assert.equal(profileOf(verb(["app", "emit"], { effect: "local-write" }), {}), undefined)
})

void test("a registry of hundreds of commands reads a step in little time", () => {
    const many = Array.from({ length: 300 }, (_, at) => verb([`group-${String(at % 20)}`, `verb-${String(at)}`], { flags: { file: { kind: "string", positional: true, summary: "" }, deep: { kind: "boolean", summary: "" } } }))
    const from = performance.now()
    const { verb: read, options } = readCommandLine(["group-19", "verb-299", "--cwd", other], many)
    assert.deepEqual([read.path, options.cwd], [["group-19", "verb-299"], other])
    assert.ok(performance.now() - from < 500)
})
