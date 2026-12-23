// The two runners @starci/hfs gets of the CLI: each hands one request to the one door (shared/heavy) and reads its result back as the spawn seam's, with how the
// run ended, when it ran and what it took.
import assert from "node:assert/strict"
import { resolve } from "node:path"
import test from "node:test"
import { TIMED_OUT, type RunRequest, type RunResult } from "../../shared/heavy/index.js"
import { hfsCommandRunner, hfsNodeRunner } from "./hfs.js"

const cwd = resolve("app")
const ran: RunResult = { id: "run-1", state: "passed", exitCode: 0, stdout: "out", stderr: "err", peakMb: 321, queuedAt: "2026-01-01T00:00:00.000Z", startedAt: "2026-01-01T00:01:00.000Z", endedAt: "2026-01-01T00:02:30.000Z" }

/** A door that answers `result` and keeps what it was asked. */
const door = (result: Partial<RunResult> = {}): { readonly asked: RunRequest[]; readonly run: (request: RunRequest) => Promise<RunResult> } => {
    const asked: RunRequest[] = []
    return {
        asked,
        run: (request) => {
            asked.push(request)
            return Promise.resolve({ ...ran, ...result })
        },
    }
}

void test("a node child is one run of its kind with its own deadline and output limit, and the environment it names is the whole of it", async () => {
    const { asked, run } = door()
    const fixing = { kind: "eslint", label: "lint be", cwd, args: ["eslint", "--fix"], env: { PATH: "p" }, maxBuffer: 1024, timeoutMs: 5000, workers: 2, restartable: false } as const
    await hfsNodeRunner(run)(fixing)
    const [request] = asked
    assert.ok(request)
    assert.deepEqual([request.kind, request.label, request.cwd, request.argv], ["eslint", "lint be", cwd, [process.execPath, "eslint", "--fix"]])
    assert.deepEqual([request.maxOutputBytes, request.timeoutMs, request.workers, request.restartable], [1024, 5000, 2, false])
    assert.deepEqual([request.baseEnv, request.env], [{ PATH: "p" }, { NODE_OPTIONS: "" }], "an environment without NODE_OPTIONS gets none of this process's")
})

void test("the packages lint and a tsc of a tsconfig name the folder whose sources they judge, a side lint none", async () => {
    const { asked, run } = door()
    const runner = hfsNodeRunner(run)
    for (const target of ["packages", "."]) await runner({ kind: "eslint", label: "lint", cwd, args: ["eslint", "--max-warnings=0", target], maxBuffer: 1024 })
    await runner({ kind: "tsc", label: "types", cwd, args: ["tsc", "-p", "fe/apps/web/tsconfig.json"], maxBuffer: 1024 })
    assert.deepEqual(asked.map((request) => request.workloadDir), [resolve(cwd, "packages"), undefined, resolve(cwd, "fe/apps/web")])
})

void test("a result says how the run ended, when it ran (its admission, never its queueing) and what it took", async () => {
    const request = { kind: "test", label: "jest", cwd, args: ["jest"], maxBuffer: 1024 } as const
    const result = await hfsNodeRunner(door({ workers: 6 }).run)(request)
    assert.deepEqual(result, { status: 0, signal: null, stdout: "out", stderr: "err", state: "passed", peakMb: 321, workers: 6, startedAt: Date.parse("2026-01-01T00:01:00.000Z"), endedAt: Date.parse("2026-01-01T00:02:30.000Z") })
    const measured = await hfsNodeRunner(door({ state: "measured" }).run)(request)
    assert.equal(Reflect.get(measured, "state"), "measured", "a run that only took its figure says so, whatever it exited with")
    const unstarted = await hfsNodeRunner(door({ state: "stopped", exitCode: null, startedAt: null, peakMb: null }).run)(request)
    assert.deepEqual([Reflect.has(unstarted, "startedAt"), Reflect.has(unstarted, "peakMb")], [false, false])
})

void test("a run that did not exit by itself is an error that names why, a red exit is none", async () => {
    const request = { kind: "tsc", label: "tsc", cwd, args: ["tsc"], maxBuffer: 1024 } as const
    const codeOf = async (result: Partial<RunResult>): Promise<string | undefined> => (await hfsNodeRunner(door(result).run)(request)).error?.code
    assert.equal(await codeOf({ state: "failed", exitCode: null, reason: TIMED_OUT }), "ETIMEDOUT")
    assert.equal(await codeOf({ state: "failed", exitCode: null, reason: "child capture did not complete (overflow)" }), "CLI_TOOL_INCOMPLETE")
    assert.equal(await codeOf({ state: "failed", exitCode: 2, reason: "exit 2" }), undefined)
})

void test("a command of the app is never one a smoke may stop, its build is an app's own build, and an npm script gets the workers after --", async () => {
    const { asked, run } = door()
    const runner = hfsCommandRunner(run)
    await runner({ kind: "build", label: "build be", cwd, argv: ["npm", "run", "build:be"], env: {} })
    await runner({ kind: "test", label: "test e2e", cwd, argv: ["npm", "run", "test:e2e"], env: {} })
    assert.deepEqual(asked.map((request) => [request.kind, request.argv.join(" "), request.workerFlags, request.restartable]), [
        ["appBuild", "npm run build:be", "script", false],
        ["test", "npm run test:e2e", "script", false],
    ])
})
