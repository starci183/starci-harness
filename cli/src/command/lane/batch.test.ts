// `starci lane batch` (command/lane/batch.ts): refused while devSync.laneBatch.enabled is not true; on temp git repositories, a batch of three ready lanes
// with one bad lane lands the two good ones on dev with one merge commit each and one version step, and reports the bad one; and `lane gate` never
// reaches the batch code; when dev moves while a batch gates, the batch is rebuilt on it (a conflicting lane is dropped and named; the rest land); with
// --ungated, committed lanes that never passed their own gate are batched (a red one isolated and not landed), a dirty lane never. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { stringify } from "yaml"
import { captureTool } from "../../shared/exec.js"
import { captureGitSync } from "../../shared/git.js"
import type { VerbContext } from "../../shared/verb.js"
import { landPaths } from "../../shared/lane/lane-state.js"
import { realLandDeps } from "./land-direct.js"
import type { LandDeps } from "./land-direct.js"
import { owedAt } from "../../shared/lane/owed-check.js"
import { addBatchWorktree, landingGate, laneBatchVerb, readCandidates, runLaneBatch } from "./batch.js"
import type { BatchGate } from "./batch.js"
import { selectLanes } from "./batch-plan.js"
import type { LaneCandidate } from "./batch-plan.js"

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

/** A scratch state root whose settings.yaml is `settings` (none when undefined), restored after the test. */
const scratchState = (t: { after: (fn: () => void) => void }, settings: Record<string, unknown> | undefined): string => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-lane-batch-")))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(base, "state")
    for (const name of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"]) process.env[name] = "t"
    for (const name of ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"]) process.env[name] = "t@example.invalid"
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(base, { recursive: true, force: true })
    })
    mkdirSync(join(base, "state", ".config"), { recursive: true })
    if (settings !== undefined) writeFileSync(join(base, "state", ".config", "settings.yaml"), stringify({ schema: "starci/machines", ...settings }))
    return base
}

const contextAt = (cwd: string): VerbContext => ({ cwd, tree: "none", treeRoot: undefined, verbs: [], json: false, progress: () => undefined, call: () => () => Promise.reject(new Error("this spec calls no command")) })

const flags = { lanes: undefined, ungated: false, push: true, land: true, full: false, keep: false, into: undefined, prefix: undefined, wait: undefined, dir: undefined, profile: undefined }

void test("off by default: lane batch is refused LANE_BATCH_OFF naming the setting, with no settings file, without the key, and with enabled: false", async (t) => {
    for (const settings of [undefined, { devSync: { afterLand: true } }, { devSync: { laneBatch: { enabled: false, maxLanes: 3 } } }]) {
        const base = scratchState(t, settings)
        await assert.rejects(laneBatchVerb.run(contextAt(base), flags), (error: unknown) => {
            assert.equal((error as { code?: string }).code, "LANE_BATCH_OFF")
            assert.match((error as Error).message, /devSync\.laneBatch\.enabled: true/u)
            return true
        })
    }
})

void test("lane gate never reaches the batch code: no module gate.js imports, directly or through others, is a batch module", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const seen = new Set<string>()
    const visit = (file: string): void => {
        if (seen.has(file) || !existsSync(file)) return
        seen.add(file)
        for (const match of readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+\.js)"/gu)) visit(resolve(dirname(file), match[1] ?? ""))
    }
    visit(join(here, "gate.js"))
    assert.ok(seen.size > 10, `the import graph of gate.js was read (${String(seen.size)} modules)`)
    const batch = [...seen].filter((file) => /[\\/]lane[\\/]batch(?:-plan)?\.js$/u.test(file))
    assert.deepEqual(batch, [], "lane gate --push --land runs exactly as before: it cannot call the batch code")
})

/** Writes files and commits them in `cwd`. */
const commit = (cwd: string, files: Record<string, string>, message: string): void => {
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, path)), { recursive: true })
        writeFileSync(join(cwd, path), text)
    }
    gitIn(cwd, "add", ".")
    gitIn(cwd, "commit", "-q", "-m", message)
}

const manifest = (version: string): string => `${JSON.stringify({ name: "@t/x", version }, null, 2)}\n`

/**
 * A repository with a bare origin on dev, one lane worktree per entry of `lanes` (each pushed, as a green lane gate --push leaves it, except the lanes
 * `unpushed` names: committed only, as `lane batch --ungated` takes them), and land seams that log.
 */
