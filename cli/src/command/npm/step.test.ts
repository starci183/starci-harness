// What an orchestrator knows of a step (context.step) reaches the child, and what the run came to reaches the orchestrator, through the real door on a store of the spec's own.
import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { runOn } from "../../shared/heavy/index.js"
import type { RunRequest, RunResult } from "../../shared/heavy/index.js"
import { doorOn, ownStore, steadyMachine } from "../../shared/heavy/virtual-host-fixture.js"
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

const host = doorOn(steadyMachine())
const door = (request: RunRequest): Promise<RunResult> => runOn(host, request)

/** `starci npm exec -- node <script>` as an orchestrator calls it. */
const called = async (script: string, step: StepFacts, flags: { readonly smoke?: boolean; readonly timeout?: string } = {}): Promise<VerbResult<CommandOutcome>> => {
    const file = join(app, "job.cjs")
    writeFileSync(file, script)
    const context: VerbContext = { cwd: app, tree: "none", treeRoot: undefined, verbs: [], json: true, progress: () => undefined, call: () => () => Promise.reject(new Error("no step here")), step }
    const call = callOf(context, { kind: undefined, smoke: flags.smoke ?? false, timeout: flags.timeout })
    return answer(context, await npmExec({ ...call, lane: "spec", command: ["node", file] }, door), flags.smoke ?? false)
}

void test("a step's kind and env reach the child, and the verb says which run it was", async () => {
    const done = await called("console.log(process.env.JOB)", { kind: "tsc", env: { JOB: "from the step" }, restartable: false })
    assert.equal(done.data.stdout, "from the step")
    assert.equal(done.data.kind, "tsc")
    assert.equal(done.exitCode, 0)
    assert.equal(done.run?.state, "passed")
    assert.match(done.run?.id ?? "", /^[0-9a-f]{16}$/u)
})

void test("a step's deadline and output limit reach the child; the command's own --timeout comes first", async () => {
    const late = await called("setTimeout(() => {}, 60000)", { kind: "tsc", timeoutMs: 1000, restartable: false })
    assert.deepEqual([late.run?.state, late.run?.reason], ["stopped", "timeout"])
    assert.notEqual(late.exitCode, 0)
    const typed = await called("setTimeout(() => {}, 60000)", { kind: "tsc", timeoutMs: 600_000, restartable: false }, { timeout: "1" })
    assert.deepEqual([typed.run?.state, typed.run?.reason], ["stopped", "timeout"])
    const loud = await called("console.log('x'.repeat(5000))", { kind: "tsc", maxOutputBytes: 1000, restartable: false })
    assert.deepEqual([loud.run?.state, loud.run?.reason], ["failed", "output over 1000 bytes"])
})

void test("the name, cache mode, workers and whole environment a step gives reach the run, and its times come back", async () => {
    const facts: StepFacts & Pick<RunRequest, "label" | "cacheMode" | "workers" | "baseEnv"> = { kind: "test", restartable: false, label: "check tests", cacheMode: "no-cache", workers: 1, baseEnv: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ONLY: "this" } }
    process.env.STARCI_STEP_SPEC = "of the caller"
    const done = await called("console.log(process.env.ONLY, process.env.STARCI_STEP_SPEC)", facts)
    delete process.env.STARCI_STEP_SPEC
    assert.equal(done.data.stdout, "this undefined")
    assert.equal(done.data.command, "check tests")
    assert.equal(done.data.workers, 1)
    assert.ok(done.data.startedAt !== null && done.data.endedAt !== null && done.data.startedAt <= done.data.endedAt)
})

void test("a run that was only measured comes back as measured, never as passed or failed", async () => {
    const measured = await called("process.exit(0)", { kind: "tsc" }, { smoke: true })
    assert.equal(measured.run?.state, "measured")
    assert.notEqual(measured.exitCode, 0)
})
