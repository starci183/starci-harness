// A landing before its full check (contexts/lane/land/unchecked): two switches open it, the floor alone runs, the push passes the hook of the CLI the tree itself pins,
// the commit says what it owes, and nothing but a full gate over a tree that holds it settles that. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import { autoRelease } from "../../shared/lane/auto-release.js"
import { passFile } from "../../shared/lane/hotfix-pass.js"
import { assertNothingOwed, owedAt, switchesOff } from "../../shared/lane/owed-check.js"
import type { VerbContext } from "../../shared/verb.js"
import { laneGateVerb } from "./gate.js"
import { lanePullRunnerVerb } from "./pull-runner.js"
import { fullGateReason } from "./unchecked-floor.js"

/**
 * The CLI the app pins, older than the one that lands: its check of a push knows the pass by `sha`, `pid` and `at` alone, as 1.0.50 wrote it; every other push runs
 * the whole check. Each run is written to runs.log.
 */
const PINNED = `
const { spawnSync } = require("node:child_process"), fs = require("node:fs"), path = require("node:path")
const args = process.argv.slice(2), log = (line) => fs.appendFileSync(path.join(__dirname, "..", "..", "runs.log"), line + "\\n")
const git = (...a) => spawnSync("git", a, { encoding: "utf8" })
if (args[1] === "push") {
    const run = git("push", ...args.slice(2).filter((a) => a !== "--json"))
    log("push " + args.at(-1).split(":").at(-1) + " " + run.status)
    process.stderr.write(run.stderr)
    process.exit(run.status)
}
const at = args.indexOf("--push-refs")
if (at < 0) { log(args.join(" ")); console.log(JSON.stringify({ ok: true, data: { findings: [] } })); process.exit(0) }
const [, sha, ref] = args[at + 1].trim().split(/\\s+/)
const file = path.join(git("rev-parse", "--git-common-dir").stdout.trim(), "starci-hotfix", "pass.json")
const pass = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}
if (ref === "refs/heads/dev" && pass.sha === sha && Date.now() - Date.parse(pass.at) < 600000 && process.kill(pass.pid, 0)) { log("passed"); process.exit(0) }
log("whole check for " + ref)
`

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

const LOCAL_LOCK = JSON.stringify({ packages: { "node_modules/x": { resolved: "http://localhost:4873/x/-/x-1.0.0.tgz" } } })

/** An app whose dev is on a bare origin, a checkout of it on `branch` with `commits` commits, the pinned CLI installed and its hook in place. */
const scratch = (t: { after: (fn: () => void) => void }, given: { readonly branch: string; readonly commits: number; readonly computer: boolean; readonly repository: boolean }) => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-unchecked-")))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(base, "state")
    for (const name of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"]) process.env[name] = "t"
    for (const name of ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"]) process.env[name] = "t@example.invalid"
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(base, { recursive: true, force: true })
    })
    const origin = join(base, "origin.git")
    gitIn(base, "init", "-q", "--bare", "-b", "dev", origin)
    const root = join(base, "work")
    gitIn(base, "clone", "-q", origin, root)
    gitIn(root, "switch", "-q", "-c", "dev")
    writeFileSync(join(root, ".gitignore"), "node_modules\n")
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "app", version: "0.0.9", scripts: { codegen: "node -v" } }))
    writeFileSync(join(root, "package-lock.json"), LOCAL_LOCK)
    gitIn(root, "add", ".")
    gitIn(root, "commit", "-q", "-m", "start")
    gitIn(root, "push", "-q", "origin", "dev", "dev:main")
    gitIn(root, "switch", "-q", "-c", given.branch)
    mkdirSync(join(root, ".starcistacks"))
    writeFileSync(join(root, ".starcistacks", "application-stacks.yaml"), `land:\n  unchecked: ${String(given.repository)}\n`)
    for (let at = 0; at < given.commits; at += 1) {
        writeFileSync(join(root, "many.txt"), `${String(at)}\n`, { flag: "a" })
        gitIn(root, "add", ".")
        gitIn(root, "commit", "-q", "-m", `step ${String(at)}: ${"words ".repeat(40)}`)
    }
    mkdirSync(join(root, "node_modules", "starci-harness", "dist"), { recursive: true })
    writeFileSync(join(root, "node_modules", "starci-harness", "package.json"), "{}")
    writeFileSync(join(root, "node_modules", "starci-harness", "dist", "main.js"), PINNED)
    writeFileSync(join(root, ".git", "hooks", "pre-push"), "#!/bin/sh\nrefs=$(cat)\nexec node node_modules/starci-harness/dist/main.js app check --env prod --push-refs \"$refs\"\n", { mode: 0o755 })
    mkdirSync(join(base, "state", ".config"), { recursive: true })
    writeFileSync(join(base, "state", ".config", "settings.yaml"), `schema: starci/machines\n${given.computer ? "land:\n  unchecked: true\n" : ""}`)
    const said: string[] = []
    const context = { cwd: root, progress: (line: string) => said.push(line) } as unknown as VerbContext
    const gate = async (flags: { readonly full?: boolean } = {}) =>
        laneGateVerb.run(context, { lane: "alpha", ref: undefined, into: undefined, "skip-merge": false, install: false, push: true, land: true, full: false, keep: true, wait: undefined, dir: join(base, "lanes"), profile: "app", ...flags })
    const runs = (): string[] => (existsSync(join(root, "node_modules", "runs.log")) ? readFileSync(join(root, "node_modules", "runs.log"), "utf8").trim().split("\n") : [])
    return { base, origin, root, said, gate, runs }
}