const readyLanes = async (t: { after: (fn: () => void) => void }, lanes: Record<string, Record<string, string>>, unpushed: readonly string[] = []): Promise<{ readonly origin: string; readonly main: string; readonly dir: string; readonly start: string; readonly ordered: LaneCandidate[]; readonly log: string[]; readonly land: LandDeps }> => {
    const base = scratchState(t, undefined)
    const origin = join(base, "origin.git")
    gitIn(base, "init", "-q", "--bare", "-b", "dev", origin)
    const main = join(base, "main")
    gitIn(base, "clone", "-q", origin, main)
    gitIn(main, "switch", "-q", "-c", "dev")
    const root = gitIn(process.cwd(), "rev-parse", "--show-toplevel")
    mkdirSync(join(main, "packages", "x"), { recursive: true })
    copyFileSync(join(root, ".gitattributes"), join(main, ".gitattributes"))
    commit(main, { "packages/x/package.json": manifest("1.0.0"), "packages/x/CHANGELOG.md": "# Changelog\n\n## 1.0.0\n\n- first\n", "packages/x/index.js": "export {}\n" }, "start")
    gitIn(main, "push", "-q", "origin", "dev")
    writeFileSync(join(base, "state", ".config", "settings.yaml"), stringify({ schema: "starci/machines", devSync: { laneBatch: { enabled: true }, repos: { [main]: { checkout: join(base, "devcheckout"), afterLand: true } } } }))
    const dir = join(base, "lanes")
    for (const [lane, files] of Object.entries(lanes)) {
        gitIn(main, "worktree", "add", "-q", "-b", `lane/${lane}`, join(dir, lane), "origin/dev")
        commit(join(dir, lane), files, `lane ${lane}`)
        // What a green lane gate --push leaves: the lane branch on origin at the lane's HEAD.
        if (!unpushed.includes(lane)) gitIn(join(dir, lane), "push", "-q", "origin", `lane/${lane}`)
    }
    gitIn(main, "fetch", "-q", "origin")
    const start = gitIn(main, "rev-parse", "origin/dev")
    const { chosen } = selectLanes(await readCandidates(main, dir, "dev"), { max: 10, ungated: unpushed.length > 0 })
    const names = Object.keys(lanes)
    assert.deepEqual(chosen.map((lane) => lane.lane).toSorted((left, right) => left.localeCompare(right)), names.toSorted((left, right) => left.localeCompare(right)))
    const ordered = names.map((name) => chosen.find((lane) => lane.lane === name)).filter((lane) => lane !== undefined)
    const log: string[] = []
    const land: LandDeps = {
        recheck: () => Promise.resolve(undefined),
        push: (cwd, _profile, sha) => captureTool("git", ["push", "origin", `${sha}:refs/heads/dev`], cwd),
        publish: () => Promise.resolve({ published: [], failed: [] }),
        requestSync: (checkout) => {
            log.push(`sync ${checkout.endsWith("devcheckout") ? "devcheckout" : checkout}`)
            return Promise.resolve()
        },
        watchCi: (_root, _dir, _sha, landed) => {
            log.push(`watch ${landed.join(",")}`)
            return Promise.resolve()
        },
    }
    return { origin, main, dir, start, ordered, log, land }
}

/** The gate of the specs: red when the group's tree holds bad.txt, green otherwise. */
const badFileGate = (gated: string[]): BatchGate => (group) => {
    gated.push(group.branch)
    return Promise.resolve(existsSync(join(group.worktree, "bad.txt")) ? { verdict: "red", detail: "red: BAD" } : { verdict: "green", detail: "green" })
}

const settings = { enabled: true, maxLanes: 10 }

