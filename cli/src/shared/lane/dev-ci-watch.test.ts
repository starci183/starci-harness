// The watch of a landed dev sha's GitHub CI: the verdict of its push runs, the loop up to its limit, the verdict in the lanes' status files, and a red
// one said loudly and sent to the coordinator session without ever touching dev. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { devCiFile, devCiVerdict, startDevCiWatch, watchDevCi, watcherScript } from "./dev-ci-watch.js"
import type { CiWatchDeps } from "./dev-ci-watch.js"
import type { CiRunDeps, DevCiRun } from "./dev-ci-run.js"
import { captureGitSync } from "../git.js"
import { landPaths, writeStatus } from "./lane-state.js"
import type { LaneStatus } from "./lane-state.js"

const SHA = "0115d663e9a1b2c3d4e5f60718293a4b5c6d7e8f"
const run = (id: number, status: string, conclusion: string, event = "push", workflowName = "ci"): DevCiRun => ({ databaseId: id, workflowName, event, status, conclusion, url: `https://github.example/runs/${String(id)}` })

void test("the verdict of a sha reads its push runs and a dispatched ci: none, pending, red over pending, superseded for a cancelled run, else green", () => {
    assert.equal(devCiVerdict(SHA, []).state, "none")
    assert.equal(devCiVerdict(SHA, [run(1, "completed", "failure", "pull_request")]).state, "none", "a pull request run of the sha is another question")
    assert.equal(devCiVerdict(SHA, [run(1, "completed", "failure", "workflow_dispatch", "stack-deploy")]).state, "none", "a deploy someone started is another question")
    assert.equal(devCiVerdict(SHA, [run(1, "completed", "failure", "workflow_dispatch")]).state, "red", "the ci run a landing started judges the commit")
    assert.equal(devCiVerdict(SHA, [run(1, "in_progress", "")]).state, "pending")
    const red = devCiVerdict(SHA, [run(1, "completed", "failure"), run(2, "queued", "", "push", "stack")])
    assert.equal(red.state, "red", "a red run is red though another still runs")
    assert.match(red.reason, /ci 1: failure/u)
    assert.equal(devCiVerdict(SHA, [run(1, "completed", "cancelled"), run(2, "completed", "success", "push", "publish")]).state, "superseded")
    assert.equal(devCiVerdict(SHA, [run(1, "completed", "success"), run(2, "completed", "skipped", "push", "publish")]).state, "green")
})

const scratch = (t: { after: (fn: () => void) => void }): string => {
    const dir = mkdtempSync(join(tmpdir(), "starci-ci-watch-"))
    const prior = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (prior === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = prior
        rmSync(dir, { recursive: true, force: true })
    })
    return dir
}

const fake = (answers: readonly (readonly DevCiRun[] | Error)[], notified: string[]): CiWatchDeps => {
    let clock = 0
    let asked = 0
    return {
        listRuns: () => {
            const answer = answers[Math.min(asked, answers.length - 1)] ?? []
            asked += 1
            return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
        },
        pause: (ms) => {
            clock += ms
            return Promise.resolve()
        },
        now: () => clock,
        notify: (session, message) => {
            notified.push(`${session}: ${message}`)
            return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false })
        },
    }
}

/** GitHub as a landing meets it: a run is there for the push, so nothing is started. */
const pushed: CiRunDeps = { listRuns: () => Promise.resolve([run(7, "queued", "")]), heads: () => Promise.resolve(["dev"]), workflow: () => Promise.resolve(undefined), dispatch: () => Promise.reject(new Error("nothing to start")), pause: () => Promise.resolve() }

const status = (dir: string, lane: string): LaneStatus => JSON.parse(readFileSync(join(landPaths(dir).status, `${lane}.json`), "utf8")) as LaneStatus

