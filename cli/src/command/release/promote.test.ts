// The harness release train with no human step (command/release/promote.ts, .github/workflows/promote.yml): dev's green tip gets the release check, its
// records as the release record and the push gate's judgements before main is pushed; a red check pushes nothing; a dev that moved waits for its newer run;
// a main dev lacks is brought back first; a dev holding only check records releases nothing. Dry until --execute.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { captureGitSync, gitOutcome } from "../../shared/git.js"
import { assertNothingOwed, owedAt } from "../../shared/lane/owed-check.js"
import { PREPARE_MAIN, promote, realPromoteDeps, releaseRecordMessage } from "./promote.js"
import type { PromoteDeps } from "./promote.js"
import type { Called, CommandStep } from "../../shared/orchestrate/index.js"
import type { VerbContext } from "../../shared/verb.js"

const MAIN = "a".repeat(40)
const DEV = "b".repeat(40)
const RECORD = "c".repeat(40)

interface Shape {
    readonly head?: string
    readonly mainOnDev?: boolean
    readonly even?: boolean
    readonly records?: boolean
    readonly green?: boolean
}

/** Fake seams over one shape of origin: what each git call answers, and a log of the steps taken. */
const fakeDeps = (shape: Shape): { readonly deps: PromoteDeps; readonly log: string[] } => {
    const log: string[] = []
    let committed = false
    const ok = { ok: true, out: "", err: "" }
    const deps: PromoteDeps = {
        git: (_cwd, args) => {
            const [verb] = args
            if (verb === "rev-parse") {
                if (args[1] === "origin/dev") return Promise.resolve({ ...ok, out: DEV })
                if (args[1] === "origin/main") return Promise.resolve({ ...ok, out: MAIN })
                return Promise.resolve({ ...ok, out: committed ? RECORD : (shape.head ?? DEV) })
            }
            if (verb === "merge-base") return Promise.resolve({ ...ok, ok: shape.mainOnDev ?? true })
            if (verb === "diff" && args.includes("--cached")) return Promise.resolve({ ...ok, ok: !(shape.records ?? true) })
            if (verb === "diff") return Promise.resolve({ ...ok, ok: shape.even ?? false })
            if (verb === "rev-list") return Promise.resolve({ ...ok, out: "3" })
            if (args.includes("commit")) {
                committed = true
                log.push(`commit ${String(args.at(-1))}`)
            }
            if (verb === "add") log.push(`add ${args.slice(1).join(" ")}`)
            return Promise.resolve(ok)
        },
        check: (_root, run) => {
            log.push(run === undefined ? "check --release" : `check --release --ci-run ${run}`)
            return Promise.resolve({ green: shape.green ?? true, message: `full gate ${shape.green === false ? "red" : "green"}: 40 step(s) ran` })
        },
        backMerge: (_root, remote) => {
            log.push(`back-merge ${remote}`)
            return Promise.resolve({ remote, main: MAIN, dev: DEV, kind: "merge", missing: [], pushed: RECORD, dryRun: false })
        },
        push: () => {
            log.push("push main")
            return Promise.resolve({ message: `pushed 4 commit(s) to origin/main (${RECORD.slice(0, 9)})` })
        },
    }
    return { deps, log }
}

void test("a green dev tip ahead of main is checked, its records committed as the release record, then main is pushed by the push gate's judgements", async () => {
    const { deps, log } = fakeDeps({})
    const done = await promote({ root: "/r", sha: DEV, run: "7", execute: true }, deps)
    assert.equal(done.state, "promoted")
    assert.equal(done.pushed, RECORD)
    assert.deepEqual(log, ["check --release --ci-run 7", "add --all -- .cache", `commit ${releaseRecordMessage(DEV)}`, "push main"])
})

