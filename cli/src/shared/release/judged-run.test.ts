// What a ci run must be to prove a commit of the harness (judged-run.ts, contexts/lane/cache/trust.yaml): the finished, green, whole, dispatched run of this repository's own dev, of exactly
// that commit. Each case gives a run that lacks one of these, and it proves nothing. Then what main's own run takes over: the run that judged its tree, when records alone lie between.
import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { harnessLike } from "./check-cache-fixture.js"
import { isRecordsAlone, judgedRecords, judgedReleaseOf } from "./judged-run.js"
import type { RunSource } from "./judged-run.js"

const SHA = "a".repeat(40)
const HERE = "starci183/starci-harness"
const WORKFLOW = "jobs:\n  gates:\n    strategy:\n      matrix:\n        include:\n          - { gate: shape, scope: repo, run: check shape }\n"
const RUN = { id: 7, path: ".github/workflows/ci.yml", event: "workflow_dispatch", head_branch: "dev", head_sha: SHA, status: "completed", conclusion: "success", repository: { full_name: HERE }, head_repository: { full_name: HERE } }
const PLAN = { sha: SHA, every: true, jobs: ["plan", "package (@starci/bus)", "package (@starci/bus, light 2/2)", "package (@starci/bus, heavy 1/1)", "ci"], affected: ["packages/bus"] }
const GREEN = ["plan", "gate (repo) shape", "package (@starci/bus)", "package (@starci/bus, light 2/2)", "package (@starci/bus, heavy 1/1)", "ci"].map((name) => ({ name, status: "completed", conclusion: "success" }))
const RECORD = ".cache/check/test/packages-bus.jsonl"

interface Shape {
    readonly run?: Readonly<Record<string, unknown>>
    readonly plan?: unknown
    readonly jobs?: readonly Readonly<Record<string, string>>[]
    /** The runs GitHub lists for a commit. */
    readonly listed?: (sha: string) => readonly unknown[]
}

/** GitHub as `shape` has it, and the artifacts fetched from it. */
const github = (shape: Shape): { readonly source: RunSource; readonly fetched: string[] } => {
    const fetched: string[] = []
    const put = (folder: string, file: string, text: string): void => {
        mkdirSync(join(folder, file, ".."), { recursive: true })
        writeFileSync(join(folder, file), text)
    }
    return {
        fetched,
        source: {
            read: (path) => {
                if (path.includes("/jobs?")) return Promise.resolve({ jobs: shape.jobs ?? GREEN })
                const asked = /head_sha=(\w+)/u.exec(path)?.[1]
                return Promise.resolve(asked === undefined ? { ...RUN, ...shape.run } : { workflow_runs: shape.listed?.(asked) ?? [] })
            },
            download: (_run, pattern, folder) => {
                fetched.push(pattern)
                if (pattern === "ci-plan") put(folder, "ci-plan/ci-plan.json", typeof shape.plan === "string" ? shape.plan : JSON.stringify(shape.plan ?? PLAN))
                else {
                    put(folder, `check-records-package-0/${RECORD}`, "one\n")
                    put(folder, `check-records-part-0/${RECORD}`, "two\none\n")
                }
                return Promise.resolve()
            },
            workflowAt: () => Promise.resolve(WORKFLOW),
        },
    }
}

void test("the green dispatched run of dev at the commit hands on the records of all its jobs, those of one step in one file", async () => {
    const { source, fetched } = github({})
    assert.deepEqual([...(await judgedRecords(source, SHA, "7"))], [[RECORD, "one\ntwo\n"]], "a line two jobs wrote stands once")
    assert.deepEqual(fetched, ["ci-plan", "check-records-*"])
})

