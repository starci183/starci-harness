// The runner @starci/hfs gets for the commands of its dev verbs: it hands one request to the one door (shared/heavy) and reads its result back as the spawn seam's, with how the
// run ended, when it ran and what it took.
import assert from "node:assert/strict"
import { resolve } from "node:path"
import test from "node:test"
import { TIMED_OUT, type RunRequest, type RunResult } from "../heavy/index.js"
import { fileEngine as pick, hfsCommandRunner, usesResidentCheck } from "./hfs.js"

void test("both spellings of --files use resident checks before the operand separator", () => {
    const supports = usesResidentCheck
    assert.equal(supports(["--files=a.ts"]), true)
    assert.equal(supports(["--files", "a.ts"]), true)
    assert.equal(supports(["--", "--files=a.ts"]), false)
    assert.equal(supports(["--fresh"]), false)
})

void test("only an explicit single worker diagnostic can size its caller independently of the checkout", () => {
    assert.equal(pick(["--gate=hfs", "--files", "be/a.ts,be/b.ts"]), "hfs")
    assert.equal(pick(["--files=fe/[id].tsx", "--gate", "lint", "--files=x.mts"]), "lint")
    for (const args of [
        ["--gate", "hfs"], ["--files=a.ts"], ["--gate=hfs", "--", "--files=a.ts"],
        ["--gate=hfs,lint", "--files=a.ts"], ["--gate=hfs", "--files=a.ts", "--gate=lint"],
        ["--gate=lint", "--files=a.css"], ["--gate=hfs", "--files="], ["--gate=hfs", "--files=a.ts,"],
        ["--compute-diff"], ["--gate=lint", "--files=a.ts", "--env=prod"], ["--files=a.ts", "--gate=test"],
        ["--gate=hfs", "--files=a.ts", "--release"], ["--files=a.ts", "--gate=hfs", "--fresh"],
    ]) assert.equal(pick(args), undefined, args.join(" "))
})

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

void test("a result says how the run ended, when it ran (its admission, never its queueing) and what it took", async () => {
    const request = { kind: "test", label: "jest", cwd, argv: ["jest"], env: {} } as const
    const result = await hfsCommandRunner(door({ workers: 6 }).run)(request)
    assert.deepEqual(result, { status: 0, signal: null, stdout: "out", stderr: "err", state: "passed", peakMb: 321, workers: 6, startedAt: Date.parse("2026-01-01T00:01:00.000Z"), endedAt: Date.parse("2026-01-01T00:02:30.000Z") })
    const measured = await hfsCommandRunner(door({ state: "measured" }).run)(request)
    assert.equal(Reflect.get(measured, "state"), "measured", "a run that only took its figure says so, whatever it exited with")
    const unstarted = await hfsCommandRunner(door({ state: "stopped", exitCode: null, startedAt: null, peakMb: null }).run)(request)
    assert.deepEqual([Reflect.has(unstarted, "startedAt"), Reflect.has(unstarted, "peakMb")], [false, false])
})

void test("a run that did not exit by itself is an error that names why, a red exit is none", async () => {
    const request = { kind: "build", label: "build", cwd, argv: ["tsc"], env: {} } as const
    const codeOf = async (result: Partial<RunResult>): Promise<unknown> => {
        const { error } = await hfsCommandRunner(door(result).run)(request)
        return error === undefined ? undefined : Reflect.get(error, "code")
    }
    assert.equal(await codeOf({ state: "stopped", exitCode: null, reason: TIMED_OUT }), "ETIMEDOUT")
    assert.equal(Reflect.get(await hfsCommandRunner(door({ state: "stopped", exitCode: null, reason: TIMED_OUT }).run)(request), "state"), "failed", "a deadline is the verdict of whoever set it, not an interruption")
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