void test("the check is the step `starci check --release` in the checkout; its report names the gate line and each finding, and a run without a report is red", async () => {
    const asked: unknown[] = []
    const depsOf = (called: Called) => realPromoteDeps({ call: (step: CommandStep) => { asked.push(step); return () => Promise.resolve(called) } } as unknown as VerbContext)
    const line = "full gate red: 3 step(s) ran"
    const red = await depsOf({ state: "failed", reason: "exit 1", output: { line, findings: [{ level: "error", code: "HARNESS_GATE_LINT", path: "cli", message: "cli: lint is red" }] } }).check("/r", undefined)
    assert.deepEqual(red, { green: false, message: `${line}\n  HARNESS_GATE_LINT cli cli: lint is red` })
    assert.deepEqual(asked, [{ id: "check", command: "check", args: ["--release"], cwd: "/r" }])
    assert.deepEqual(await depsOf({ state: "passed", output: { line: "full gate green", findings: [] } }).check("/r", "7"), { green: true, message: "full gate green" })
    assert.deepEqual(asked.at(-1), { id: "check", command: "check", args: ["--release", "--ci-run", "7"], cwd: "/r" }, "the run that judged the commit goes with it")
    assert.deepEqual(await depsOf({ state: "lost", reason: "its process is gone", output: undefined }).check("/r", undefined), { green: false, message: "starci check --release lost: its process is gone" })
})

void test("a red release check commits and pushes nothing, and names the failure to fix", async () => {
    const { deps, log } = fakeDeps({ green: false })
    await assert.rejects(promote({ root: "/r", sha: DEV, execute: true }, deps), (error: { code?: string; message?: string }) => error.code === "RELEASE_PROMOTE_RED" && (error.message ?? "").includes('nothing was pushed'))
    assert.deepEqual(log, ["check --release"])
})

void test("a release check that wrote no record pushes the dev tip itself", async () => {
    const { deps, log } = fakeDeps({ records: false })
    const done = await promote({ root: "/r", sha: DEV, execute: true }, deps)
    assert.equal(done.pushed, DEV)
    assert.deepEqual(log, ["check --release", "add --all -- .cache", "push main"])
})

void test("a dev that moved past the green commit releases nothing: main is prepared again for its newer tip", async () => {
    const { deps, log } = fakeDeps({})
    const done = await promote({ root: "/r", sha: "d".repeat(40), execute: true }, deps)
    assert.equal(done.state, "moved")
    assert.ok(done.lines.join("\n").includes(PREPARE_MAIN))
    assert.deepEqual(log, [])
})

void test("a checkout that is not at dev's tip is refused before any check", async () => {
    const { deps, log } = fakeDeps({ head: "e".repeat(40) })
    await assert.rejects(promote({ root: "/r", execute: true }, deps), (error: { code?: string }) => error.code === "RELEASE_PROMOTE_NOT_AT_DEV")
    assert.deepEqual(log, [])
})

void test("a main holding commits dev lacks is brought back into dev first, and nothing is checked or pushed", async () => {
    const { deps, log } = fakeDeps({ mainOnDev: false })
    const done = await promote({ root: "/r", sha: DEV, execute: true }, deps)
    assert.equal(done.state, "back-merged")
    assert.deepEqual(log, ["back-merge origin"])
    const dry = fakeDeps({ mainOnDev: false })
    assert.equal((await promote({ root: "/r", sha: DEV, execute: false }, dry.deps)).state, "back-merged")
    assert.deepEqual(dry.log, [], "a dry run only says so")
})

void test("a dev holding nothing main lacks beyond check records releases nothing", async () => {
    const { deps, log } = fakeDeps({ even: true })
    assert.equal((await promote({ root: "/r", sha: DEV, execute: true }, deps)).state, "even")
    assert.deepEqual(log, [])
})

void test("a dry run says what the train would release and runs no check", async () => {
    const { deps, log } = fakeDeps({})
    const done = await promote({ root: "/r", sha: DEV, execute: false }, deps)
    assert.equal(done.state, "would-promote")
    assert.match(done.lines.join("\n"), /would release 3 commit\(s\)/u)
    assert.deepEqual(log, [])
})

