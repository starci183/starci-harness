// `lane gate --push --land`: a gated lane lands on dev itself under the dev lock: the newest origin/dev merged in, a fast re-check only when dev moved past
// the gate's merge, ONE squashed commit on dev (its message and Landed-lane trailer) pushed without force, the lane's status landed and its dev checkout
// marked for the debounced sync; a conflict stops with its files and lands nothing. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { stringify } from "yaml"
import { captureTool } from "../../shared/exec.js"
import { captureGitSync } from "../../shared/git.js"
import { landPaths } from "../../shared/lane/lane-state.js"
import type { ChangeList } from "../../shared/change-list.js"
import { changesBetween, landLane } from "./land-direct.js"
import type { LandDeps } from "./land-direct.js"

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

/** A bare origin with dev, a lane clone on lane/feature with one commit, a second clone that pushes to dev, a lanes folder and this machine's settings. */
const scratch = (t: { after: (fn: () => void) => void }): { readonly lane: string; readonly pusher: string; readonly dir: string; readonly origin: string } => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-land-direct-")))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(base, "state")
    // The merge and the squash commit as a fixed author, whatever this machine's git identity.
    for (const name of ["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"]) process.env[name] = "t"
    for (const name of ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"]) process.env[name] = "t@example.invalid"
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(base, { recursive: true, force: true })
    })
    const origin = join(base, "origin.git")
    gitIn(base, "init", "-q", "--bare", "-b", "dev", origin)
    const pusher = join(base, "pusher")
    gitIn(base, "clone", "-q", origin, pusher)
    gitIn(pusher, "switch", "-q", "-c", "dev")
    writeFileSync(join(pusher, "a.txt"), "one\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "start")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const lane = join(base, "lane")
    gitIn(base, "clone", "-q", "-b", "dev", origin, lane)
    gitIn(lane, "switch", "-q", "-c", "lane/feature")
    mkdirSync(join(lane, "db", "migrations"), { recursive: true })
    writeFileSync(join(lane, "db", "migrations", "001.sql"), "select 1;\n")
    writeFileSync(join(lane, "b.txt"), "lane\n")
    gitIn(lane, "add", ".")
    gitIn(lane, "commit", "-q", "-m", "feature")
    const dir = join(base, "lanes")
    mkdirSync(join(base, "state", ".config"), { recursive: true })
    writeFileSync(join(base, "state", ".config", "settings.yaml"), stringify({ schema: "starci/machines", devSync: { repos: { [lane]: { checkout: join(base, "devcheckout"), afterLand: true } } } }))
    return { lane, pusher, dir, origin }
}

const fakeDeps = (log: string[], red?: string): LandDeps => ({
    recheck: () => {
        log.push("recheck")
        return Promise.resolve(red)
    },
    push: (root, _profile, sha) => {
        log.push("push")
        return captureTool("git", ["push", "origin", `${sha}:refs/heads/dev`], root)
    },
    publish: () => Promise.resolve({ published: [], failed: [] }),
    requestSync: (checkout, reason) => {
        log.push(`sync ${checkout.endsWith("devcheckout") ? "devcheckout" : checkout}: ${reason.split(" ")[0] ?? ""}`)
        return Promise.resolve()
    },
    watchCi: (_root, _dir, sha, lanes) => {
        log.push(`watch ${lanes.join(",")} ${sha.length === 40 ? "sha" : sha}`)
        return Promise.resolve()
    },
})