void test("a red dev is written into the landed lanes' status and the sha's file, said loudly and sent to the coordinator session; a lane landed as another sha keeps its own", async (t) => {
    const dir = scratch(t)
    writeStatus(dir, { lane: "fix", state: "landed", sha: SHA, laneSha: "a".repeat(40), branch: "lane/fix" })
    writeStatus(dir, { lane: "moved", state: "landed", sha: "b".repeat(40), laneSha: "b".repeat(40), branch: "lane/moved" })
    const notified: string[] = []
    const said: string[] = []
    const verdict = await watchDevCi({ root: dir, dir, sha: SHA, lanes: ["fix", "moved"], limitMs: 600_000, pollMs: 30_000, notifySession: "coordinator", say: (line) => said.push(line) }, fake([[], [run(7, "in_progress", "")], [run(7, "completed", "failure")]], notified))
    assert.equal(verdict.state, "red")
    assert.equal(status(dir, "fix").ci?.state, "red")
    assert.equal(status(dir, "fix").state, "landed", "the landing stands: nothing is reverted")
    assert.equal(status(dir, "moved").ci, undefined, "a lane that landed as another sha is left alone")
    assert.equal((JSON.parse(readFileSync(devCiFile(dir, SHA), "utf8")) as { state: string; lanes: string[] }).lanes.join(), "fix,moved")
    assert.ok(said.some((line) => line.includes("DEV CI IS RED")), "said loudly")
    assert.equal(notified.length, 1)
    assert.match(notified[0] ?? "", /^coordinator: .*RED at 0115d663e/u)
})

void test("without a notify session a red verdict is only logged; a run that outlasts the limit is pending and an unreadable gh says why, and neither notifies", async (t) => {
    const dir = scratch(t)
    const notified: string[] = []
    const said: string[] = []
    const red = await watchDevCi({ root: dir, dir, sha: SHA, lanes: [], limitMs: 60_000, say: (line) => said.push(line) }, fake([[run(1, "completed", "failure")]], notified))
    assert.equal(red.state, "red")
    assert.ok(said.some((line) => line.includes("no ciWatch.notifySession")))
    const pending = await watchDevCi({ root: dir, dir, sha: SHA, lanes: [], limitMs: 90_000, pollMs: 30_000, notifySession: "coordinator", say: () => undefined }, fake([[run(1, "in_progress", "")]], notified))
    assert.equal(pending.state, "pending")
    assert.match(pending.reason, /still running after 2 min/u)
    const unreadable = await watchDevCi({ root: dir, dir, sha: SHA, lanes: [], limitMs: 30_000, pollMs: 30_000, notifySession: "coordinator", say: () => undefined }, fake([new Error("gh: not logged in")], notified))
    assert.equal(unreadable.state, "unreadable")
    assert.match(unreadable.reason, /not logged in/u)
    assert.deepEqual(notified, [])
})

