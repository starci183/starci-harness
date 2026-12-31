// The jobs of CI as parts of the harness gate (command/check/job.ts, contexts/work/lane.md): each takes its build order and what it was given. Through the real
// plan and gate loop, with a runner that keeps what ran; the last case through the real step, where a test script whose pattern names no file is red.
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { runStep } from "../../shared/release/check-steps.js"
import { runGateSteps } from "../../shared/release/harness-gate.js"
import { fakeRunner, fullPlan, harnessLike, scriptsIn } from "../../shared/release/harness-fixture.js"
import { jobSteps } from "./job.js"

const ICONS = "packages/heroicons"

void test("a job runs its build order, the steps it is given and its spec files, and nothing of another node", async () => {
    const repo = harnessLike()
    try {
        const plan = await fullPlan(repo)
        const runner = fakeRunner()
        const gate = await runGateSteps(repo.root, plan, jobSteps(plan, scriptsIn(repo), { node: "packages/gallery", steps: ["types"], test: "npm test" }), scriptsIn(repo), runner.run)
        assert.equal(gate.verdict, "green")
        assert.deepEqual(runner.ran, ["install packages/grammar", "build packages/grammar", "install packages/gallery", "build packages/gallery", "typecheck packages/gallery", "test packages/gallery"])
    } finally {
        repo.done()
    }
})

void test("a node or a step the gate does not have is refused, never passed over", async () => {
    const repo = harnessLike()
    try {
        const plan = await fullPlan(repo)
        for (const job of [{ node: "packages/none", steps: [], test: "" }, { node: ICONS, steps: ["lint"], test: "" }, { node: "packages/grammar", steps: [], test: "npm test" }, { node: ICONS, steps: ["esm-dist"], test: "" }]) {
            assert.throws(() => jobSteps(plan, scriptsIn(repo), job), { code: "CHECK_JOB_UNKNOWN" }, JSON.stringify(job))
        }
        assert.deepEqual(jobSteps(plan, scriptsIn(repo), { node: "packages", steps: ["esm-dist"], test: "" }).filter((step) => step.kind !== "install" && step.kind !== "build"), [{ dir: ".", kind: "check", args: ["check", "esm-dist"] }])
    } finally {
        repo.done()
    }
})

void test("a test script whose pattern names no spec file is red: node itself would end green", async () => {
    const repo = harnessLike()
    try {
        rmSync(join(repo.root, ICONS, "src", "index.spec.ts"))
        const answer = await runStep(repo.root, { dir: ICONS, kind: "test" }, { scripts: scriptsIn(repo)(ICONS) })
        assert.deepEqual(answer, { ok: false, output: "not judged: no spec file matches the pattern of its test script" })
    } finally {
        repo.done()
    }
})