void test("a lane whose gate merged the dev that still stands lands as ONE squashed commit on dev, with no re-check, and marks its dev checkout", async (t) => {
    const { lane, dir, origin } = scratch(t)
    const gated = gitIn(lane, "rev-parse", "origin/dev")
    const log: string[] = []
    const changes = await changesBetween(lane, gated, "HEAD", "app")
    const done = await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, changes, say: () => undefined }, fakeDeps(log))
    assert.deepEqual(log, ["push", "sync devcheckout: feature", "watch feature sha"], "the landed sha's CI is watched once the landing stands")
    assert.equal(done.rechecked, false)
    const dev = gitIn(origin, "rev-parse", "dev")
    assert.equal(dev, done.sha)
    assert.equal(gitIn(origin, "rev-parse", "dev^"), gated, "one commit on top of the dev it landed on")
    assert.equal(gitIn(origin, "rev-list", "--count", `${gated}..dev`), "1")
    const message = gitIn(origin, "log", "-1", "--format=%B", "dev")
    assert.match(message, /land lane feature onto dev/u)
    assert.match(message, /Landed-lane: feature [0-9a-f]{40}/u)
    assert.deepEqual(done.migrations, ["db/migrations/001.sql"])
    const status = JSON.parse(readFileSync(join(landPaths(dir).status, "feature.json"), "utf8")) as { state: string; sha: string; changes: ChangeList }
    assert.equal(status.state, "landed")
    assert.equal(status.sha, done.sha)
    assert.deepEqual(status.changes.files.map(({ file }) => file), ["b.txt", "db/migrations/001.sql"], "whoever reviews it finds the whole list there")
    assert.equal(existsSync(landPaths(dir).devLock), false, "the dev lock is released")
})

void test("what a lane changes is read the same under any git settings of its user, a move as one file; what git cannot tell is null and stops nothing", async (t) => {
    const { lane } = scratch(t)
    gitIn(lane, "mv", "a.txt", "c.txt")
    gitIn(lane, "commit", "-q", "-m", "move")
    for (const [key, value] of [["diff.noprefix", "true"], ["color.ui", "always"], ["diff.renames", "false"]] as const) gitIn(lane, "config", key, value)
    const changes = await changesBetween(lane, "origin/dev", "HEAD", "app")
    assert.deepEqual(changes?.files.map(({ file }) => file), ["b.txt", "c.txt", "db/migrations/001.sql"])
    assert.equal(await changesBetween(lane, "no-such-commit", "HEAD", "app"), null)
})

void test("the CI watcher of a landing starts in the main checkout, never in the lane's worktree, which the cleanup removes right after; the lane's sha is reported", async (t) => {
    const { lane, dir } = scratch(t)
    const tree = join(dir, "lane-worktree")
    gitIn(lane, "worktree", "add", "-q", "-b", "lane/wt", tree)
    const gated = gitIn(tree, "rev-parse", "origin/dev")
    const seen: string[] = []
    const done = await landLane({ root: tree, lane: "wt", branch: "lane/wt", profile: "app", dir, gatedBase: gated, say: () => undefined }, { ...fakeDeps([]), watchCi: (root) => {
        seen.push(root)
        return Promise.resolve()
    } })
    assert.equal(seen.length, 1)
    assert.equal(realpathSync(String(seen[0])), realpathSync(lane))
    assert.equal(done.laneSha, gitIn(tree, "rev-parse", "HEAD"))
})

void test("dev that moved since the gate is merged in and re-checked; a red re-check lands nothing and releases the lock", async (t) => {
    const { lane, pusher, dir, origin } = scratch(t)
    const gated = gitIn(lane, "rev-parse", "origin/dev")
    writeFileSync(join(pusher, "c.txt"), "other lane\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "another landing")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const moved = gitIn(origin, "rev-parse", "dev")
    const log: string[] = []
    await assert.rejects(landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, say: () => undefined }, fakeDeps(log, "npm run typecheck exited 2")), (error: { code?: string }) => error.code === "LANE_LAND_RED")
    assert.deepEqual(log, ["recheck"])
    assert.equal(gitIn(origin, "rev-parse", "dev"), moved, "nothing landed")
    assert.equal(existsSync(landPaths(dir).devLock), false)
    const green: string[] = []
    const done = await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, say: () => undefined }, fakeDeps(green))
    assert.deepEqual(green.slice(0, 2), ["recheck", "push"])
    assert.equal(gitIn(origin, "rev-parse", "dev^"), moved)
    assert.ok(done.rechecked)
})

