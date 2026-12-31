// The seams of preparing main (command/app/prepare-main.ts) over a fake GitHub and a fake worktree: a cancelled run is said and started again, each way the
// CI is not green has its own advice, the dry look only reads, and the full check answers with the commit that really stands on dev after its push.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import type { CiRunDeps, DevCiRun } from "../../shared/lane/dev-ci-run.js"
import type { CiWatchDeps } from "../../shared/lane/dev-ci-watch.js"
import { followCi, fullCheck, lookCi } from "./prepare-main.js"
import type { SettleSeams } from "./prepare-main.js"

const SHA = "b".repeat(40)
const MANUAL = "on: [push, workflow_dispatch]\n"

const ciRun = (id: number, status: string, conclusion: string): DevCiRun => ({ databaseId: id, workflowName: "ci", event: "workflow_dispatch", status, conclusion, url: `https://github.example/runs/${String(id)}` })
const done = (id: number, conclusion: string): DevCiRun => ciRun(id, "completed", conclusion)

interface Hub {
    readonly runs?: readonly DevCiRun[]
    /** What a dispatched run is each time the watch asks, the last repeating. */
    readonly started?: readonly (readonly [string, string])[]
    readonly workflow?: string | undefined
    readonly refused?: string
}

const hub = (given: Hub) => {
    const runs = [...(given.runs ?? [])]
    const started: number[] = []
    const said: string[] = []
    let clock = 0
    let asked = 0
    const run: CiRunDeps = {
        listRuns: () => Promise.resolve([...runs]),
        heads: () => Promise.resolve(["dev"]),
        workflow: () => Promise.resolve("workflow" in given ? given.workflow : MANUAL),
        dispatch: () => {
            if (given.refused !== undefined) return Promise.resolve(given.refused)
            const id = 100 + started.length
            started.push(id)
            asked = 0
            runs.push(ciRun(id, "queued", ""))
            return Promise.resolve(undefined)
        },
        pause: () => Promise.resolve(),
    }
    const watch: CiWatchDeps = {
        listRuns: () => {
            const step = given.started?.[Math.min(asked, given.started.length - 1)]
            asked += 1
            const at = runs.findIndex((each) => each.databaseId === started.at(-1))
            if (step !== undefined && at >= 0) runs[at] = ciRun(started.at(-1) ?? 0, step[0], step[1])
            return Promise.resolve([...runs])
        },
        pause: (ms) => {
            clock += ms
            return Promise.resolve()
        },
        now: () => clock,
        notify: () => Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false }),
    }
    return { run, watch, started, said }
}

const follow = async (t: TestContext, given: Hub) => {
    const lanes = mkdtempSync(join(tmpdir(), "starci-prepare-ci-"))
    t.after(() => { rmSync(lanes, { recursive: true, force: true }) })
    const fake = hub(given)
    const outcome = await followCi({ run: fake.run, watch: fake.watch, limitMs: () => 120_000 })("/apps/one", lanes, SHA, (line) => fake.said.push(line))
    return { ...fake, outcome, advice: outcome.advice ?? "" }
}

const GREEN = [["completed", "success"]] as const

void test("a cancelled run is said as cancelled and a new one is started and followed", async (t) => {
    const fake = await follow(t, { runs: [done(7, "cancelled")], started: GREEN })
    assert.equal(fake.outcome.green, true)
    assert.deepEqual(fake.started, [100])
    assert.match(fake.said.join("\n"), /ci run 7 was cancelled, so a new run is needed/u)
})

void test("a run cancelled while it is followed is started again once; cancelled again, that is the answer", async (t) => {
    const fake = await follow(t, { started: [["completed", "cancelled"]] })
    assert.deepEqual(fake.started, [100, 101])
    assert.equal(fake.outcome.green, false)
    assert.match(fake.outcome.said, /^cancelled: /u)
    assert.doesNotMatch(fake.outcome.said, /no run of this commit/u)
    assert.match(fake.advice, /cancelled again/u)
})

void test("a cancelled run nobody may start again is still said as cancelled", async (t) => {
    const fake = await follow(t, { runs: [done(7, "cancelled")], workflow: "on: [push]\n" })
    assert.match(fake.outcome.said, /ci run 7 was cancelled/u)
})

void test("each way no run starts has its own advice, never to mend dev", async (t) => {
    const noDispatch = await follow(t, { workflow: "on: [push]\n" })
    assert.match(noDispatch.advice, /has no workflow_dispatch on dev: add it/u)
    const noFile = await follow(t, { workflow: undefined })
    assert.match(noFile.advice, /ci\.yml does not exist on dev/u)
    const token = await follow(t, { refused: "HTTP 403: Resource not accessible by personal access token" })
    assert.match(token.outcome.said, /HTTP 403/u)
    assert.match(token.advice, /start it with a login that may/u)
    for (const each of [noDispatch, noFile, token]) assert.doesNotMatch(each.advice, /mend it/u)
})

