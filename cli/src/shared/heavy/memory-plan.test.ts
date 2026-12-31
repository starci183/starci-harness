// The memory plan of `app check` (RAM-SIZING) and the fixed sizing of a test run: the check's own heap from the indexed source, the
// parent's re-execution rule, and a test run's workers, caps and arguments, process limits that never decide admission.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { candidateConfig, readHeavyRules } from "../config/runtime-config.js"
import { testRunEnv } from "./child.js"
import { heavyDefaults, parseHeavyRules, testRunSizing } from "./rules.js"
import type { HeavyRules } from "./rules.js"
import { formatPlan, MEMORY_REEXEC_ENV, needsReexec, planMemory, type Scope } from "./memory-plan.js"

const rules: HeavyRules = parseHeavyRules(heavyDefaults)

const REFERENCE: Scope = { source: { files: 6_000, bytes: 6_500_000 } }

void test("the plan holds the check's own heap from the indexed source", () => {
    const plan = planMemory(REFERENCE, rules)
    assert.equal(plan.parentMb, 3072, "1024 + 0.25 a file + 4 a thousand lines, rounded up")
    assert.equal(planMemory({ source: { files: 0, bytes: 0 } }, rules).parentMb, 2048, "the floor")
    assert.equal(planMemory({ source: { files: 100_000, bytes: 0 } }, rules).parentMb, 16384, "the ceiling")
})

void test("the heap of a large app is over what node gives by itself", () => {
    const scope = { source: { files: 14_037, bytes: 45_339_347 } }
    const defaults = { ...rules, plan: { ...rules.plan, parent: { ...rules.plan.parent, minMb: 2048 } } }
    const plan = planMemory(scope, defaults)
    assert.equal(plan.parentMb, 8192)
    assert.equal(needsReexec(plan, {}, 4288), true)
    assert.equal(needsReexec(plan, {}, 8390), false)
})

void test("a private plan override retains the other built-in fields, and an unknown key is refused with what to delete", () => {
    const configured = (plan: Record<string, unknown>): HeavyRules => candidateConfig.run({ name: "heavy.yaml", data: { plan } }, readHeavyRules)
    const custom = configured({ parent: { minMb: 4096 } })
    assert.equal(planMemory(REFERENCE, custom).parentMb, 4096)
    assert.equal(custom.plan.parent.maxMb, rules.plan.parent.maxMb)
    assert.throws(() => configured({ lintChunk: { files: 600 } }), /delete `plan\.lintChunk` from the file/u)
})

void test("the preload gives each forked worker the worker heap in place of the parent's", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "starci-worker-heap-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    const env = testRunEnv(testRunSizing(rules, 28), "")
    const child = join(dir, "child.cjs")
    writeFileSync(child, "const v8 = require('node:v8'); process.stdout.write(String(Math.round(v8.getHeapStatistics().heap_size_limit / 1048576)) + ' ' + (process.env.NODE_OPTIONS ?? ''))\n")
    const parent = join(dir, "parent.cjs")
    writeFileSync(parent, `const { fork } = require("node:child_process"); const c = fork(${JSON.stringify(child)}, [], { silent: true, env: { ...process.env } }); let out = ""; c.stdout.on("data", (d) => { out += d }); c.on("close", () => { process.stdout.write(out) })\n`)
    const run = spawnSync(process.execPath, [parent], { encoding: "utf8", env: { ...process.env, ...env } })
    const [limit = "0", ...options] = run.stdout.split(" ")
    assert.ok(Math.abs(Number(limit) - rules.testRun.workerMb) < 300, `the worker's heap limit is its ${String(rules.testRun.workerMb)} MB cap (${limit})`)
    assert.match(options.join(" "), new RegExp(`--max-old-space-size=${String(rules.testRun.workerMb)}`, "u"))
    assert.doesNotMatch(options.join(" "), /starci-jest-worker-heap/u, "the preload is not loaded again by the worker")
})

void test("the check re-executes itself only when node's heap is under the plan, and never twice", () => {
    const plan = planMemory(REFERENCE, rules)
    assert.equal(needsReexec(plan, {}, 4144), false, "4 GB holds the streamed parent of 3 GB")
    assert.equal(needsReexec({ ...plan, parentMb: 5632 }, {}, 4144), true)
    const replacement = { [MEMORY_REEXEC_ENV]: String(process.ppid) }
    assert.equal(needsReexec({ ...plan, parentMb: 5632 }, replacement, 4144), false)
    const nested = { [MEMORY_REEXEC_ENV]: String(process.ppid + 1) }
    assert.equal(needsReexec({ ...plan, parentMb: 5632 }, nested, 4144), true, "a nested check has its own V8 limit")
    assert.equal(needsReexec({ ...plan, parentMb: 5632 }, nested, 8192), false)
})

void test("--explain prints the test run's sizing", () => {
    const lines = formatPlan(planMemory(REFERENCE, rules), rules, 28)
    assert.ok(lines.some((line) => line.includes("a test run: parent") && line.includes("14 workers at 1536 MB")), lines.join("\n"))
})
