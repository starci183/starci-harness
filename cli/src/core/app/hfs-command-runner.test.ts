// The governed command runner @starci/hfs gets (`stackIo.heavy`): a release gate row of the `test` kind is sized with the workers its slot was admitted with,
// whether it names jest or is an npm script (also behind cmd.exe on Windows); any other kind runs its argv as it was asked.
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { HEAVY_PARENTS_ENV, governed, loadHeavyRules, testRunSizing, testWorkerCap, type Held, type HeavyKind, type withHeavySlot } from "../resources/heavy.js"
import type { captureCommand, RunOptions } from "../../shared/exec.js"
import { hfsCommandRunner, hfsNodeRunner, sizedTestArgv } from "./hfs.js"

const state = mkdtempSync(join(tmpdir(), "starci-runner-"))
process.env.STARCI_LOCAL_ROOT = state
Reflect.deleteProperty(process.env, HEAVY_PARENTS_ENV)
delete process.env.CI
test.after(() => {
    rmSync(state, { recursive: true, force: true })
})

const GB = 1024
const rules = loadHeavyRules(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "ops"))
const pace = { ...rules, pollSeconds: 0.05, testWorkers: "50%" }
const sizing = testRunSizing(rules, 12)
const held: Held = { options: { env: { NODE_OPTIONS: "--max-old-space-size=1234" } }, rules, test: sizing, heapMb: sizing.parentMb }
const flags = [`--maxWorkers=${String(sizing.workers)}`, `--workerIdleMemoryLimit=${String(sizing.workerMb)}MB`]

void test("a test row that is an npm script gets the workers and the worker heap after --", () => {
    assert.deepEqual(sizedTestArgv(["npm", "run", "test:integration"], held), ["npm", "run", "test:integration", "--", ...flags])
    assert.deepEqual(sizedTestArgv(["cmd.exe", "/d", "/s", "/c", "npm", "run", "test:e2e"], held), ["cmd.exe", "/d", "/s", "/c", "npm", "run", "test:e2e", "--", ...flags])
})

void test("a script that already passes -- or the flags keeps what it set", () => {
    assert.deepEqual(sizedTestArgv(["npm", "run", "test", "--", "--ci"], held), ["npm", "run", "test", "--", "--ci", ...flags])
    assert.deepEqual(sizedTestArgv(["npm", "run", "test", "--", "--maxWorkers=2"], held), ["npm", "run", "test", "--", "--maxWorkers=2", flags[1]])
})

void test("a jest argv gets the same flags without --, and an unrelated argv is returned as it is", () => {
    assert.deepEqual(sizedTestArgv(["node", "jest", "--coverage"], held), ["node", "jest", "--coverage", ...flags])
    assert.deepEqual(sizedTestArgv(["docker", "compose", "up"], held), ["docker", "compose", "up"])
})

void test("through the real governor, a test request runs under the parent's heap, the worker heap and the workers its room holds, and a build under its heap cap", async () => {
    const calls: { readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> | undefined }[] = []
    const kinds: HeavyKind[] = []
    const admit: typeof withHeavySlot = <T,>(kind: HeavyKind, label: string, cwd: string, options: RunOptions, work: (held: Held) => Promise<T>): Promise<T> => {
        kinds.push(kind)
        return governed({ rules: pace, totalMb: 64 * GB, freeMb: () => 64 * GB }, kind, label, cwd, options, work)
    }
    const capture: typeof captureCommand = (argv, _cwd, options) => {
        calls.push({ argv, env: options?.env })
        return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false })
    }
    const run = hfsCommandRunner(admit, capture)
    await run({ kind: "test", label: "release gate test:e2e", cwd: state, argv: ["npm", "run", "test:e2e"], env: {} })
    await run({ kind: "build", label: "release gate build-be", cwd: state, argv: ["npm", "run", "build:be"], env: {} })
    const [tested, built] = [calls[0], calls[1]]
    assert.ok(tested && built)
    const workers = testWorkerCap(pace)
    assert.deepEqual(tested.argv, ["npm", "run", "test:e2e", "--", `--maxWorkers=${String(workers)}`, `--workerIdleMemoryLimit=${String(pace.testRun.workerMb)}MB`])
    assert.match(tested.env?.NODE_OPTIONS ?? "", new RegExp(`--max-old-space-size=${String(pace.testRun.parentMb)} --require=.*starci-jest-worker-heap`, "u"))
    assert.equal(tested.env?.STARCI_WORKER_HEAP_MB, String(pace.testRun.workerMb))
    assert.deepEqual(built.argv, ["npm", "run", "build:be"])
    assert.deepEqual(kinds, ["test", "appBuild"], "a build @starci/hfs asks for is an app's own build")
    assert.match(built.env?.NODE_OPTIONS ?? "", new RegExp(`--max-old-space-size=${String(pace.caps.appBuild.capMb)}`, "u"), "an app build runs under the appBuild heap cap")
})

void test("the packages lint estimates packages only and side lint keeps its whole program", async () => {
    const scopes: (string | undefined)[] = []
    const runner = hfsNodeRunner((_kind, _label, cwd, opts) => {
        assert.equal(cwd, state)
        scopes.push(opts.workloadDir)
        return Promise.reject(new Error("stop before launch"))
    })
    for (const target of ["packages", "."]) {
        await assert.rejects(runner({ kind: "eslint", label: "lint", cwd: state, args: ["eslint", "--max-warnings=0", target], maxBuffer: 1024 }), /stop before launch/)
    }
    assert.deepEqual(scopes, [join(state, "packages"), undefined])
})

void test("the app's own commands and a fixing lint are never probed; a check's lint, typecheck and unit tests may be", async () => {
    const asked: (boolean | undefined)[] = []
    const record = (_kind: HeavyKind, _label: string, _cwd: string, options: RunOptions): Promise<never> => {
        asked.push(options.restartable)
        return Promise.reject(new Error("stop before launch"))
    }
    const node = hfsNodeRunner(record)
    await assert.rejects(node({ kind: "eslint", label: "app check lint eslint be", cwd: state, args: ["eslint-list.cjs", "job.json"], maxBuffer: 1024 }), /stop before launch/)
    await assert.rejects(node({ kind: "eslint", label: "app check lint stylelint fe", cwd: state, args: ["stylelint", "--fix"], maxBuffer: 1024 }), /stop before launch/)
    const argv = process.argv
    process.argv = [...argv, "--fix"]
    try {
        await assert.rejects(node({ kind: "eslint", label: "app check lint eslint be", cwd: state, args: ["eslint-list.cjs", "job.json"], maxBuffer: 1024 }), /stop before launch/)
    } finally {
        process.argv = argv
    }
    await assert.rejects(hfsCommandRunner(record)({ kind: "test", label: "release gate test:integration", cwd: state, argv: ["npm", "run", "test:integration"], env: {} }), /stop before launch/)
    assert.deepEqual(asked, [undefined, false, false, false])
})
