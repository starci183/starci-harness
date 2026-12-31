// The jobs of CI as parts of the harness gate (command/check/job.ts, contexts/lane/cache/trust.yaml): each runs in a checkout of its own and leaves the records of what it judged; the release
// check takes the records of them all, runs nothing they prove, and still judges what no job did. Through the real plan, keys, records and gate loop, with a runner that keeps what ran.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { FORGED, gatherFiles, recordFile, writeRecords } from "../../shared/release/check-cache.js"
import { fakeRunner, fullPlan, harnessLike, scriptsIn } from "../../shared/release/check-cache-fixture.js"
import type { FakeRun, Repo } from "../../shared/release/check-cache-fixture.js"
import { openGateCache, runGateSteps, runHarnessGate } from "../../shared/release/harness-gate.js"
import type { HarnessGate } from "../../shared/release/harness-gate.js"
import { jobRecords, jobSteps } from "./job.js"
import type { CiJob } from "./job.js"

const ICONS = "packages/heroicons"
const SPECS = ["index", "names"].map((name) => `${ICONS}/src/${name}.spec.ts`)
/** The jobs a run that speaks for the whole tree has, the spec files of heroicons dealt out to two of them. */
const JOBS: readonly (CiJob & { readonly specs?: readonly string[] })[] = [
    { node: "packages/grammar", steps: ["declarations", "types"], test: "" },
    { node: "packages/gallery", steps: ["declarations", "types"], test: "npm test" },
    { node: "packages/hfs", steps: [], test: "npm test" },
    { node: ICONS, steps: ["declarations"], test: "one of them", specs: SPECS.slice(0, 1) },
    { node: ICONS, steps: [], test: "the other", specs: SPECS.slice(1) },
    { node: "cli", steps: ["types"], test: "npm test" },
]

/** One job on a machine of its own: a fresh checkout of the repository's head, and the folder its records went to. */
const jobOn = async (repo: Repo, job: (typeof JOBS)[number], records: string, options: FakeRun = {}): Promise<{ readonly gate: HarnessGate; readonly ran: readonly string[] }> => {
    const plan = await fullPlan(repo)
    const cache = await openGateCache(repo.root, plan, false, true, plan.head, scriptsIn(repo), undefined, undefined, undefined, job.specs !== undefined)
    const runner = fakeRunner(options)
    const steps = jobSteps(plan, scriptsIn(repo), job)
    const gate = await runGateSteps(repo.root, plan, steps, scriptsIn(repo), (root, step, given) => runner.run(root, step, { ...given, ...(job.specs === undefined ? {} : { specs: job.specs }) }), () => undefined, cache, () => undefined, true)
    if (gate.verdict === "green") await writeRecords(records, jobRecords(await cache.kept(), job.node))
    return { gate, ran: runner.ran }
}

/** What the release check runs over the records of `folders`, in the repository as it lies. */
const releaseOver = async (repo: Repo, files: ReadonlyMap<string, string>, options: FakeRun = {}): Promise<{ readonly ran: readonly string[]; readonly specs: readonly string[]; readonly forged: readonly string[]; readonly written: readonly string[]; readonly verdict: string }> => {
    const plan = await fullPlan(repo)
    const cache = await openGateCache(repo.root, plan, true, false, plan.head, scriptsIn(repo), () => Promise.resolve([]), undefined, { files, from: "ci run 7" })
    const runner = fakeRunner(options)
    const gate = await runHarnessGate(repo.root, plan, scriptsIn(repo), [], runner.run, () => undefined, cache)
    const { files: written } = await cache.record()
    return { ran: runner.ran, specs: runner.specs, forged: cache.forged.map((finding) => finding.code), written, verdict: gate.verdict }
}

/** Runs `work` over a repository whose head every job judged, each on its own machine, with the folder of each job's records. */
const judged = async (work: (repo: Repo, folders: readonly string[]) => Promise<void>, jobs = JOBS): Promise<void> => {
    const repo = harnessLike()
    const folders = jobs.map(() => mkdtempSync(join(tmpdir(), "starci-job-records-")))
    try {
        for (const [at, job] of jobs.entries()) {
            const { gate } = await jobOn(repo, job, folders[at] ?? "")
            assert.equal(gate.verdict, "green", JSON.stringify(gate.findings))
            for (const pkg of ["packages/grammar", "packages/gallery", ICONS, "cli"]) rmSync(join(repo.root, pkg, "dist"), { recursive: true, force: true })
        }
        await work(repo, folders)
    } finally {
        repo.done()
        for (const folder of folders) rmSync(folder, { recursive: true, force: true })
    }
}

void test("a job runs its build order, the steps it is given and its spec files, and leaves the records of its own node and of the builds it stood on", async () => {
    const repo = harnessLike()
    const records = mkdtempSync(join(tmpdir(), "starci-job-records-"))
    try {
        const { ran } = await jobOn(repo, { node: "packages/gallery", steps: ["types"], test: "npm test" }, records)
        assert.deepEqual(ran, ["install packages/grammar", "build packages/grammar", "install packages/gallery", "build packages/gallery", "typecheck packages/gallery", "test packages/gallery"])
        assert.deepEqual([...gatherFiles([records]).keys()].toSorted((left, right) => (left < right ? -1 : 1)), [recordFile("build", "packages/gallery"), recordFile("build", "packages/grammar"), recordFile("test", "packages/gallery"), recordFile("types", "packages/gallery")])
    } finally {
        repo.done()
        rmSync(records, { recursive: true, force: true })
    }
})

