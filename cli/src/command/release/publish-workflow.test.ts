// The guard of contexts/harness/publish/order.yaml: nothing publishes unless the whole ci run of the commit is green, including the Sonar quality gate
// (2026-11-17: a red Sonar let three packages out). publish.yml starts only on a successful ci run, and publish-gate.mts holds every
// package and the CLI when any job of the run it reads is not green.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const repo = fileURLToPath(new URL("../../../../", import.meta.url))

void test("publish.yml starts only when the ci run succeeded, never on a failed one", () => {
    const workflow = readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8")
    assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/u)
    assert.doesNotMatch(workflow, /workflow_run\.conclusion == 'failure'/u, "a failed ci run must never start a publication")
})

interface Tested {
    readonly affected: readonly string[]
    readonly heavy: { readonly include: readonly { readonly package: string; readonly shard: string }[] }
    readonly reused: { readonly packages: readonly string[]; readonly harness: boolean }
    readonly harness: boolean
}
const TESTED: Tested = { affected: ["packages/seed"], heavy: { include: [] }, reused: { packages: [], harness: false }, harness: true }

const gate = (jobs: readonly { readonly name: string; readonly conclusion: string }[], tested: Tested = TESTED): Record<string, string> => {
    const dir = mkdtempSync(join(tmpdir(), "publish-gate-"))
    try {
        const plan = { data: { rows: [{ action: "publish", dir: "packages/seed", package: "@starci/seed", version: "9.9.9" }] } }
        const every = { data: { packages: [{ dir: "packages/seed", name: "@starci/seed", build: ["packages/seed"] }] } }
        writeFileSync(join(dir, "plan.json"), JSON.stringify(plan))
        writeFileSync(join(dir, "every.json"), JSON.stringify(every))
        writeFileSync(join(dir, "jobs.jsonl"), jobs.map((job) => JSON.stringify(job)).join("\n"))
        writeFileSync(join(dir, "out"), "")
        const run = spawnSync(process.execPath, [join(repo, ".github", "scripts", "publish-gate.mts")], {
            env: { ...process.env, PLAN: join(dir, "plan.json"), EVERY: join(dir, "every.json"), JOBS: join(dir, "jobs.jsonl"), TESTED: JSON.stringify(tested), GITHUB_OUTPUT: join(dir, "out") },
            encoding: "utf8",
        })
        assert.equal(run.status, 0, run.stderr)
        return Object.fromEntries(readFileSync(join(dir, "out"), "utf8").split("\n").filter((line) => line.includes("=")).map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]))
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const GREEN = [
    { name: "plan", conclusion: "success" },
    { name: "gate (repo) secret scan", conclusion: "success" },
    { name: "gate (harness) anatomy", conclusion: "success" },
    { name: "package (@starci/seed)", conclusion: "success" },
    { name: "harness", conclusion: "success" },
    { name: "sonar", conclusion: "success" },
]

void test("publish-gate publishes a green run, and a red Sonar or harness job holds every package and the CLI", () => {
    const green = gate(GREEN)
    assert.equal(green.publish, "packages/seed")
    assert.equal(green.cli, "true")
    for (const red of ["sonar", "harness"]) {
        const out = gate(GREEN.map((job) => (job.name === red ? { ...job, conclusion: "failure" } : job)))
        assert.equal(out.publish, "", `${red} red: nothing publishes`)
        assert.equal(out.held, "packages/seed")
        assert.equal(out.cli, "false")
    }
})

void test("a package without a job publishes only when the plan names it as proven; one that has neither holds the release, and so does a harness job that was wanted and did not run", () => {
    const without = GREEN.filter((job) => !job.name.startsWith("package ("))
    assert.equal(gate(without, { ...TESTED, reused: { packages: ["packages/seed"], harness: false } }).publish, "packages/seed", "proven by a record")
    const neither = gate(without)
    assert.equal(neither.publish, "", "affected, with no job and no record")
    assert.equal(neither.held, "packages/seed")
    assert.equal(gate(without, { ...TESTED, affected: [] }).publish, "packages/seed", "not affected: as it was at a green base")
    const skipped = GREEN.map((job) => (job.name === "harness" ? { ...job, conclusion: "skipped" } : job))
    assert.equal(gate(skipped).cli, "false", "wanted and skipped")
    assert.equal(gate(skipped, { ...TESTED, harness: false }).cli, "true", "not wanted")
})

void test("the plan of ci.yml hands publish.yml what it reads, and a reused package takes no runner", () => {
    const ci = readFileSync(join(repo, ".github", "workflows", "ci.yml"), "utf8")
    assert.match(ci, /if: matrix\.test != ''/u)
    assert.match(ci, /if: matrix\.skipLint != true/u)
    assert.equal(ci.match(/from-plan: "true"/gu)?.length, 2)
    assert.match(ci, /path: ~\/\.sonar\/cache/u)
    assert.match(ci, /sonar\.qualitygate\.wait=true/u)
    for (const key of ["affected:", "matrix:", "heavy", "reused", "harness:"]) assert.ok(/const plan = \{.*\}/u.exec(ci)?.[0].includes(key), key)
    assert.match(readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8"), /jq -c '\{affected, matrix, heavy, reused, harness\}'/u)
})