const release = (repo: string, base: string) => {
    const released: string[] = []
    const run = () => autoRelease({ repo, lanes: join(base, "lanes"), execute: true }, {
        git: (cwd, args) => {
            const done = captureGitSync(args, cwd)
            return Promise.resolve({ ok: done.exitCode === 0, out: done.stdout.trim(), err: done.stderr.trim() })
        },
        lock: () => true,
        unlock: () => undefined,
        release: (_repo, sha) => { released.push(sha); return Promise.resolve(undefined) },
        record: () => undefined,
    })
    return { released, run }
}

void test("a long series on a branch that is no lane lands as one commit on the floor alone; the older CLI the tree pins lets its one push through; the debt is read from the commit", async (t) => {
    const { base, origin, root, said, gate, runs } = scratch(t, { branch: "alpha", commits: 60, computer: true, repository: true })
    const before = gitIn(origin, "rev-parse", "dev")
    const done = await gate()
    assert.equal(done.exitCode, 0, done.message)
    assert.match(done.message, /landed unchecked, full check owed: landed on dev as/u)
    assert.deepEqual(runs(), ["app check --gate types --gate secrets --env prod --json", "passed", "push refs/heads/dev 0"], "the floor, then the one push the pass covers; the branch itself is not pushed")
    assert.equal(existsSync(passFile(root) ?? ""), false, "the pass goes with the push")
    assert.equal(gitIn(origin, "rev-list", "--count", `${before}..dev`), "1", "one squashed commit, however long the series")
    assert.equal(gitIn(origin, "rev-parse", "dev^{tree}"), gitIn(root, "rev-parse", "HEAD^{tree}"))
    assert.equal(gitIn(root, "branch", "--show-current"), "alpha", "--keep leaves the worktree and its branch")
    const message = gitIn(origin, "log", "-1", "--format=%B", "dev")
    assert.match(message, /^\[skip ci\]/mu, "no CI runs for a lockfile of this computer")
    assert.match(message, /^Landed-lane: alpha [0-9a-f]{40}\nFull-check: owed \(land\.unchecked of this computer and of the repository\)$/mu)
    assert.ok(said.some((line) => line.includes("the full check owed")))

    // Another clone, with nothing of this computer's state, reads the same debt; a clone without the history refuses instead of guessing.
    const other = join(base, "other")
    gitIn(base, "clone", "-q", origin, other)
    assert.deepEqual(await owedAt(other, "origin/dev"), [{ sha: gitIn(origin, "rev-parse", "dev"), lanes: ["alpha"] }])
    const shallow = join(base, "shallow")
    gitIn(base, "clone", "-q", "--depth", "1", `file://${origin.replaceAll("\\", "/")}`, shallow)
    await assert.rejects(owedAt(shallow, "HEAD"), { code: "LAND_CHECK_UNREADABLE" })

    const shown = async (): Promise<string> => (await lanePullRunnerVerb.run({ cwd: other, progress: () => undefined } as unknown as VerbContext, { dir: undefined, request: false, status: true })).message
    assert.match(await shown(), /the full check is owed for [0-9a-f]{10} \(alpha\)/u)

    // Owed: the release train stops and makes no tag, whatever a CI said.
    const train = release(other, base)
    const stopped = await train.run()
    assert.equal(stopped.state, "owed")
    assert.match(stopped.lines.join("\n"), /\(alpha\).*--full/u)
    assert.deepEqual(train.released, [])

    // The full gate of dev as it stands adds no file, runs the whole check and settles the debt; the release goes on.
    const settled = await gate({ full: true })
    assert.equal(settled.exitCode, 0, settled.message)
    assert.ok(runs().includes("whole check for refs/heads/alpha"), "the full gate ran")
    assert.ok(runs().includes("whole check for refs/heads/dev"), "and its landing took no pass")
    gitIn(other, "fetch", "-q", "origin")
    assert.deepEqual(await owedAt(other, "origin/dev"), [])
    assert.doesNotMatch(await shown(), /owed/u)
    assert.equal((await train.run()).state, "released")
    assert.equal(train.released.length, 1)
})