void test("a conflict with the newest dev stops with its files, lands nothing and leaves the lane clean", async (t) => {
    const { lane, pusher, dir, origin } = scratch(t)
    writeFileSync(join(pusher, "b.txt"), "dev's own b\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "b on dev")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const dev = gitIn(origin, "rev-parse", "dev")
    await assert.rejects(landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: undefined, say: () => undefined }, fakeDeps([])), (error: { code?: string; message?: string }) => error.code === "LANE_LAND_CONFLICT" && (error.message ?? "").includes("b.txt"))
    assert.equal(gitIn(origin, "rev-parse", "dev"), dev)
    assert.equal(gitIn(lane, "status", "--porcelain"), "")
    assert.equal(existsSync(landPaths(dir).devLock), false)
})

void test("the check cache records the gate's push left uncommitted are committed with the lane before the merge, so a dev that moved lands instead of refusing", async (t) => {
    const { lane, pusher, dir, origin } = scratch(t)
    // The app's committed cache (contexts/lane/cache/what.yaml), merged as a union the way the managed .gitattributes marks it.
    const record = join(".starcistacks", "cache", "check", "types", "be.jsonl")
    mkdirSync(join(pusher, ".starcistacks", "cache", "check", "types"), { recursive: true })
    writeFileSync(join(pusher, ".gitattributes"), ".starcistacks/cache/** text eol=lf merge=union\n")
    writeFileSync(join(pusher, record), "{\"key\":\"base\"}\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "cache on dev")
    gitIn(pusher, "push", "-q", "origin", "dev")
    gitIn(lane, "fetch", "-q", "origin")
    gitIn(lane, "merge", "-q", "--no-edit", "origin/dev")
    const gated = gitIn(lane, "rev-parse", "origin/dev")
    // The pre-push hook of the gate's push wrote a record into the lane's tree after its last commit.
    writeFileSync(join(lane, record), "{\"key\":\"base\"}\n{\"key\":\"lane\"}\n")
    // Another landing moved dev and rewrote the same record file.
    writeFileSync(join(pusher, record), "{\"key\":\"base\"}\n{\"key\":\"other\"}\n")
    gitIn(pusher, "commit", "-q", "-am", "another landing")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const done = await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, say: () => undefined }, fakeDeps([]))
    assert.ok(done.rechecked)
    assert.equal(gitIn(origin, "rev-parse", "dev"), done.sha)
    const landed = gitIn(origin, "show", "dev:.starcistacks/cache/check/types/be.jsonl")
    assert.match(landed, /"lane"/u, "the lane's record lands with its code")
    assert.match(landed, /"other"/u, "dev's record is kept by the union merge")
    assert.equal(gitIn(lane, "status", "--porcelain"), "")
    assert.match(gitIn(lane, "log", "--format=%s", "-3"), /chore\(cache\): check records \(lane gate\)/u)
})

void test("a lane whose repository lands into an integration branch lands there under that branch's own lock, and marks no lane pull", async (t) => {
    const { lane, pusher, dir, origin } = scratch(t)
    gitIn(pusher, "push", "-q", "origin", "dev:dev2")
    gitIn(lane, "fetch", "-q", "origin")
    const dev = gitIn(origin, "rev-parse", "dev")
    const gated = gitIn(lane, "rev-parse", "origin/dev2")
    const log: string[] = []
    const said: string[] = []
    const done = await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, into: "dev2", say: (line) => said.push(line) }, {
        ...fakeDeps(log),
        push: (root, _profile, sha, into) => {
            log.push(`push ${into}`)
            return captureTool("git", ["push", "origin", `${sha}:refs/heads/${into}`], root)
        },
    })
    assert.deepEqual(log, ["push dev2", "watch feature sha"], "no lane pull is marked for a landing on the integration branch")
    assert.equal(done.into, "dev2")
    assert.deepEqual(done.syncs, [])
    assert.equal(gitIn(origin, "rev-parse", "dev2"), done.sha)
    assert.equal(gitIn(origin, "rev-parse", "dev"), dev, "dev does not move")
    assert.match(gitIn(origin, "log", "-1", "--format=%B", "dev2"), /land lane feature onto dev2[\s\S]*Landed-lane: feature [0-9a-f]{40}/u)
    const status = JSON.parse(readFileSync(join(landPaths(dir).status, "feature.json"), "utf8")) as { into?: string }
    assert.equal(status.into, "dev2")
    assert.ok(said.some((line) => line.includes("lane promote")), "the landing names the promote that brings it to dev")
    assert.equal(existsSync(landPaths(dir, "into-dev2").devLock), false, "the integration branch's lock is released")
})