/** Each run that proves nothing: what it is, and the refusal. */
const REFUSED: readonly (readonly [string, string, Shape])[] = [
    ["red", "CI_NOT_GREEN", { run: { conclusion: "failure" } }],
    ["cancelled", "CI_NOT_GREEN", { run: { conclusion: "cancelled" } }],
    ["still running", "CI_NOT_GREEN", { run: { status: "in_progress", conclusion: null } }],
    ["of another commit", "CI_RUN_SHA_MISMATCH", { run: { head_sha: "b".repeat(40) } }],
    ["of a pull request", "CI_RUN_WORKFLOW", { run: { event: "pull_request" } }],
    ["of a push", "CI_RUN_WORKFLOW", { run: { event: "push" } }],
    ["of another branch", "CI_RUN_WORKFLOW", { run: { head_branch: "lane/x" } }],
    ["of a fork whose branch is called dev", "CI_RUN_WORKFLOW", { run: { head_repository: { full_name: "someone/starci-harness" } } }],
    ["of a fork that is gone", "CI_RUN_WORKFLOW", { run: { head_repository: null } }],
    ["of another workflow", "CI_RUN_WORKFLOW", { run: { path: ".github/workflows/cache-verify.yml" } }],
    ["that is another one than the one asked for", "CI_RUN_UNREADABLE", { run: { id: 8 } }],
    ["GitHub does not describe", "CI_RUN_UNREADABLE", { run: { id: "7" } }],
    ["with a plan of another commit", "CI_RUN_SHA_MISMATCH", { plan: { ...PLAN, sha: "b".repeat(40) } }],
    ["of what one change touches, not the whole tree", "CI_NOT_GREEN", { plan: { ...PLAN, every: false } }],
    ["without the list of its jobs", "CI_RUN_UNREADABLE", { plan: { sha: SHA, every: true } }],
    ["with a plan nobody can read", "CI_RUN_UNREADABLE", { plan: "{" }],
    ["partial: a package job its plan wanted is missing", "CI_NOT_GREEN", { jobs: GREEN.filter((job) => !job.name.startsWith("package")) }],
    ["partial: a light part of a package's spec files is missing", "CI_NOT_GREEN", { jobs: GREEN.filter((job) => !job.name.includes("light 2/2")) }],
    ["partial: a heavy part of a package's spec files ran out of its time", "CI_NOT_GREEN", { jobs: GREEN.map((job) => (job.name.includes("heavy 1/1") ? { ...job, conclusion: "timed_out" } : job)) }],
    ["partial: a package job was skipped", "CI_NOT_GREEN", { jobs: GREEN.map((job) => (job.name.startsWith("package") ? { ...job, conclusion: "skipped" } : job)) }],
    ["partial: a light gate of the workflow is missing", "CI_NOT_GREEN", { jobs: GREEN.filter((job) => !job.name.startsWith("gate")) }],
    ["with one of two jobs of a name red", "CI_NOT_GREEN", { jobs: [...GREEN, { name: "gate (repo) shape", status: "completed", conclusion: "failure" }] }],
]

for (const [what, code, shape] of REFUSED) {
    void test(`a run ${what} proves nothing, and none of its records is fetched`, async () => {
        const { source, fetched } = github(shape)
        await assert.rejects(judgedRecords(source, SHA, "7"), { code })
        assert.ok(!fetched.includes("check-records-*"))
    })
}

void test("a run is named by its number alone", async () => {
    for (const id of ["", "0", "7/jobs", "7?x=1", "latest"]) await assert.rejects(judgedRecords(github({}).source, SHA, id), { code: "CI_RUN_USAGE" })
})

void test("nothing but the record files the gate writes counts as records", () => {
    assert.ok(isRecordsAlone([RECORD, ".cache/check/esm-dist/packages.jsonl", ".cache/check/build/cli.jsonl"]))
    for (const other of ["cli/src/main.ts", ".cache/other.json", ".cache/check/other/cli.jsonl", ".cache/check/test/cli.js", ".cache/check/test/../../x.jsonl", ".cache/check/test/cli.jsonl.ts", "x/.cache/check/test/cli.jsonl"]) assert.ok(!isRecordsAlone([RECORD, other]), other)
})

void test("main's run takes over the run of dev that judged its tree: of its own commit, or of the one below the release record; anything else between them has every job run", async () => {
    const repo = harnessLike()
    try {
        const dev = repo.commit({ "cli/src/main.ts": "export const one = 1\n" })
        const runsOf = (sha: string): RunSource => github({ plan: { ...PLAN, sha }, listed: (asked) => (asked === sha ? [{ ...RUN, head_sha: sha }] : []) }).source
        const same = await judgedReleaseOf(repo.root, dev, runsOf(dev))
        assert.ok("run" in same && same.run === 7 && same.sha === dev)
        assert.deepEqual(same.plan.affected, ["packages/bus"], "its plan comes with it whole")
        const settled = repo.commit()
        assert.ok("run" in (await judgedReleaseOf(repo.root, settled, runsOf(dev))), "a commit that says the check is done and changes nothing")
        const record = repo.commit({ [RECORD]: "{}\n" })
        const taken = await judgedReleaseOf(repo.root, record, runsOf(settled))
        assert.ok("run" in taken && taken.sha === settled)
        assert.ok("why" in (await judgedReleaseOf(repo.root, record, runsOf(dev))), "two commits above it")
        const more = repo.commit({ [RECORD]: "{ }\n", "packages/heroicons/src/index.ts": "export const icon = 2\n" })
        assert.ok("why" in (await judgedReleaseOf(repo.root, more, runsOf(record))), "a source beside the record")
    } finally {
        repo.done()
    }
})

void test("a run that proves nothing, and a GitHub that does not answer, leave main's run its own jobs and say why", async () => {
    const repo = harnessLike()
    try {
        const head = repo.commit()
        const red = await judgedReleaseOf(repo.root, head, github({ plan: { ...PLAN, sha: head, every: false }, listed: () => [{ ...RUN, head_sha: head }] }).source)
        assert.ok("why" in red && red.why.includes("not the whole tree"))
        const silent = await judgedReleaseOf(repo.root, head, { ...github({}).source, read: () => Promise.reject(new Error("no answer")) })
        assert.deepEqual(silent, { why: "no answer" })
        assert.deepEqual(await judgedReleaseOf(repo.root, head, github({}).source), { why: "no green dispatched ci run of dev is of this tree" })
    } finally {
        repo.done()
    }
})