void test("the CLI's job builds the packages the CLI is installed on as steps of its own, so the release builds none of them again to believe the CLI's specs", async () => {
    const repo = harnessLike()
    const records = mkdtempSync(join(tmpdir(), "starci-job-records-"))
    const reads = { "test cli": ["r cli/src/main.ts", "r packages/grammar/dist/index.js"] }
    try {
        const manifest = JSON.parse(readFileSync(join(repo.root, "cli/package.json"), "utf8")) as object
        repo.commit({ "cli/package.json": JSON.stringify({ ...manifest, dependencies: { "@starci/grammar": "1.0.0" } }) })
        assert.deepEqual((await fullPlan(repo)).cliBuild, ["packages/grammar", "cli"])
        const { ran } = await jobOn(repo, { node: "cli", steps: ["types"], test: "npm test" }, records, { reads })
        assert.deepEqual(ran, ["install packages/grammar", "build packages/grammar", "install cli", "build cli", "typecheck cli", "test cli"])
        for (const dir of ["packages/grammar", "cli"]) rmSync(join(repo.root, dir, "dist"), { recursive: true, force: true })
        const plan = await fullPlan(repo)
        const cache = await openGateCache(repo.root, plan, true, false, plan.head, scriptsIn(repo), () => Promise.resolve([]), undefined, { files: gatherFiles([records]), from: "ci run 7" })
        const steps = jobSteps(plan, scriptsIn(repo), { node: "cli", steps: ["types"], test: "npm test" })
        assert.deepEqual(steps.map((step) => cache.answer(step).state), ["moved", "stands", "moved", "stands", "stands", "stands"], "all but the installs, which keep no record")
    } finally {
        repo.done()
        rmSync(records, { recursive: true, force: true })
    }
})

void test("a red job leaves no record, and a part of the spec files that runs none of them is red", async () => {
    const repo = harnessLike()
    const records = mkdtempSync(join(tmpdir(), "starci-job-records-"))
    try {
        assert.equal((await jobOn(repo, { node: "packages/gallery", steps: ["types"], test: "npm test" }, records, { red: ["test packages/gallery"] })).gate.verdict, "red")
        assert.equal((await jobOn(repo, { node: ICONS, steps: [], test: "a part", specs: SPECS }, records, { unrun: SPECS })).gate.verdict, "red")
        assert.equal(gatherFiles([records]).size, 0)
    } finally {
        repo.done()
        rmSync(records, { recursive: true, force: true })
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

void test("the release check runs nothing the jobs judged on their own machines, and commits one record for each step", async () => {
    await judged(async (repo, folders) => {
        const files = gatherFiles(folders)
        assert.equal(files.get(recordFile("test", ICONS))?.trim().split("\n").length, 2, "each part of the spec files left a line")
        const release = await releaseOver(repo, files)
        assert.deepEqual(release.ran, [])
        assert.equal(release.verdict, "green")
        assert.equal(readFileSync(join(repo.root, recordFile("test", ICONS)), "utf8").trim().split("\n").length, 1)
        repo.commit()
        assert.deepEqual((await releaseOver(repo, new Map())).ran, [], "the records it committed are warm for the run after it")
    })
})

void test("what no job judged is judged by the release check: a step without a record, and the spec files of a part that never ran", async () => {
    await judged(async (repo, folders) => {
        const { ran, specs } = await releaseOver(repo, gatherFiles(folders))
        assert.deepEqual(ran.filter((step) => !step.startsWith("install") && !step.startsWith("build")), ["typecheck packages/gallery", `test ${ICONS}`])
        assert.deepEqual(specs, SPECS.slice(1))
    }, [{ node: "packages/gallery", steps: ["declarations"], test: "npm test" }, ...JOBS.filter((job) => job.node !== "packages/gallery" && job.test !== "the other")])
})

void test("a record of another tree stands for nothing, and an edited one is a forged record of the run", async () => {
    await judged(async (repo, folders) => {
        const files = gatherFiles(folders)
        const file = recordFile("test", "packages/hfs")
        const edited = new Map([...files, [file, (files.get(file) ?? "").replace(/"own":"[0-9a-f]{8}/u, '"own":"00000000')]])
        const forged = await releaseOver(repo, edited)
        assert.deepEqual(forged.forged, [FORGED])
        assert.ok(forged.ran.includes("test packages/hfs"), "its step runs")
        for (const node of [ICONS, "packages/hfs"]) rmSync(join(repo.root, recordFile("test", node)))
        repo.commit({ [`${ICONS}/src/index.ts`]: "export const icon = 2\n" })
        const stale = await releaseOver(repo, files)
        assert.deepEqual(stale.specs, SPECS.slice(0, 1), "the spec file that read what moved")
        assert.deepEqual(stale.forged, [])
    })
})

void test("a step the run left unproven that is red here turns the release red", async () => {
    await judged(async (repo, folders) => {
        const files = gatherFiles(folders)
        const release = await releaseOver(repo, new Map([...files].filter(([file]) => file !== recordFile("build", ICONS))), { red: [`build ${ICONS}`] })
        assert.equal(release.verdict, "red")
    })
})

void test("the committed records of a file are not touched by a run that says the same", async () => {
    await judged(async (repo, folders) => {
        const files = gatherFiles(folders)
        await releaseOver(repo, files)
        repo.commit()
        assert.deepEqual((await releaseOver(repo, files)).written, [])
        writeFileSync(join(repo.root, recordFile("test", "packages/hfs")), "")
        assert.deepEqual((await releaseOver(repo, files)).written, [recordFile("test", "packages/hfs")])
    })
})
