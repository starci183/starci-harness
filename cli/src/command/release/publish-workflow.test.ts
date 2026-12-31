// The guard of CONTRIBUTING.md: nothing publishes unless the whole ci run of the commit is green, including the Sonar quality gate
// (2026-11-17: a red Sonar let three packages out). publish.yml starts only on a successful ci run, and publish-gate.mts holds every
// package and the CLI when any job of the run it reads is not green.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { cliSpecsAtOnce } from "../../shared/release/check-steps.js"

const repo = fileURLToPath(new URL("../../../../", import.meta.url))

void test("publish.yml starts only when the ci run succeeded, never on a failed one", () => {
    const workflow = readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8")
    assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/u)
    assert.doesNotMatch(workflow, /workflow_run\.conclusion == 'failure'/u, "a failed ci run must never start a publication")
})

void test("the CLI moved onto the pins runs its whole suite before it is published, as many spec files at once as the harness job of ci", () => {
    const { jobs } = parse(readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8")) as { jobs: { publish: { steps: { name?: string; run?: string }[] } } }
    const steps = jobs.publish.steps
    const at = (name: string): number => steps.findIndex((step) => step.name === name)
    assert.ok(at("Move the CLI onto the pins npm serves") < at("Publish the CLI"))
    const suite = `--test --test-concurrency=${String(cliSpecsAtOnce({ CI: "true" }))} "dist/**/*.test.js"`
    assert.ok(steps[at("Move the CLI onto the pins npm serves")]?.run?.includes(suite), suite)
    assert.equal(cliSpecsAtOnce({}), 2, "a computer of ours is shared")
})

interface Tested {
    readonly affected: readonly string[]
    readonly parts: { readonly include: readonly { readonly package: string; readonly part: string }[] }
    readonly reused: { readonly packages: readonly string[]; readonly harness: boolean }
    readonly harness: boolean
}
const TESTED: Tested = { affected: ["packages/seed"], parts: { include: [] }, reused: { packages: [], harness: false }, harness: true }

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
    { name: "gate (harness) catalog", conclusion: "success" },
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

/** The step `id` of publish.yml played over a plan and the jobs of two runs: main's own (1) and the one of dev that judged the tree (7). */
const testedRun = (plan: object): { readonly output: string; readonly jobs: readonly { readonly name: string; readonly conclusion: string | null }[] } => {
    const workflow = parse(readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8")) as { jobs: { publish: { steps: { id?: string; run?: string }[] } } }
    const dir = mkdtempSync(join(tmpdir(), "publish-tested-"))
    try {
        mkdirSync(join(dir, "ci-plan"))
        writeFileSync(join(dir, "ci-plan", "ci-plan.json"), JSON.stringify(plan))
        writeFileSync(join(dir, "jobs.json"), ["plan", "sonar"].map((name) => JSON.stringify({ name, conclusion: "success" })).join("\n"))
        writeFileSync(join(dir, "judged.json"), JSON.stringify({ jobs: [{ name: "package (@starci/seed)", conclusion: null }, { name: "sonar", conclusion: "skipped" }] }))
        writeFileSync(join(dir, "out"), "")
        // gh answers with the jobs of run 7 through the --jq it is given, as the real one does.
        const script = `gh() { case "$*" in *runs/7/jobs*) jq -c "\${@: -1}" "$RUNNER_TEMP/judged.json" ;; *) return 1 ;; esac; }\n${workflow.jobs.publish.steps.find((step) => step.id === "tested")?.run ?? "exit 9"}`
        const run = spawnSync("bash", ["-c", script], { cwd: dir, encoding: "utf8", env: { ...process.env, RUNNER_TEMP: ".", CI_RUN_ID: "1", GITHUB_REPOSITORY: "demo/repo", GITHUB_OUTPUT: "out" } })
        assert.equal(run.status, 0, run.stderr)
        return { output: readFileSync(join(dir, "out"), "utf8").trim(), jobs: readFileSync(join(dir, "jobs.json"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { name: string; conclusion: string | null }) }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

void test("publish.yml goes by the jobs of the run that judged the tree with main's own Sonar beside them, and by its own run's when none did", () => {
    const judged = testedRun({ judged: { run: 7, sha: "dev" } })
    assert.equal(judged.output, "run=7")
    assert.deepEqual(judged.jobs, [{ name: "package (@starci/seed)", conclusion: null }, { name: "sonar", conclusion: "success" }], "a job started again since has no end, and the gate holds everything for it")
    const own = testedRun({})
    assert.equal(own.output, "run=1")
    assert.deepEqual(own.jobs.map((job) => job.name), ["plan", "sonar"])
    assert.match(readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8"), /pattern: tarball-\*[\s\S]*?run-id: \$\{\{ steps\.tested\.outputs\.run \}\}/u, "its tarballs too")
})

void test("a job of several gates runs every one, and one red gate or an empty list makes it red", () => {
    const { jobs } = parse(readFileSync(join(repo, ".github", "workflows", "ci.yml"), "utf8")) as { jobs: { gates: { steps: { env?: { GATES?: string }; run?: string }[] } } }
    const script = jobs.gates.steps.find((step) => step.env?.GATES !== undefined)?.run
    assert.ok(script)
    // `node` stands for the CLI: it keeps what it was asked and is red for the gate named `red`.
    const judge = (gates: string): { readonly status: number | null; readonly asked: readonly string[] } => {
        const run = spawnSync("bash", ["-e", "-c", `node() { echo "asked \${*:2}"; [ "$3" != red ]; }\n${script}`], { encoding: "utf8", env: { ...process.env, GATES: gates } })
        return { status: run.status, asked: run.stdout.split("\n").filter((line) => line.startsWith("asked ")).map((line) => line.slice("asked ".length)) }
    }
    assert.deepEqual(judge("check red\ncheck secrets --all\n"), { status: 1, asked: ["check red", "check secrets --all"] })
    assert.deepEqual(judge("check shape\ncheck red\n"), { status: 1, asked: ["check shape", "check red"] })
    assert.deepEqual(judge("check shape\ncontexts anchor\n"), { status: 0, asked: ["check shape", "contexts anchor"] })
    assert.equal(judge("").status, 1)
})

void test("the plan of ci.yml hands publish.yml what it reads, a judged tree runs no job again, and only the run that speaks for the whole tree hands on records", () => {
    const ci = readFileSync(join(repo, ".github", "workflows", "ci.yml"), "utf8")
    const { jobs } = parse(ci) as { jobs: Record<string, { name?: string; if?: string; needs?: string | readonly string[]; steps: { if?: string; run?: string; uses?: string; with?: Record<string, unknown> }[] }> }
    assert.equal(jobs.gates?.if, "needs.plan.outputs.judged == ''")
    assert.equal(jobs["esm-dist"]?.if, "needs.plan.outputs.every == 'true'")
    assert.equal(jobs.sonar?.if, "(github.base_ref || github.ref_name) == 'main'")
    assert.deepEqual([jobs.package?.name, jobs.part?.name], ["package (${{ matrix.name }})", "package (${{ matrix.name }}, ${{ matrix.part }})"], "the names the plan lists")
    assert.deepEqual(jobs.ci?.needs, Object.keys(jobs).filter((name) => name !== "ci"), "the verdict waits for every job")
    for (const name of ["package", "part", "harness", "esm-dist"]) {
        const steps = jobs[name]?.steps ?? []
        assert.ok(steps.some((step) => step.run?.startsWith("node cli/dist/main.js check job ")), name)
        const hands = steps.find((step) => String(step.with?.name).startsWith("check-records-"))
        assert.equal(hands?.if, "needs.plan.outputs.every == 'true'", name)
        assert.equal(hands.with?.["include-hidden-files"], true, "the records lie in a hidden folder")
    }
    assert.equal(ci.match(/from-plan: "true"/gu)?.length, 5)
    assert.match(ci, /path: ~\/\.sonar\/cache/u)
    assert.match(ci, /sonar\.qualitygate\.wait=true/u)
    for (const key of ["affected:", "matrix:", "parts", "reused", "harness:"]) assert.ok(/const plan = \{.*\}/u.exec(ci)?.[0].includes(key), key)
    assert.match(readFileSync(join(repo, ".github", "workflows", "publish.yml"), "utf8"), /jq -c '\{affected, matrix, parts, reused, harness\}'/u)
})
