// The harness release train with no human step (command/release/promote.ts, .github/workflows/promote.yml): dev's green tip gets the release check, its
// records as the release record and the push gate's judgements before main is pushed; a red check pushes nothing; a dev that moved waits for its newer run;
// a main dev lacks is brought back first; a dev holding only check records releases nothing. Dry until --execute.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promote, realPromoteDeps, releaseRecordMessage } from "./promote.js"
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
        check: () => {
            log.push("check --release")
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
    const done = await promote({ root: "/r", sha: DEV, execute: true }, deps)
    assert.equal(done.state, "promoted")
    assert.equal(done.pushed, RECORD)
    assert.deepEqual(log, ["check --release", "add --all -- .cache", `commit ${releaseRecordMessage(DEV)}`, "push main"])
})

void test("the check is the step `starci check --release` in the checkout; its report names the gate line and each finding, and a run without a report is red", async () => {
    const asked: unknown[] = []
    const depsOf = (called: Called) => realPromoteDeps({ call: (step: CommandStep) => { asked.push(step); return () => Promise.resolve(called) } } as unknown as VerbContext)
    const line = "full gate red: 3 step(s) ran"
    const red = await depsOf({ state: "failed", reason: "exit 1", output: { line, findings: [{ level: "error", code: "HARNESS_GATE_LINT", path: "cli", message: "cli: lint is red" }] } }).check("/r")
    assert.deepEqual(red, { green: false, message: `${line}\n  HARNESS_GATE_LINT cli cli: lint is red` })
    assert.deepEqual(asked, [{ id: "check", command: "check", args: ["--release"], cwd: "/r" }])
    assert.deepEqual(await depsOf({ state: "passed", output: { line: "full gate green", findings: [] } }).check("/r"), { green: true, message: "full gate green" })
    assert.deepEqual(await depsOf({ state: "lost", reason: "its process is gone", output: undefined }).check("/r"), { green: false, message: "starci check --release lost: its process is gone" })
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

void test("a dev that moved past the green commit releases nothing: the run of its newer tip does", async () => {
    const { deps, log } = fakeDeps({})
    const done = await promote({ root: "/r", sha: "d".repeat(40), execute: true }, deps)
    assert.equal(done.state, "moved")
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

void test("promote.yml starts only on a successful ci run of a push to dev, one train at a time, never cancelled, on the run's commit", () => {
    const repo = fileURLToPath(new URL("../../../../", import.meta.url))
    const workflow = readFileSync(join(repo, ".github", "workflows", "promote.yml"), "utf8")
    assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/u)
    assert.match(workflow, /github\.event\.workflow_run\.head_branch == 'dev'/u)
    assert.match(workflow, /group: promote-main\s+cancel-in-progress: false/u)
    assert.match(workflow, /release promote --execute --sha "\$SHA"/u)
    assert.doesNotMatch(workflow, /--force|push -f/u, "main moves by fast-forward only")
})