void test("either switch off runs the full gate as before, and the output says which one", async (t) => {
    for (const [computer, repository, named] of [[false, true, /settings\.yaml \(this computer\) is off/u], [true, false, /application-stacks\.yaml \(the repository\) is off/u]] as const) {
        const { said, gate, runs, root, origin } = scratch(t, { branch: "lane/x", commits: 1, computer, repository })
        assert.equal((await gate()).exitCode, 0)
        assert.ok(said.some((line) => line.startsWith("full gate: ") && named.test(line)), said.join("\n"))
        assert.deepEqual(runs().slice(0, 2), ["whole check for refs/heads/lane/x", "push HEAD:lane/x 0".replace("HEAD:", "")])
        assert.doesNotMatch(gitIn(origin, "log", "-1", "--format=%B", "dev"), /Full-check/u, "nothing owed, nothing to settle")
        assert.equal(switchesOff(root, "app").length, 1)
    }
})

void test("only dev takes such a landing, --full asks for the full gate, and a harness lane that changes a chart runs it", async (t) => {
    const { root } = scratch(t, { branch: "alpha", commits: 1, computer: true, repository: true })
    const given = { root, profile: "app", into: "dev", onto: "origin/dev", full: false } as const
    assert.equal(await fullGateReason(given), undefined)
    assert.match(await fullGateReason({ ...given, into: "dev2" }) ?? "", /only dev/u)
    assert.match(await fullGateReason({ ...given, full: true }) ?? "", /--full/u)
    mkdirSync(join(root, "contexts", "lane", "data"), { recursive: true })
    writeFileSync(join(root, "contexts", "lane", "data", "unchecked.yaml"), "ask: x?\ndata:\n  land:\n    unchecked: true\n")
    assert.equal(await fullGateReason({ ...given, profile: "harness" }), undefined)
    mkdirSync(join(root, "charts"))
    writeFileSync(join(root, "charts", "a.yaml"), "a: 1\n")
    gitIn(root, "add", ".")
    gitIn(root, "commit", "-q", "-m", "chart")
    assert.match(await fullGateReason({ ...given, profile: "harness" }) ?? "", /charts\//u)
})

void test("a settlement counts on the tree it judged alone, and one on another line of history settles nothing", async (t) => {
    const { root } = scratch(t, { branch: "lane/x", commits: 1, computer: true, repository: true })
    const commit = (message: string): string => {
        gitIn(root, "commit", "-q", "--allow-empty", "-m", message)
        return gitIn(root, "rev-parse", "HEAD")
    }
    const owed = commit("land\n\nLanded-lane: a 1234567\nLanded-lane: b 1234567\nFull-check: owed (land.unchecked of this computer and of the repository)")
    assert.deepEqual(await owedAt(root, "HEAD"), [{ sha: owed, lanes: ["b", "a"] }])
    commit(`copied\n\nFull-check: green ${"0".repeat(40)}`)
    await assert.rejects(assertNothingOwed(root, "HEAD", "a release"), { code: "LAND_CHECK_OWED" })
    const settled = commit(`land\n\nFull-check: green ${gitIn(root, "rev-parse", "HEAD^{tree}")}`)
    assert.deepEqual(await owedAt(root, settled), [])
    assert.equal((await owedAt(root, owed)).length, 1, "the owed commit itself is no release")
})
