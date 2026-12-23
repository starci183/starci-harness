// run(): what a caller gets back from a child that did not end by itself, over the built function and real processes.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { TIMED_OUT, run } from "./index.js"

const state = mkdtempSync(join(tmpdir(), "starci-heavy-run-"))
process.env.STARCI_LOCAL_ROOT = state

test.after(() => {
    rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const node = (script: string): readonly string[] => [process.execPath, "-e", script]

void test("an exit code is the run's own answer: 0 passed, any other failed with it", async () => {
    const green = await run({ kind: "install", label: "spec green", cwd: state, argv: node("console.log('out')") })
    assert.deepEqual([green.state, green.exitCode, green.stdout, green.reason], ["passed", 0, "out", undefined])
    const red = await run({ kind: "install", label: "spec red", cwd: state, argv: node("console.error('why'); process.exit(3)") })
    assert.deepEqual([red.state, red.exitCode, red.stderr, red.reason], ["failed", 3, "why", "exit 3"])
})

void test("a run its deadline ended is stopped, never failed, with what it had printed", async () => {
    const late = await run({ kind: "build", label: "spec late", cwd: state, timeoutMs: 1500, argv: node("console.log('so far'); console.error('note'); setTimeout(() => {}, 60000)") })
    assert.deepEqual([late.state, late.exitCode, late.reason, late.stdout], ["stopped", null, TIMED_OUT, "so far"])
    assert.match(late.stderr, /^note/u)
})

void test("output past maxOutputBytes fails the run with the reason, and is never cut silently", async () => {
    const loud = await run({ kind: "build", label: "spec loud", cwd: state, maxOutputBytes: 1000, argv: node("console.error('first'); setInterval(() => console.log('x'.repeat(400)), 20)") })
    assert.deepEqual([loud.state, loud.exitCode, loud.reason], ["failed", null, "output over 1000 bytes"])
    assert.match(loud.stderr, /^first/u)
})

void test("a child that aborts hands its diagnostic back in stderr", async () => {
    const script = "console.error('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'); process.abort()"
    const dead = await run({ kind: "build", label: "spec abort", cwd: state, maxOutputBytes: 100_000, argv: node(script) })
    assert.equal(dead.state, "failed")
    assert.match(dead.stderr, /FATAL ERROR: Reached heap limit/u)
})