void test("a landing starts the watch detached with the sha and its lanes, and a watcher that cannot start is said, never thrown", async (t) => {
    const dir = scratch(t)
    const started: string[][] = []
    const said: string[] = []
    const start = (argv: readonly string[]): Promise<number> => {
        started.push([...argv])
        return Promise.resolve(4242)
    }
    await startDevCiWatch(dir, dir, SHA, ["a", "b"], (line) => said.push(line), { start, run: pushed })
    assert.deepEqual(started[0]?.slice(2), ["lane", "ci-watch", SHA, "--dir", dir, "--lanes", "a,b"])
    assert.match(said[0] ?? "", /run ci 7$/u, "the run is named")
    assert.match(said[1] ?? "", /watched in the background \(pid 4242/u)
    await startDevCiWatch(dir, dir, SHA, ["a"], (line) => said.push(line), { start: () => Promise.reject(new Error("relay down")), run: pushed })
    assert.match(said[3] ?? "", /did not start \(relay down\)/u)
})

void test("the watcher runs the machine CLI copy, never the install of the app checkout a lane pull swaps", () => {
    const running = join("app", "node_modules", "starci-harness", "dist", "main.js")
    const machine = join("lanes", "_cli-current", "cli", "dist", "main.js")
    assert.deepEqual(watcherScript("lanes", running, (file) => file === machine), { script: machine, note: undefined }, "the copy under the lanes folder wins")
    const bare = watcherScript("lanes", running, () => false)
    assert.equal(bare.script, running, "no copy yet: the caller's own script, said")
    assert.match(bare.note ?? "", /no machine CLI copy at .*_cli-current.*holds that install until it ends/u)
})

void test("startDevCiWatch hands the relay the machine copy of the CLI when the lanes folder has one", async (t) => {
    const dir = scratch(t)
    const machine = join(dir, "_cli-current", "cli", "dist")
    mkdirSync(machine, { recursive: true })
    writeFileSync(join(machine, "main.js"), "")
    const started: string[][] = []
    const start = (argv: readonly string[]): Promise<number> => {
        started.push([...argv])
        return Promise.resolve(1)
    }
    await startDevCiWatch(dir, dir, SHA, ["a"], () => undefined, { start, run: pushed })
    assert.equal(started[0]?.[1], join(machine, "main.js"))
})

void test("a green verdict runs the step after green (an app's automatic release) once, after the verdict is written; a red one never does", async (t) => {
    const dir = scratch(t)
    const after: string[] = []
    const afterGreen = (root: string, lanes: string, sha: string): Promise<void> => {
        after.push(`${sha.slice(0, 9)} ${String(existsSync(devCiFile(lanes, sha)))} ${String(root === dir)}`)
        return Promise.resolve()
    }
    const green = await watchDevCi({ root: dir, dir, sha: SHA, lanes: [], limitMs: 60_000, say: () => undefined }, { ...fake([[run(1, "completed", "success")]], []), afterGreen })
    assert.equal(green.state, "green")
    assert.deepEqual(after, [`${SHA.slice(0, 9)} true true`])
    await watchDevCi({ root: dir, dir, sha: SHA, lanes: [], limitMs: 60_000, say: () => undefined }, { ...fake([[run(1, "completed", "failure")]], []), afterGreen })
    assert.equal(after.length, 1)
})

void test("a landed commit that says [skip ci] is not watched: no watcher starts, and the lane's verdict is skipped at once", async (t) => {
    const dir = scratch(t)
    const git = (...args: string[]): string => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], dir)
        assert.equal(run.exitCode, 0, run.stderr)
        return run.stdout.trim()
    }
    git("init", "-q")
    const landed = (message: string): string => {
        git("commit", "-q", "--allow-empty", "-m", message)
        return git("rev-parse", "HEAD")
    }
    let started = 0
    const start = (): Promise<number> => Promise.resolve(++started)
    const skipped = landed("land lane a onto dev\n\n[skip ci] package-lock.json: installs from this machine")
    writeStatus(dir, { lane: "a", state: "landed", sha: skipped, laneSha: "a".repeat(40), branch: "lane/a" })
    const said: string[] = []
    await startDevCiWatch(dir, dir, skipped, ["a"], (line) => said.push(line), { start, run: pushed })
    assert.equal(started, 0)
    assert.match(said[0] ?? "", /skipped by the commit itself, so nothing is watched/u)
    assert.equal((JSON.parse(readFileSync(join(landPaths(dir).status, "a.json"), "utf8")) as { ci?: { state: string } }).ci?.state, "skipped")
    await startDevCiWatch(dir, dir, landed("land lane b onto dev"), ["b"], () => undefined, { start, run: pushed })
    assert.equal(started, 1)
})

/** A landing whose push started no run: what it asked GitHub to start, and what it said. */
const landedWithoutRun = async (t: { after: (fn: () => void) => void }, given: { readonly workflow: string; readonly heads?: readonly string[]; readonly after?: readonly DevCiRun[] }): Promise<{ readonly dir: string; readonly dispatched: string[]; readonly started: number; readonly said: string[] }> => {
    const dir = scratch(t)
    const dispatched: string[] = []
    const said: string[] = []
    let started = 0
    const github: CiRunDeps = {
        listRuns: () => Promise.resolve(dispatched.length === 0 ? [] : (given.after ?? [])),
        heads: () => Promise.resolve(given.heads ?? ["dev"]),
        workflow: () => Promise.resolve(given.workflow),
        dispatch: (_root, branch) => {
            dispatched.push(branch)
            return Promise.resolve(undefined)
        },
        pause: () => Promise.resolve(),
    }
    writeStatus(dir, { lane: "a", state: "landed", sha: SHA, laneSha: "a".repeat(40), branch: "lane/a" })
    await startDevCiWatch(dir, dir, SHA, ["a"], (line) => said.push(line), { start: () => Promise.resolve(++started), run: github })
    return { dir, dispatched, started, said }
}

void test("a push that starts no run: the landing starts ci.yml on the branch and names the run", async (t) => {
    const done = await landedWithoutRun(t, { workflow: "name: ci\non:\n  push: {branches: [main]}\n  workflow_dispatch:\n", after: [run(91, "queued", "", "workflow_dispatch")] })
    assert.deepEqual(done.dispatched, ["dev"])
    assert.match(done.said[0] ?? "", /a push of dev starts none, so the landing started ci 91/u)
    assert.equal(done.started, 1, "and it is watched")
})