void test("a batch of three ready lanes, one of them bad: the two good lanes land on dev with one merge commit each and one version step, the bad one is reported and not landed", async (t) => {
    const changelog = (bullet: string): string => `# Changelog\n\n## 1.0.1\n\n- ${bullet}\n\n## 1.0.0\n\n- first\n`
    const { origin, main, dir, start, ordered, log, land } = await readyLanes(t, {
        a: { "a.txt": "a\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane a") },
        b: { "b.txt": "b\n", "packages/x/index.js": "export const b = 1\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane b") },
        c: { "bad.txt": "this lane fails its gate in any batch\n" },
    })
    const gated: string[] = []
    const said: string[] = []
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: (line) => { said.push(line) } }, {
        gate: badFileGate(gated),
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(gated.toSorted((left, right) => left.localeCompare(right)), ["batch-1", "batch-1-1", "batch-1-2"], "the whole batch, then its halves")
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a landed", "b landed", "c red"])
    assert.deepEqual(log, ["sync devcheckout", "watch a,b"])
    const dev = gitIn(origin, "rev-parse", "dev")
    const merges = gitIn(origin, "rev-list", "--merges", `${start}..dev`).split("\n").filter((sha) => sha !== "")
    assert.equal(merges.length, 2, "one merge commit per landed lane, never squashed")
    for (const name of ["a", "b"]) {
        const lane = ordered.find((each) => each.lane === name)
        const own = merges.find((sha) => gitIn(origin, "rev-parse", `${sha}^2`) === lane?.head)
        assert.ok(own !== undefined, `lane ${name} has its own merge commit, revertible with git revert -m 1`)
        assert.match(gitIn(origin, "log", "-1", "--format=%B", own), new RegExp(`Landed-lane: ${name} [0-9a-f]{40}`, "u"))
        const status = JSON.parse(readFileSync(join(landPaths(dir).status, `${name}.json`), "utf8")) as { state: string; sha: string; laneSha: string; changes: { files: { file: string }[] } }
        assert.deepEqual([status.state, status.sha, status.laneSha], ["landed", own, lane?.head])
        assert.deepEqual(status.changes.files.map(({ file }) => file).filter((file) => file.endsWith(".txt")), [`${name}.txt`], "each lane's status lists what that lane changed, not the batch")
        assert.ok(said.some((line) => line.startsWith(`${name}: `) && line.endsWith(`${name}.txt`)), "and the batch says it")
    }
    assert.equal(captureGitSync(["merge-base", "--is-ancestor", ordered[2]?.head ?? "", dev], origin).exitCode, 1, "the bad lane is not on dev")
    assert.equal(existsSync(join(landPaths(dir).status, "c.json")), false)
    const shown = (path: string): string => gitIn(origin, "show", `dev:${path}`)
    assert.equal((JSON.parse(shown("packages/x/package.json")) as { version: string }).version, "1.0.1", "one version step for the batch")
    const notes = shown("packages/x/CHANGELOG.md")
    assert.equal(notes.match(/^## 1\.0\.1$/gmu)?.length, 1, `one section for the batch version:\n${notes}`)
    assert.ok(notes.includes("- lane a") && notes.includes("- lane b"), "both lanes' entries kept")
    assert.deepEqual(data.bumps, [{ branch: "batch-1-1", bumps: [{ dir: "packages/x", name: "@t/x", from: "1.0.0", to: "1.0.1", merged: "1.0.1" }] }])
    assert.equal(gitIn(main, "worktree", "list").includes("_batch-1"), false, "the batch worktrees are removed")
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("a red batch of five lanes that halves twice removes each sub-batch worktree once it is done: a red group right after its gate, a landed group right after its landing, never more than three at once", async (t) => {
    const { main, dir, start, ordered, log, land } = await readyLanes(t, { a: { "a.txt": "a\n" }, b: { "b.txt": "b\n" }, c: { "c.txt": "c\n" }, d: { "d.txt": "d\n" }, e: { "bad.txt": "this lane fails its gate in any batch\n" } })
    const gated: string[] = []
    const live = new Set<string>()
    let most = 0
    const name = (worktree: string): string => worktree.slice(join(dir, "_").length)
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: async (group) => {
            const verdict = await badFileGate(gated)(group)
            log.push(`gate ${group.branch} ${verdict.verdict}`)
            return verdict
        },
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
        worktrees: {
            add: async (branch) => {
                const worktree = await addBatchWorktree(main, dir, branch, start)
                live.add(worktree)
                most = Math.max(most, live.size)
                log.push(`add ${branch}`)
                return worktree
            },
            remove: async (worktree) => {
                const run = await captureTool("git", ["worktree", "remove", "--force", worktree], main)
                live.delete(worktree)
                log.push(`remove ${name(worktree)}`)
                return { removed: run.exitCode === 0, detail: run.stderr }
            },
        },
    })
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}${lane.batch === undefined ? "" : ` ${lane.batch}`}`), ["a landed batch-1-1", "b landed batch-1-1", "c landed batch-1-1", "d landed batch-1-2-1", "e red batch-1"])
    const at = (event: string): number => {
        const index = log.indexOf(event)
        assert.notEqual(index, -1, `${event} happened:\n${log.join("\n")}`)
        return index
    }
    const branches = ["batch-1", "batch-1-1", "batch-1-2", "batch-1-2-1", "batch-1-2-2"]
    for (const branch of branches) assert.equal(log.filter((event) => event === `remove ${branch}`).length, 1, `${branch} removed once`)
    for (const red of ["batch-1", "batch-1-2", "batch-1-2-2"]) {
        assert.ok(at(`gate ${red} red`) < at(`remove ${red}`) && at(`remove ${red}`) < at("watch a,b,c"), `${red} is removed after its red gate, before any group lands:\n${log.join("\n")}`)
    }
    assert.ok(at("remove batch-1") < at("add batch-1-1") && at("remove batch-1-2") < at("add batch-1-2-1"), "a red parent is gone before its halves are made")
    assert.ok(at("watch a,b,c") < at("remove batch-1-1") && at("remove batch-1-1") < at("watch d"), "the first green group is removed once it landed, while the second is still to land")
    assert.ok(at("watch d") < at("remove batch-1-2-1"), "the second green group is removed once it landed")
    assert.equal(most, 3, `at most three batch worktrees at once, not one per group (${String(branches.length)}):\n${log.join("\n")}`)
    assert.equal(live.size, 0, "nothing is left for the final sweep")
    assert.equal(gitIn(main, "worktree", "list").includes("_batch-1"), false)
})

void test("a batch adds and removes its worktrees one at a time: git fails on a worktree another git is still adding", async (t) => {
    const { main, dir, start, ordered, land } = await readyLanes(t, {
        a: { "a.txt": "a\n" },
        b: { "b.txt": "b\n" },
        c: { "bad.txt": "this lane fails its gate in any batch\n" },
        d: { "d.txt": "d\n" },
    }, ["a", "b", "c", "d"])
    let running = 0
    let most = 0
    const events: string[] = []
    const alone = async <T>(event: string, work: () => Promise<T>): Promise<T> => {
        running += 1
        most = Math.max(most, running)
        events.push(event)
        try {
            // Long enough for the other half to ask for its worktree meanwhile.
            await new Promise((resolve) => setTimeout(resolve, 50))
            return await work()
        } finally {
            running -= 1
        }
    }
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: badFileGate([]),
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
        worktrees: {
            add: (branch) => alone(`add ${branch}`, () => addBatchWorktree(main, dir, branch, start)),
            remove: (worktree) => alone("remove", async () => {
                const run = await captureTool("git", ["worktree", "remove", "--force", worktree], main)
                return { removed: run.exitCode === 0, detail: run.stderr }
            }),
        },
    })
    assert.ok(events.includes("add batch-1-1") && events.includes("add batch-1-2"), "the red batch was halved")
    assert.equal(most, 1, `never two at once:\n${events.join("\n")}`)
    assert.deepEqual(data.lanes.filter((lane) => lane.outcome === "red").map((lane) => lane.lane), ["c"])
})

/** Commits `files` on dev in the main checkout, pushes them, and fetches, as another landing does while a batch gates: origin/dev moves under it. */
const moveDev = (main: string, files: Record<string, string>, message: string): string => {
    commit(main, files, message)
    gitIn(main, "push", "-q", "origin", "dev")
    gitIn(main, "fetch", "-q", "origin")
    return gitIn(main, "rev-parse", "HEAD")
}

void test("dev moves while the batch gates (taking the batch's version) and again during the re-check: the batch is rebuilt on the new dev, re-checked, and lands with one merge commit per lane and a fresh version step", async (t) => {
    const changelog = (bullet: string): string => `# Changelog\n\n## 1.0.1\n\n- ${bullet}\n\n## 1.0.0\n\n- first\n`
    const { origin, main, dir, start, ordered, land } = await readyLanes(t, {
        a: { "a.txt": "a\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane a") },
        b: { "b.txt": "b\n" },
    })
    let moved: string | undefined
    let movedAgain: string | undefined
    const rechecks: string[] = []
    const pushes: string[] = []
    const said: string[] = []
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: (line) => said.push(line) }, {
        gate: (group) => {
            // Another landing takes dev's next version while the batch gates; the fetch leaves origin/dev past what the gate merged.
            moved ??= moveDev(main, { "dev.txt": "dev\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("dev's own") }, `dev moved under ${group.branch}`)
            return Promise.resolve({ verdict: "green", detail: "green" })
        },
        land: {
            ...land,
            recheck: (root) => {
                rechecks.push(gitIn(root, "rev-parse", "HEAD"))
                // Dev moves once more while the re-check runs, so the first push is refused as no fast-forward.
                movedAgain ??= moveDev(main, { "dev2.txt": "dev2\n" }, "dev moved during the re-check")
                return Promise.resolve(undefined)
            },
            push: async (cwd, profile, sha, into, unchecked) => {
                const run = await land.push(cwd, profile, sha, into, unchecked)
                pushes.push(run.exitCode === 0 ? "ok" : "refused")
                return run
            },
        },
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a landed", "b landed"], said.join("\n"))
    assert.deepEqual(pushes, ["refused", "ok"], "the push dev refused is rebuilt and tried again")
    assert.equal(rechecks.length, 2, "the fast re-check of a lane landing runs on each rebuilt tree")
    const dev = gitIn(origin, "rev-parse", "dev")
    assert.equal(captureGitSync(["merge-base", "--is-ancestor", movedAgain ?? "", dev], origin).exitCode, 0, "the newest dev is the batch's parent")
    const merges = gitIn(origin, "rev-list", "--merges", "--reverse", `${movedAgain ?? ""}..dev`).split("\n").filter((sha) => sha !== "")
    assert.equal(merges.length, 2, "one merge commit per lane")
    assert.equal(gitIn(origin, "rev-parse", `${merges[0] ?? ""}^1`), movedAgain, "the first lane merge sits directly on the newest dev")
    for (const name of ["a", "b"]) {
        const lane = ordered.find((each) => each.lane === name)
        const own = merges.find((sha) => gitIn(origin, "rev-parse", `${sha}^2`) === lane?.head)
        assert.ok(own !== undefined, `lane ${name} has its own merge commit`)
        assert.match(gitIn(origin, "log", "-1", "--format=%B", own), new RegExp(`Landed-lane: ${name} [0-9a-f]{40}`, "u"))
        const status = JSON.parse(readFileSync(join(landPaths(dir).status, `${name}.json`), "utf8")) as { sha: string }
        assert.equal(status.sha, own, "the status names the merge commit that landed")
    }
    assert.equal((JSON.parse(gitIn(origin, "show", "dev:packages/x/package.json")) as { version: string }).version, "1.0.2", "one step above the version dev took meanwhile, never the same 1.0.1")
    assert.equal(gitIn(origin, "show", "dev:packages/x/CHANGELOG.md").match(/^## 1\.0\.2$/gmu)?.length, 1)
    assert.deepEqual(data.bumps, [{ branch: "batch-1", bumps: [{ dir: "packages/x", name: "@t/x", from: "1.0.1", to: "1.0.2", merged: "1.0.1" }] }])
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("dev moves while the batch gates with a change that conflicts with every lane: the green batch is not landed and the refusal names each lane", async (t) => {
    const { origin, main, dir, start, ordered, land } = await readyLanes(t, { a: { "a.txt": "a\n" }, b: { "b.txt": "b\n" } })
    let moved: string | undefined
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: () => {
            moved ??= moveDev(main, { "a.txt": "dev's own a\n", "b.txt": "dev's own b\n" }, "dev moved with a conflicting a.txt and b.txt")
            return Promise.resolve({ verdict: "green", detail: "green" })
        },
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a not-landed", "b not-landed"])
    for (const lane of data.lanes) {
        assert.match(lane.detail ?? "", /^LANE_LAND_CONFLICT: /u)
        assert.match(lane.detail ?? "", /lane a \(conflicts in a\.txt\); lane b \(conflicts in b\.txt\)/u, "the refusal names each lane and its file")
        assert.match(lane.detail ?? "", /was green but nothing landed/u, "the green verdict is said, never dropped in silence")
    }
    assert.equal(gitIn(origin, "rev-parse", "dev"), moved, "nothing landed")
    assert.equal(existsSync(join(landPaths(dir).status, "a.json")), false)
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("dev moves while the batch gates with a change that conflicts with one lane of three: that lane is dropped and reported LANE_LAND_CONFLICT with its file, the other two land on the new dev with their trailers and one version step", async (t) => {
    const changelog = (bullet: string): string => `# Changelog\n\n## 1.0.1\n\n- ${bullet}\n\n## 1.0.0\n\n- first\n`
    const { origin, main, dir, start, ordered, log, land } = await readyLanes(t, {
        a: { "a.txt": "a\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane a") },
        b: { "b.txt": "b\n" },
        c: { "c.txt": "c\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane c") },
    })
    let moved: string | undefined
    const rechecks: string[] = []
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: () => {
            moved ??= moveDev(main, { "b.txt": "dev's own b\n" }, "dev moved with a conflicting b.txt")
            return Promise.resolve({ verdict: "green", detail: "green" })
        },
        land: {
            ...land,
            recheck: (root) => {
                rechecks.push(gitIn(root, "rev-parse", "HEAD"))
                return Promise.resolve(undefined)
            },
        },
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a landed", "b conflict", "c landed"])
    const b = data.lanes.find((lane) => lane.lane === "b")
    assert.match(b?.detail ?? "", /^LANE_LAND_CONFLICT: /u)
    assert.match(b?.detail ?? "", /lane b \(conflicts in b\.txt\)/u, "the report names the lane and its file")
    assert.deepEqual(b?.files, ["b.txt"])
    assert.equal(rechecks.length, 1, "the rebuilt tree gets the fast re-check of a lane landing")
    assert.deepEqual(log, ["sync devcheckout", "watch a,c"])
    const dev = gitIn(origin, "rev-parse", "dev")
    assert.equal(rechecks[0], dev, "the re-checked tree is the one pushed")
    const merges = gitIn(origin, "rev-list", "--merges", "--reverse", `${moved ?? ""}..dev`).split("\n").filter((sha) => sha !== "")
    assert.equal(merges.length, 2, "one merge commit per landed lane")
    assert.equal(gitIn(origin, "rev-parse", `${merges[0] ?? ""}^1`), moved, "the first lane merge sits directly on the new dev")
    for (const name of ["a", "c"]) {
        const lane = ordered.find((each) => each.lane === name)
        const own = merges.find((sha) => gitIn(origin, "rev-parse", `${sha}^2`) === lane?.head)
        assert.ok(own !== undefined, `lane ${name} has its own merge commit`)
        assert.match(gitIn(origin, "log", "-1", "--format=%B", own), new RegExp(`Landed-lane: ${name} [0-9a-f]{40}`, "u"))
        const status = JSON.parse(readFileSync(join(landPaths(dir).status, `${name}.json`), "utf8")) as { state: string; sha: string }
        assert.deepEqual([status.state, status.sha], ["landed", own])
    }
    assert.equal(captureGitSync(["merge-base", "--is-ancestor", ordered[1]?.head ?? "", dev], origin).exitCode, 1, "lane b is not on dev")
    assert.equal(gitIn(origin, "show", "dev:b.txt"), "dev's own b", "dev keeps its own b.txt")
    assert.equal(existsSync(join(landPaths(dir).status, "b.json")), false)
    assert.equal((JSON.parse(gitIn(origin, "show", "dev:packages/x/package.json")) as { version: string }).version, "1.0.1", "the version step happens once: one step above dev, not one per rebuild or per lane")
    const notes = gitIn(origin, "show", "dev:packages/x/CHANGELOG.md")
    assert.equal(notes.match(/^## 1\.0\.1$/gmu)?.length, 1, `one section for the batch version:\n${notes}`)
    assert.equal(/^## 1\.0\.2$/mu.test(notes), false, "no second step")
    assert.ok(notes.includes("- lane a") && notes.includes("- lane c"), "both landed lanes' entries kept")
    assert.deepEqual(data.bumps, [{ branch: "batch-1", bumps: [{ dir: "packages/x", name: "@t/x", from: "1.0.0", to: "1.0.1", merged: "1.0.1" }] }])
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("--ungated: a committed lane that never passed lane gate --push is skipped without the flag (the reason names --ungated) and collected with it", async (t) => {
    const { main, dir, ordered } = await readyLanes(t, { a: { "a.txt": "a\n" } }, ["a"])
    assert.equal(ordered[0]?.pushed, undefined, "origin has no lane/a")
    const without = selectLanes(await readCandidates(main, dir, "dev"), { max: 10 })
    assert.deepEqual(without.chosen, [])
    assert.match(without.skipped.find((skip) => skip.lane === "a")?.reason ?? "", /has not passed lane gate --push \(lane batch --ungated takes it\)/u)
    const run = await laneBatchVerb.run(contextAt(main), { ...flags, dir })
    assert.equal(run.data.lanes.length, 0, "the verb without --ungated batches nothing")
    assert.match(run.message, /no lane is ready to land \(1 skipped\)\n {2}a: .*lane batch --ungated takes it/u)
    const withFlag = selectLanes(await readCandidates(main, dir, "dev"), { max: 10, ungated: true })
    assert.deepEqual(withFlag.chosen.map((lane) => [lane.lane, lane.head]), [["a", gitIn(join(dir, "a"), "rev-parse", "HEAD")]], "collected at its local HEAD")
    assert.deepEqual(withFlag.skipped, [])
})

void test("--ungated: three unpushed lanes, one red: the batch halves, the two green lanes land with their Landed-lane trailers and one version step, the red lane is not landed and its branch is untouched", async (t) => {
    const changelog = (bullet: string): string => `# Changelog\n\n## 1.0.1\n\n- ${bullet}\n\n## 1.0.0\n\n- first\n`
    const { origin, main, dir, start, ordered, log, land } = await readyLanes(t, {
        a: { "a.txt": "a\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane a") },
        b: { "b.txt": "b\n", "packages/x/package.json": manifest("1.0.1"), "packages/x/CHANGELOG.md": changelog("lane b") },
        c: { "bad.txt": "this lane fails its gate in any batch\n" },
    }, ["a", "b", "c"])
    assert.deepEqual(ordered.map((lane) => lane.pushed), [undefined, undefined, undefined], "no lane passed its own gate")
    const redBefore = gitIn(main, "rev-parse", "lane/c")
    const gated: string[] = []
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: badFileGate(gated),
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(gated.toSorted((left, right) => left.localeCompare(right)), ["batch-1", "batch-1-1", "batch-1-2"], "the whole batch, then its halves")
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a landed", "b landed", "c red"])
    assert.equal(data.lanes.find((lane) => lane.lane === "c")?.detail, "red: BAD", "the red lane carries the failing group's findings")
    assert.deepEqual(log, ["sync devcheckout", "watch a,b"])
    const dev = gitIn(origin, "rev-parse", "dev")
    const merges = gitIn(origin, "rev-list", "--merges", `${start}..dev`).split("\n").filter((sha) => sha !== "")
    assert.equal(merges.length, 2, "one merge commit per landed lane")
    for (const name of ["a", "b"]) {
        const lane = ordered.find((each) => each.lane === name)
        const own = merges.find((sha) => gitIn(origin, "rev-parse", `${sha}^2`) === lane?.head)
        assert.ok(own !== undefined, `lane ${name}'s local HEAD is merged`)
        assert.match(gitIn(origin, "log", "-1", "--format=%B", own), new RegExp(`Landed-lane: ${name} [0-9a-f]{40}`, "u"))
        const status = JSON.parse(readFileSync(join(landPaths(dir).status, `${name}.json`), "utf8")) as { state: string; sha: string; laneSha: string }
        assert.deepEqual([status.state, status.sha, status.laneSha], ["landed", own, lane?.head], "marked landed as a gated lane is")
    }
    assert.equal((JSON.parse(gitIn(origin, "show", "dev:packages/x/package.json")) as { version: string }).version, "1.0.1", "one version step for the batch")
    assert.equal(gitIn(origin, "show", "dev:packages/x/CHANGELOG.md").match(/^## 1\.0\.1$/gmu)?.length, 1)
    assert.notEqual(captureGitSync(["cat-file", "-e", `${ordered[2]?.head ?? ""}^{commit}`], origin).exitCode, 0, `the red lane's commit never reached origin, so not dev ${dev.slice(0, 10)}`)
    assert.equal(existsSync(join(landPaths(dir).status, "c.json")), false)
    assert.equal(gitIn(main, "rev-parse", "lane/c"), redBefore, "the red lane's branch is untouched")
    assert.equal(gitIn(join(dir, "c"), "status", "--porcelain"), "", "and its worktree clean")
    assert.equal(gitIn(origin, "branch", "--list", "lane/c"), "", "and never pushed")
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("--ungated never collects a lane with an uncommitted tracked change", async (t) => {
    const { main, dir } = await readyLanes(t, { a: { "a.txt": "a\n" }, b: { "b.txt": "b\n" } }, ["a", "b"])
    writeFileSync(join(dir, "b", "b.txt"), "b, edited and not committed\n")
    const { chosen, skipped } = selectLanes(await readCandidates(main, dir, "dev"), { max: 10, ungated: true })
    assert.deepEqual(chosen.map((lane) => lane.lane), ["a"])
    assert.deepEqual(skipped, [{ lane: "b", reason: "tracked changes are not committed" }])
    assert.deepEqual(selectLanes(await readCandidates(main, dir, "dev"), { only: ["b"], max: 10, ungated: true }).chosen, [], "not even when --lanes names it")
})

void test("a batch whose tree installs from the local registry lands with one commit on top that says [skip ci]; the lanes keep their own merge commits", async (t) => {
    const lock = `${JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/@starci/hfs": { version: "6.2.2", resolved: "http://127.0.0.1:4873/@starci/hfs/-/hfs-6.2.2.tgz" } } }, null, 2)}\n`
    const { origin, main, dir, start, ordered, land } = await readyLanes(t, { a: { "a.txt": "a\n" }, b: { "package-lock.json": lock } })
    const data = await runLaneBatch({ main, dir, into: "dev", base: start, name: "batch-1", lanes: ordered, profile: "app", push: true, land: true, full: false, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: badFileGate([]),
        land,
        cleanup: () => Promise.resolve({ removed: false, line: "kept: --keep given" }),
    })
    assert.deepEqual(data.lanes.map((lane) => `${lane.lane} ${lane.outcome}`), ["a landed", "b landed"])
    assert.match(gitIn(origin, "log", "-1", "--format=%B", "dev"), /^batch-1: no CI\n\n\[skip ci\] package-lock\.json: /u)
    assert.equal(gitIn(origin, "rev-parse", "dev^{tree}"), gitIn(origin, "rev-parse", "dev^^{tree}"), "it changes no file")
    assert.equal(gitIn(origin, "rev-list", "--merges", "--count", `${start}..dev`), "2")
})

void test("a switch on: a batch lands with no gate and no git hook, one commit on top owes the full check of its lanes; the next batch gates in full when asked, and settles it", async (t) => {
    const { origin, main, dir, start, ordered, land } = await readyLanes(t, { a: { "packages/x/index.js": "export const a: number = \"no number\"\n" }, b: { "b.txt": "b\n" }, c: { "c.txt": "c\n" } }, ["a", "b", "c"])
    const file = join(process.env.STARCI_LOCAL_ROOT ?? "", ".config", "settings.yaml")
    writeFileSync(file, `${readFileSync(file, "utf8")}land:\n  unchecked: true\n`)
    const hooks = ["pre-commit", "pre-merge-commit", "commit-msg", "pre-push"].map((name) => join(main, ".git", "hooks", name))
    for (const hook of hooks) writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 })
    const ran: string[] = []
    const pushes: boolean[] = []
    const run = (name: string, base: string, lanes: readonly LaneCandidate[], full: boolean) => runLaneBatch({ main, dir, into: "dev", base, name, lanes, profile: "app", push: true, land: true, full, keep: true, settings, skipped: [], say: () => undefined }, {
        gate: landingGate({ into: "dev", profile: "app", full, say: () => undefined }, (group) => { ran.push(`full ${group.branch}`); return Promise.resolve({ verdict: "green", detail: "green" }) }),
        // A checked landing of an app pushes through its own CLI, which this fixture has none of: the stub pushes in its place.
        land: { ...land, push: (cwd, profile, sha, into, unchecked) => { pushes.push(unchecked); return unchecked ? realLandDeps.push(cwd, profile, sha, into, unchecked) : land.push(cwd, profile, sha, into, unchecked) } },
        cleanup: () => Promise.resolve({ removed: false, line: "kept" }),
    })
    const owing = await run("batch-1", start, ordered.slice(0, 2), false)
    assert.deepEqual(ran, [], "no gate at all")
    assert.deepEqual(owing.lanes.map((lane) => [lane.lane, lane.outcome, lane.detail]), [["a", "landed", "landed unchecked, full check owed"], ["b", "landed", "landed unchecked, full check owed"]])
    const dev = gitIn(origin, "rev-parse", "dev")
    assert.deepEqual(await owedAt(origin, "dev"), [{ sha: dev, lanes: ["b", "a"] }])
    assert.equal(gitIn(origin, "rev-parse", "dev^{tree}"), gitIn(origin, "rev-parse", "dev^^{tree}"), "the commit that owes changes no file; the merges stay as they were")

    for (const hook of hooks) rmSync(hook)
    gitIn(main, "fetch", "-q", "origin")
    await run("batch-2", dev, ordered.slice(2), true)
    assert.deepEqual(ran, ["full batch-2"])
    assert.deepEqual(pushes, [true, false])
    assert.deepEqual(await owedAt(origin, "dev"), [], "its full gate judged a tree that holds the debt")
})
