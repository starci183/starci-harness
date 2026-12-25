// A merge git stops on uncommitted files is a dirty-tree refusal with the files, not a generic merge abort; a real conflict still names its files.
import assert from "node:assert/strict"
import test from "node:test"
import { gateLines, LANE_CHECK_ARGS, mergeFailure, pushAnswer, redStep } from "./gate.js"
import type { LaneGate } from "./gate.js"

const OVERWRITE = "error: Your local changes to the following files would be overwritten by merge:\n\t.cache/check/test/packages-a.jsonl\n\t.cache/check/types/packages-a.jsonl\nPlease commit your changes or stash them before you merge.\nAborting"

void test("a gate without --push checks the lane at the fast level", () => {
    assert.deepEqual(LANE_CHECK_ARGS, ["app", "check", "--env", "prod", "--level", "dev", "--json"])
})

void test("local changes the merge would overwrite are LANE_GATE_DIRTY and name the files", () => {
    const refusal = mergeFailure("origin/dev", [], OVERWRITE)
    assert.equal(refusal.code, "LANE_GATE_DIRTY")
    assert.match(refusal.message, /\.cache\/check\/test\/packages-a\.jsonl, \.cache\/check\/types\/packages-a\.jsonl/u)
})

void test("untracked files in the way are LANE_GATE_DIRTY too", () => {
    assert.equal(mergeFailure("origin/dev", [], "error: The following untracked working tree files would be overwritten by merge:\n\tx.txt\nAborting").code, "LANE_GATE_DIRTY")
})

void test("a conflict names its files, and any other failure keeps git's message", () => {
    const conflict = mergeFailure("origin/dev", ["a.ts"], "CONFLICT")
    assert.equal(conflict.code, "LANE_GATE_CONFLICT")
    assert.match(conflict.message, /conflicts in a\.ts/u)
    const other = mergeFailure("origin/dev", [], "fatal: refusing to merge unrelated histories")
    assert.equal(other.code, "LANE_GATE_CONFLICT")
    assert.match(other.message, /unrelated histories/u)
})

void test("a red step names itself, its findings and the log of its whole output, also when it printed nothing", () => {
    const log = "D:/lane/.git/starci-lane-gate.log"
    const hook = "HFS_BYPASS_MARKER be/src/a.ts: an inline disable\nmany\nmore\nlines\nof the hook\nerror: failed to push some refs"
    const [push, ...none] = redStep("app push origin HEAD:lane/x", "LANE_GATE_PUSH", { exitCode: 1, stdout: "", stderr: hook }, log)
    assert.deepEqual(none, [])
    assert.equal(push?.message, `app push origin HEAD:lane/x exited 1: HFS_BYPASS_MARKER be/src/a.ts: an inline disable. Its whole output: ${log}`, "the line that says why, however far from the end")
    const report = JSON.stringify({ ok: false, data: { findings: [{ level: "error", code: "LINT", path: "a.ts", message: "no" }] } })
    assert.deepEqual(redStep("app check", "LANE_GATE_UNREAD", { exitCode: 1, stdout: report, stderr: "" }, log).map((finding) => finding.code), ["LINT", "LANE_GATE_UNREAD"])
    assert.equal(redStep("app push", "LANE_GATE_PUSH", { exitCode: 3, stdout: "", stderr: "" }, log)[0]?.message, `app push exited 3: it printed nothing. Its whole output: ${log}`)
})

void test("a red push says what the hook of the push said, which its envelope carries", () => {
    const hook = "app check: red\n[ERROR] HFS_DOCKER_ENTRY fe/apps/web/Dockerfile runtime stage does not start its entry\nhusky - pre-push script failed (code 1)"
    const run = { exitCode: 1, stdout: JSON.stringify({ ok: false, data: { pushed: false, exitCode: 1, commits: [], runs: 0, output: hook } }), stderr: "" }
    assert.match(redStep("app push", "LANE_GATE_PUSH", pushAnswer(run), "log")[0]?.message ?? "", /^app push exited 1: \[ERROR\] HFS_DOCKER_ENTRY fe\/apps\/web\/Dockerfile runtime stage does not start its entry\. Its whole output: log$/u)
    assert.deepEqual(pushAnswer({ exitCode: 1, stdout: "no envelope", stderr: "e" }), { exitCode: 1, stdout: "no envelope", stderr: "e" })
})

void test("a gate says what its lane changes, green or red, and says so when that could not be told", () => {
    const changes = { files: [{ file: "fe/a.tsx", flows: ["fe-ui"] }], news: [{ kind: "text", what: "role: Staff", file: "fe/vi.json" }] } as const
    const gate: LaneGate = { lane: "x", branch: "lane/x", merged: null, installed: false, installSource: "none", timings: [], prepared: [], mode: "check", profile: "app", exitCode: 1, verdict: "red", findings: [], pushed: false, landed: null, cleanup: null, changes, changesAt: "x.json" }
    assert.deepEqual(gateLines(gate).slice(1), ["fe-ui: fe/a.tsx", "new text: role: Staff (fe/vi.json)"])
    assert.deepEqual(gateLines({ ...gate, changes: null }).slice(1), ["what this lane changes could not be listed"])
})
