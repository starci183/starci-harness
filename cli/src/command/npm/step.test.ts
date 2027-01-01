// What an orchestrator knows of a step (context.step) reaches the child, and what the run came to reaches the orchestrator, through the real door on a store of the spec's own.
import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { runOn } from "../../shared/process/index.js"
import type { RunRequest, RunResult } from "../../shared/process/index.js"
import { doorOn, ownStore } from "../../shared/process/door-fixture.js"
import type { StepFacts } from "../../shared/orchestrate/index.js"
import type { VerbContext, VerbResult } from "../../shared/verb.js"
import type { CommandOutcome } from "../../shared/outcome.js"
import { npmExec } from "./exec.js"
import { answer, callOf } from "./request.js"

const store = ownStore("starci-npm-step-")
test.after(store.remove)
const app = join(store.dir, "app")
mkdirSync(app)
writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", version: "1.0.0" }))

const host = doorOn()
const door = (request: RunRequest): Promise<RunResult> => runOn(host, request)

/** `starci npm exec -- node <script>` as an orchestrator calls it. */
const called = async (script: string, step: StepFacts, flags: { readonly timeout?: string } = {}): Promise<VerbResult<CommandOutcome>> => {
    const file = join(app, "job.cjs")
    writeFileSync(file, script)
    const context: VerbContext = { cwd: app, tree: "none", treeRoot: undefined, verbs: [], json: true, progress: () => undefined, call: () => () => Promise.reject(new Error("no step here")), step }
    const call = callOf(context, { kind: undefined, timeout: flags.timeout })
    return answer(context, await npmExec({ ...call, lane: "spec", command: ["node", file] }, door))
}

void test("a step's kind and env reach the child, and the verb says which run it was", async () => {
    const done = await called("console.log(process.env.JOB)", { kind: "tsc", env: { JOB: "from the step" } })
    assert.equal(done.data.stdout, "from the step")
    assert.equal(done.data.kind, "tsc")
    assert.equal(done.exitCode, 0)
    assert.ok(done.run)
    assert.equal(done.run.state, "passed")
    assert.match(done.run.id ?? "", /^[0-9a-f]{16}$/u)
})

void test("a step's deadline and output limit reach the child; the command's own --timeout comes first", async () => {
    const late = await called("setTimeout(() => {}, 60000)", { kind: "tsc", timeoutMs: 1000 })
    assert.deepEqual([late.run?.state, late.run?.reason], ["stopped", "timeout"])
    assert.notEqual(late.exitCode, 0)
    const typed = await called("setTimeout(() => {}, 60000)", { kind: "tsc", timeoutMs: 600_000 }, { timeout: "1" })
    assert.deepEqual([typed.run?.state, typed.run?.reason], ["stopped", "timeout"])
    const loud = await called("console.log('x'.repeat(5000))", { kind: "tsc", maxOutputBytes: 1000 })
    assert.deepEqual([loud.run?.state, loud.run?.reason], ["failed", "output over 1000 bytes"])
})

void test("a step hears what its command prints while it runs", async () => {
    const heard: string[] = []
    const done = await called("console.error('one'); console.log('two')", { kind: "tsc", onOutput: (chunk, stream) => void heard.push(`${stream}: ${String(chunk).trim()}`) })
    assert.deepEqual([done.exitCode, heard.sort((a, b) => a.localeCompare(b))], [0, ["stderr: one", "stdout: two"]])
})

void test("the name, workers and whole environment a step gives reach the run, and its times come back", async () => {
    const facts: StepFacts = { kind: "test", label: "check tests", workers: 1, baseEnv: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ONLY: "this" } }
    process.env.STARCI_STEP_SPEC = "of the caller"
    const done = await called("console.log(process.env.ONLY, process.env.STARCI_STEP_SPEC)", facts)
    delete process.env.STARCI_STEP_SPEC
    assert.equal(done.data.stdout, "this undefined")
    assert.equal(done.data.command, "check tests")
    assert.equal(done.data.workers, 1)
    assert.ok(done.data.startedAt !== null && done.data.endedAt !== null && done.data.startedAt <= done.data.endedAt)
})