void test("a landing into a branch origin lacks lands nothing and names how to create it", async (t) => {
    const { lane, dir } = scratch(t)
    await assert.rejects(landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: undefined, into: "dev2", say: () => undefined }, fakeDeps([])), (error: { code?: string }) => error.code === "LANE_LAND_NO_BRANCH")
})

void test("a push dev refused because it moved meanwhile (CI's back-merge holds no lock here) merges the new dev, re-checks and lands on it; a dev that did not move refuses", async (t) => {
    const { lane, pusher, dir, origin } = scratch(t)
    const gated = gitIn(lane, "rev-parse", "origin/dev")
    const log: string[] = []
    let raced = false
    const deps: LandDeps = {
        ...fakeDeps(log),
        push: (root, _profile, sha) => {
            log.push("push")
            if (!raced) {
                raced = true
                writeFileSync(join(pusher, "d.txt"), "back-merge\n")
                gitIn(pusher, "add", ".")
                gitIn(pusher, "commit", "-q", "-m", "back-merge main into dev")
                gitIn(pusher, "push", "-q", "origin", "dev")
            }
            return captureTool("git", ["push", "origin", `${sha}:refs/heads/dev`], root)
        },
    }
    const done = await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gated, say: () => undefined }, deps)
    assert.deepEqual(log.slice(0, 3), ["push", "recheck", "push"], "the refused push goes round once: merged again, re-checked, pushed")
    assert.equal(done.rechecked, true)
    assert.equal(gitIn(origin, "rev-parse", "dev"), done.sha)
    assert.equal(gitIn(origin, "log", "-1", "--format=%s", "dev^"), "back-merge main into dev", "it lands on the dev that moved")
    assert.equal(existsSync(landPaths(dir).devLock), false)

    const still = scratch(t)
    const refused: LandDeps = { ...fakeDeps([]), push: () => Promise.resolve({ exitCode: 1, timedOut: false, stdout: "", stderr: "remote: denied" }) }
    await assert.rejects(landLane({ root: still.lane, lane: "feature", branch: "lane/feature", profile: "app", dir: still.dir, gatedBase: gitIn(still.lane, "rev-parse", "origin/dev"), say: () => undefined }, refused), (error: { code?: string; message?: string }) => error.code === "LANE_LAND_PUSH" && (error.message ?? "").includes('dev did not move'))
    assert.equal(existsSync(landPaths(still.dir).devLock), false)
})

/** A lockfile whose one harness package comes from `host`. */
const lockFrom = (host: string): string => {
    const resolved = `${host}/@starci/hfs/-/hfs-6.2.2.tgz`
    return `${JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/@starci/hfs": { version: "6.2.2", resolved } } }, null, 2)}\n`
}

void test("a lane whose lockfile installs from the local registry lands with [skip ci] and says why; the same lane with npm's pins lands without it", async (t) => {
    for (const [host, skips] of [["http://127.0.0.1:4873", true], ["https://registry.npmjs.org", false]] as const) {
        const { lane, dir, origin } = scratch(t)
        writeFileSync(join(lane, "package-lock.json"), lockFrom(host))
        gitIn(lane, "add", ".")
        gitIn(lane, "commit", "-q", "-m", "pins")
        const said: string[] = []
        await landLane({ root: lane, lane: "feature", branch: "lane/feature", profile: "app", dir, gatedBase: gitIn(lane, "rev-parse", "origin/dev"), say: (line) => said.push(line) }, fakeDeps([]))
        const message = gitIn(origin, "log", "-1", "--format=%B", "dev")
        assert.equal(message.includes("[skip ci] package-lock.json: "), skips, message)
        assert.match(message, /Landed-lane: feature [0-9a-f]{40}$/u)
        assert.equal(said.some((line) => line.startsWith("[skip ci]: package-lock.json of the landed tree")), skips)
    }
})