void test("a time limit says the run still goes, and a red run is named with the way to run it again", async (t) => {
    const slow = await follow(t, { started: [["in_progress", ""]] })
    assert.match(slow.advice, /still going: wait for it \(https:\/\/github\.example\/runs\/100\)/u)
    assert.doesNotMatch(slow.advice, /mend it/u)
    const red = await follow(t, { runs: [done(7, "failure")] })
    assert.deepEqual(red.started, [])
    assert.match(red.advice, /run 7 \(https:\/\/github\.example\/runs\/7\) is red: .*gh run rerun 7 --failed.*else mend it on dev/u)
})

void test("runs that ended without a success release nothing", async (t) => {
    for (const conclusion of ["skipped", "stale", "neutral"]) {
        const fake = await follow(t, { runs: [done(7, conclusion)] })
        assert.equal(fake.outcome.green, false)
        assert.match(fake.outcome.said, /^no run succeeded: /u)
        assert.match(fake.advice, /run 7 .*proves nothing/u)
    }
})

/** A run of another workflow of the same commit, red: it answers nothing about the CI. */
const otherRed: DevCiRun = { ...done(9, "failure"), workflowName: "stack", event: "push" }

void test("only the runs of the ci workflow are followed and looked at", async (t) => {
    const green = await follow(t, { runs: [otherRed, done(7, "success")] })
    assert.equal(green.outcome.green, true)
    const none = await follow(t, { runs: [otherRed], started: GREEN })
    assert.deepEqual(none.started, [100])
    assert.equal(none.outcome.green, true)
    assert.match((await lookCi(hub({ runs: [otherRed] }).run)("/apps/one", SHA)).join("\n"), /^no ci run of dev/u)
})

void test("the dry look says the run and its state, or whether one would be started, and starts nothing", async () => {
    const look = async (given: Hub) => {
        const fake = hub(given)
        const lines = await lookCi(fake.run)("/apps/one", SHA)
        assert.deepEqual(fake.started, [])
        return lines.join("\n")
    }
    assert.match(await look({ runs: [ciRun(7, "in_progress", "")] }), /ci run 7: in_progress; --execute follows it and starts none/u)
    assert.match(await look({ runs: [done(7, "failure")] }), /ci run 7: failure.*refuses a red one/u)
    assert.match(await look({ runs: [done(7, "skipped")] }), /none succeeded, so it refuses them/u)
    assert.match(await look({}), /no ci run of dev b{9}; --execute would start ci\.yml/u)
    assert.match(await look({ runs: [done(7, "cancelled")] }), /ci run 7 of dev b{9} was cancelled.*would start/u)
    assert.match(await look({ workflow: "on: [push]\n" }), /could start none: .*has no workflow_dispatch/u)
})

const SETTLEMENT = "c".repeat(40)
const CACHE = "d".repeat(40)
const TREE = "a1".repeat(20)

/** A worktree where the full check and the push exit as told; the push puts a cache commit on the settlement. */
const worktree = (exits: { readonly check?: number; readonly push?: number }) => {
    let head = SHA
    const log: string[] = []
    const commits: string[] = []
    const judged: (string | undefined)[] = []
    const seams: SettleSeams = {
        worktree: (_given, work) => work("/lanes/_prepare-one", () => undefined),
        git: (_tree, args) => {
            if (args.includes("commit")) {
                head = SETTLEMENT
                commits.push(args.at(-1) ?? "")
            }
            // origin/dev may hold a newer commit of somebody else: only this worktree's HEAD is what was pushed
            const parsed = args[1] === "HEAD" ? head : "f".repeat(40)
            return Promise.resolve({ ok: true, out: args[0] === "rev-parse" ? parsed : TREE, err: "" })
        },
        tool: (_tool, args, _cwd, options) => {
            const push = args.includes("push")
            log.push(push ? "push" : "check")
            if (push) head = CACHE
            else judged.push(options?.env?.STARCI_JUDGED_BRANCH)
            return Promise.resolve({ exitCode: (push ? exits.push : exits.check) ?? 0, stdout: "", stderr: "", timedOut: false })
        },
        devLock: () => {
            log.push("lock")
            return Promise.resolve(() => log.push("unlock"))
        },
    }
    const settle = () => fullCheck(seams)("/apps/one", SHA, "/lanes", () => undefined)
    return { settle, log, commits, judged }
}

void test("the full check is judged as main, settled by its trailer, and answers with the commit on dev after the push, the cache commit app push added included", async () => {
    const fake = worktree({})
    assert.deepEqual(await fake.settle(), { tip: CACHE })
    assert.deepEqual(fake.log, ["check", "lock", "push", "unlock"])
    assert.deepEqual(fake.judged, ["main"])
    assert.deepEqual(fake.commits.map((message) => message.split("\n").at(-1)), [`Full-check: green ${TREE}`])
})

void test("a red full check commits, locks and pushes nothing", async () => {
    const fake = worktree({ check: 1 })
    const answered = await fake.settle()
    assert.equal("step" in answered ? answered.step : "", "starci app check --env prod")
    assert.deepEqual(fake.log, ["check"])
    assert.deepEqual(fake.commits, [])
})

void test("a red push answers no commit and gives the dev lock back", async () => {
    const fake = worktree({ push: 1 })
    const answered = await fake.settle()
    assert.equal("step" in answered ? answered.step : "", "starci app push origin HEAD:refs/heads/dev")
    assert.deepEqual(fake.log, ["check", "lock", "push", "unlock"])
})