void test("promote.yml starts only on a successful dispatched ci run of dev, one train at a time, the newest ending an older one, on the run's commit", () => {
    const repo = fileURLToPath(new URL("../../../../", import.meta.url))
    const workflow = readFileSync(join(repo, ".github", "workflows", "promote.yml"), "utf8")
    assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/u)
    assert.match(workflow, /github\.event\.workflow_run\.head_branch == 'dev'/u)
    assert.match(workflow, /github\.event\.workflow_run\.event == 'workflow_dispatch'/u)
    assert.doesNotMatch(workflow, /workflow_run\.event == 'push'/u, "a push of dev starts no ci run")
    assert.match(workflow, /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/u)
    assert.match(workflow, /group: promote-main\s+cancel-in-progress: true/u)
    assert.match(workflow, /release promote --execute --sha "\$SHA" --ci-run "\$CI_RUN"/u)
    assert.match(workflow, /CI_RUN: \$\{\{ github\.event\.workflow_run\.id \}\}/u)
    assert.doesNotMatch(workflow, /--force|push -f/u, "main moves by fast-forward only")
})

void test("a green release check is the full check a landing owes: the commit main moves to says so, with or without records; a red one settles nothing and moves nothing", async (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-promote-owed-"))
    t.after(() => { rmSync(base, { recursive: true, force: true }) })
    const git = (cwd: string, ...args: string[]): string => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
        assert.equal(run.exitCode, 0, run.stderr)
        return run.stdout.trim()
    }
    const origin = join(base, "origin.git")
    const root = join(base, "work")
    git(base, "init", "-q", "--bare", "-b", "main", origin)
    git(base, "clone", "-q", origin, root)
    for (const [key, value] of [["user.name", "t"], ["user.email", "t@example.invalid"]] as const) git(root, "config", key, value)
    git(root, "switch", "-q", "-c", "main")
    git(root, "commit", "-q", "--allow-empty", "-m", "start")
    git(root, "push", "-q", "origin", "main", "main:dev")
    const land = (at: number): string => {
        writeFileSync(join(root, "a.txt"), String(at))
        git(root, "add", ".")
        git(root, "commit", "-q", "-m", `land lane x\n\nLanded-lane: x ${MAIN}\nFull-check: owed (land.unchecked of this computer and of the repository)`)
        git(root, "push", "-q", "origin", "HEAD:dev")
        return git(root, "rev-parse", "HEAD")
    }
    const depsOf = (green: boolean, record: boolean): PromoteDeps => ({
        git: gitOutcome,
        check: () => {
            if (record) {
                mkdirSync(join(root, ".cache"), { recursive: true })
                writeFileSync(join(root, ".cache", "record"), "green")
            }
            return Promise.resolve({ green, message: "" })
        },
        backMerge: () => assert.fail("main is on dev"),
        push: async (cwd) => {
            await assertNothingOwed(cwd, "HEAD", "a push of main")
            git(cwd, "push", "-q", "origin", "HEAD:main")
            return { message: "pushed" }
        },
    })
    mkdirSync(join(root, ".cache"))
    const first = land(1)
    await assert.rejects(promote({ root, execute: true }, depsOf(false, false)), { code: "RELEASE_PROMOTE_RED" })
    assert.deepEqual((await owedAt(root, "HEAD")).map((each) => each.sha), [first])
    assert.notEqual(git(origin, "rev-parse", "main"), first)
    for (const record of [false, true]) {
        const landed = record ? land(2) : first
        assert.equal((await promote({ root, execute: true }, depsOf(true, record))).state, "promoted")
        const main = git(origin, "rev-parse", "main")
        assert.equal(git(origin, "rev-parse", "main^"), landed, "one commit on the dev tip the check judged")
        assert.deepEqual(await owedAt(root, main), [], "npm finds nothing owed on main")
        git(root, "push", "-q", "origin", "HEAD:dev")
    }
})
