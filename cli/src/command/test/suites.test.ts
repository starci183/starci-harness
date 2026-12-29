// The run `starci test integration|e2e` makes and the report it prints. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { REPORT_ENV, WORKERS_ENV, hasContractSpecs, linesOf, reportOf, suiteArgv, suitePassed, testContractVerb, testE2eVerb, testIntegrationVerb, specPattern, workersOf, worldRun } from "./suites.js"
import type { WorldLine } from "./suites.js"

void test("an empty contract tree does not claim a passed suite", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-contract-"))
    try {
        const scope = join(root, "be", "src", "tests", "contract", "provider")
        assert.equal(hasContractSpecs(root), false)
        mkdirSync(scope, { recursive: true })
        writeFileSync(join(scope, "helper.ts"), "")
        assert.equal(hasContractSpecs(root), false)
        writeFileSync(join(scope, "response.contract-spec.ts"), "")
        assert.equal(hasContractSpecs(root), true)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("the contract verb is a world verb like the other two, with the same flags", () => {
    assert.deepEqual(testContractVerb.path, ["test", "contract"])
    assert.deepEqual(suiteArgv("contract", []), ["npm", "run", "test:contract"])
    assert.deepEqual(suiteArgv("contract", ["billing", "course"]), ["npm", "run", "test:contract", "--", "--testPathPattern=billing|course"])
})

void test("the verbs are `test integration`, `test e2e` and `test contract`, local-write, on request", () => {
    assert.deepEqual(testIntegrationVerb.path, ["test", "integration"])
    assert.deepEqual(testE2eVerb.path, ["test", "e2e"])
    for (const verb of [testIntegrationVerb, testE2eVerb, testContractVerb]) {
        assert.equal(verb.effect, "local-write")
        assert.deepEqual(Object.keys(verb.flags).sort((left, right) => left.localeCompare(right)), ["spec", "workers"])
    }
})

void test("a spec without a sandbox is reported separately from the files that passed", () => {
    const lines: WorldLine[] = [
        { spec: "be/a.contract-spec.ts", kind: "contract", outcome: "ran", ms: 900, why: "selected" },
        { spec: "be/b.contract-spec.ts", kind: "contract", outcome: "skipped", ms: 10, why: "no sandbox" },
    ]
    assert.equal(
        reportOf(lines),
        [
            "ran     be/a.contract-spec.ts  900ms, selected",
            "skipped be/b.contract-spec.ts  no sandbox",
            "2 spec file(s): 1 ran, 0 failed, 1 skipped; 900ms spent",
        ].join("\n"),
    )
})

void test("a run is the app's own script of the kind, on the declared workers", () => {
    const plain = worldRun("integration", { spec: [], workers: undefined }, "/tmp/report.json")
    assert.deepEqual(plain.argv, ["npm", "run", "test:integration"])
    assert.deepEqual(plain.env, { [REPORT_ENV]: "/tmp/report.json" }, "the workers are the app's own declaration")
})

void test("--spec names the files as one escaped --testPathPattern= after `--`, --workers sets the worker count", () => {
    const run = worldRun("e2e", { spec: ["be\\src\\tests\\e2e\\todo\\flow.e2e-spec.ts", "other.e2e-spec"], workers: 3 }, "r.json")
    assert.deepEqual(run.argv, ["npm", "run", "test:e2e", "--", "--testPathPattern=be/src/tests/e2e/todo/flow\\.e2e-spec\\.ts|other\\.e2e-spec"])
    assert.deepEqual(run.env, { [REPORT_ENV]: "r.json", [WORKERS_ENV]: "3" })
})

void test("--workers is a positive integer and absent by default, so the app's declaration decides", () => {
    assert.equal(workersOf(undefined), undefined)
    assert.equal(workersOf("4"), 4)
    for (const wrong of ["0", "-2", "1.5", "two", ""]) assert.throws(() => workersOf(wrong), { code: "TEST_WORLD_WORKERS" }, wrong)
})

void test("the runner's report file is read, and a missing or foreign one is no lines", () => {
    const lines: WorldLine[] = [{ spec: "be/a.e2e-spec.ts", kind: "e2e", outcome: "ran", ms: 1500, why: "x" }]
    assert.deepEqual(linesOf(JSON.stringify({ lines, summary: "s" })), lines)
    for (const text of ["", "not json", "[]", "null", JSON.stringify({ lines: "x" })]) assert.deepEqual(linesOf(text), [], text)
})

void test("the report names each spec file with its time and sums their durations", () => {
    const lines: WorldLine[] = [
        { spec: "be/a.e2e-spec.ts", kind: "e2e", outcome: "ran", ms: 4200, why: "exclusive, alone" },
        { spec: "be/b.e2e-spec.ts", kind: "e2e", outcome: "ran", ms: 2000, why: "selected" },
        { spec: "be/c.e2e-spec.ts", kind: "e2e", outcome: "failed", ms: 500, why: "selected" },
    ]
    assert.equal(
        reportOf(lines),
        [
            "ran     be/a.e2e-spec.ts  4.2s, exclusive, alone",
            "ran     be/b.e2e-spec.ts  2.0s, selected",
            "FAILED  be/c.e2e-spec.ts  500ms, selected",
            "3 spec file(s): 2 ran, 1 failed; 6.7s spent",
        ].join("\n"),
    )
})

void test("a spec is never a bare argument that jest --selectProjects would read as a project name", () => {
    const run = worldRun("integration", { spec: ["src/a(1).spec.ts"], workers: undefined }, "r.json")
    assert.equal(run.argv.length, 5)
    assert.ok(run.argv[4]?.startsWith("--testPathPattern="))
    assert.equal(new RegExp(run.argv[4]?.slice("--testPathPattern=".length) ?? "").test("D:/app/be/src/a(1).spec.ts"), true)
    assert.equal(specPattern("a.b"), "a\\.b")
})


void test("a successful process alone cannot prove a missing file, a sandbox skip or a failed retry", () => {
    const line: WorldLine = { spec: "be/src/tests/e2e/a.e2e-spec.ts", kind: "e2e", outcome: "ran", ms: 30, why: "selected" }
    assert.equal(suitePassed([line], ["be\\src\\tests\\e2e\\a.e2e-spec.ts"]), true)
    assert.equal(suitePassed([line], ["a.e2e", "missing.e2e"]), false)
    assert.equal(suitePassed([], []), false)
    for (const outcome of ["skipped", "failed"] as const) assert.equal(suitePassed([line, { ...line, outcome }], []), false)
    assert.throws(() => suiteArgv("e2e", [""]), { code: "TEST_WORLD_SPEC" })
})