void test("a push that starts no run and a ci.yml nobody may start: the landing says there is none, and the watcher ends red instead of waiting", async (t) => {
    const done = await landedWithoutRun(t, { workflow: "name: ci\non: {push: {branches: [main]}}\n" })
    assert.deepEqual(done.dispatched, [])
    assert.match(done.said[0] ?? "", /no run: a push of dev starts none, and \.github\/workflows\/ci\.yml has no workflow_dispatch/u)
    const notified: string[] = []
    const verdict = await watchDevCi({ root: done.dir, dir: done.dir, sha: SHA, lanes: ["a"], limitMs: 45 * 60_000, pollMs: 30_000, notifySession: "coordinator", say: () => undefined }, fake([[]], notified))
    assert.equal(verdict.state, "red")
    assert.match(verdict.reason, /has no run of this commit/u)
    assert.equal(status(done.dir, "a").ci?.state, "red")
    assert.equal(notified.length, 1)
})

void test("a commit a newer push replaced before its run started is superseded: nothing is started and nothing is watched", async (t) => {
    const done = await landedWithoutRun(t, { workflow: "on: workflow_dispatch", heads: [] })
    assert.deepEqual([done.dispatched, done.started], [[], 0])
    assert.equal(status(done.dir, "a").ci?.state, "superseded")
})

/** What a landing of `dir` at `sha` does where GitHub starts no run of it: what was asked to start, how many watchers, what was said. */
const landedQuietly = async (dir: string, sha: string): Promise<{ readonly dispatched: string[]; readonly started: number; readonly said: string[] }> => {
    const dispatched: string[] = []
    const said: string[] = []
    let started = 0
    const github: CiRunDeps = {
        listRuns: () => Promise.resolve([]),
        heads: () => Promise.resolve(["dev"]),
        workflow: () => Promise.resolve("on: workflow_dispatch"),
        dispatch: (_root, branch) => {
            dispatched.push(branch)
            return Promise.resolve(undefined)
        },
        pause: () => Promise.resolve(),
    }
    writeStatus(dir, { lane: "a", state: "landed", sha, laneSha: "a".repeat(40), branch: "lane/a" })
    await startDevCiWatch(dir, dir, sha, ["a"], (line) => said.push(line), { start: () => Promise.resolve(++started), run: github })
    return { dispatched, started, said }
}

void test("a repository whose committed switch lands before the full check starts no CI and watches none", async (t) => {
    const dir = scratch(t)
    const git = (...args: string[]): string => {
        const done = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], dir)
        assert.equal(done.exitCode, 0, done.stderr)
        return done.stdout.trim()
    }
    git("init", "-q")
    mkdirSync(join(dir, ".starcistacks"), { recursive: true })
    writeFileSync(join(dir, ".starcistacks", "application-stacks.yaml"), "land:\n  unchecked: true\n")
    git("add", ".starcistacks")
    git("commit", "-q", "-m", "switch")
    const done = await landedQuietly(dir, git("rev-parse", "HEAD"))
    assert.deepEqual([done.dispatched, done.started], [[], 0])
    assert.match(done.said[0] ?? "", /land\.unchecked of \.starcistacks\/application-stacks\.yaml: a landing starts no CI run/u)
    assert.equal(status(dir, "a").ci?.state, "skipped")
})

void test("with the switch of this computer alone nothing is started, a run is still watched for, and none is no red", async (t) => {
    const dir = scratch(t)
    mkdirSync(join(dir, ".config"), { recursive: true })
    writeFileSync(join(dir, ".config", "settings.yaml"), "schema: starci/machines\nland:\n  unchecked: true\n")
    const done = await landedQuietly(dir, SHA)
    assert.deepEqual([done.dispatched, done.started], [[], 1])
    const notified: string[] = []
    const verdict = await watchDevCi({ root: dir, dir, sha: SHA, lanes: ["a"], limitMs: 45 * 60_000, pollMs: 30_000, mayStartNone: true, notifySession: "coordinator", say: () => undefined }, fake([[]], notified))
    assert.equal(verdict.state, "skipped")
    assert.deepEqual(notified, [])
    const red = await watchDevCi({ root: dir, dir, sha: SHA, lanes: ["a"], limitMs: 60_000, mayStartNone: true, say: () => undefined }, fake([[run(1, "completed", "failure")]], []))
    assert.equal(red.state, "red", "a run GitHub did start is judged")
})
