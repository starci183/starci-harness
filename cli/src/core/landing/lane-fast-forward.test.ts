// The up-front check of a lane push (core/landing/lane-fast-forward.ts): a remote lane branch that is no ancestor of the pushed commit is refused
// LANE_PUSH_NOT_FAST_FORWARD before any check runs. Driven against real repositories (a bare remote and a clone), since ancestry is git's own answer.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { assertLaneFastForward, LANE_PUSH_NOT_FAST_FORWARD, lanePushesOf, nonFastForward } from "./lane-fast-forward.js"
import type { LaneGit } from "./lane-fast-forward.js"

const run = (cwd: string, args: readonly string[]): string => {
    const done = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" })
    assert.equal(done.status, 0, `git ${args.join(" ")}: ${done.stderr}`)
    return done.stdout.trim()
}

/** A bare remote and a clone with one commit on main; `commit` adds one more commit with a file of the given name. */
const world = (): { readonly clone: string; readonly git: LaneGit; readonly commit: (name: string) => string; readonly cleanup: () => void } => {
    const root = mkdtempSync(join(tmpdir(), "lane-ff-"))
    const remote = join(root, "remote.git")
    const clone = join(root, "clone")
    mkdirSync(remote)
    run(remote, ["init", "-q", "--bare", "-b", "main"])
    mkdirSync(clone)
    run(clone, ["init", "-q", "-b", "main"])
    run(clone, ["remote", "add", "origin", remote])
    const commit = (name: string): string => {
        writeFileSync(join(clone, name), name)
        run(clone, ["add", name])
        run(clone, ["commit", "-q", "-m", name])
        return run(clone, ["rev-parse", "HEAD"])
    }
    commit("base")
    return {
        clone,
        commit,
        git: (args) => {
            const done = spawnSync("git", args, { cwd: clone, encoding: "utf8" })
            return { exitCode: done.status ?? 1, stdout: done.stdout }
        },
        cleanup: () => { rmSync(root, { recursive: true, force: true }); },
    }
}

void test("lanePushesOf reads the lane branches a git push names, the way git reads them", () => {
    assert.deepEqual(lanePushesOf(["origin", "HEAD:lane/x"], "lane/x"), [{ remote: "origin", branch: "lane/x", source: "HEAD" }])
    assert.deepEqual(lanePushesOf(["origin", "HEAD:refs/heads/lane/x"], "lane/x"), [{ remote: "origin", branch: "lane/x", source: "HEAD" }])
    assert.deepEqual(lanePushesOf(["-u", "origin", "abc123:lane/y"], undefined), [{ remote: "origin", branch: "lane/y", source: "abc123" }])
    assert.deepEqual(lanePushesOf([], "lane/z"), [{ remote: "origin", branch: "lane/z", source: "HEAD" }])
    assert.deepEqual(lanePushesOf(["origin", "lane/z"], "lane/z"), [{ remote: "origin", branch: "lane/z", source: "lane/z" }])
    assert.deepEqual(lanePushesOf(["origin", "HEAD:dev"], "lane/x"), [], "dev is no lane branch")
    assert.deepEqual(lanePushesOf(["origin"], "dev"), [], "no refspec pushes the current branch, here dev")
})

void test("a remote lane branch that is an ancestor, the same commit, or absent passes", () => {
    const { clone, git, commit, cleanup } = world()
    try {
        assert.equal(nonFastForward(git, { remote: "origin", branch: "lane/x", source: "HEAD" }), undefined, "no remote lane branch")
        run(clone, ["push", "-q", "origin", "HEAD:refs/heads/lane/x"])
        assert.equal(nonFastForward(git, { remote: "origin", branch: "lane/x", source: "HEAD" }), undefined, "the same commit")
        commit("more")
        assert.equal(nonFastForward(git, { remote: "origin", branch: "lane/x", source: "HEAD" }), undefined, "a fast-forward")
        assert.doesNotThrow(() => { assertLaneFastForward(git, ["origin", "HEAD:lane/x"], "lane/x"); })
    } finally {
        cleanup()
    }
})

void test("a remote lane branch that is no ancestor is refused with the fix, never a force", () => {
    const { clone, git, commit, cleanup } = world()
    try {
        run(clone, ["push", "-q", "origin", "HEAD:refs/heads/lane/x"])
        // The landing's squash replaces the lane's history: the old remote head is no ancestor of what follows.
        run(clone, ["checkout", "-q", "--orphan", "squashed"])
        commit("squashed")
        const message = nonFastForward(git, { remote: "origin", branch: "lane/x", source: "HEAD" })
        assert.ok(message !== undefined)
        assert.match(message, /non-fast-forward/u)
        assert.match(message, /git merge -s ours origin\/lane\/x/u)
        assert.match(message, /lane\/x-2/u)
        assert.match(message, /không nằm trong lịch sử/u, "the Vietnamese text")
        assert.doesNotMatch(message, /--force|push -f|\+HEAD/u, "no force is suggested")
        assert.throws(() => { assertLaneFastForward(git, ["origin", "HEAD:lane/x"], "lane/x"); }, (error: unknown) => error instanceof Refusal && error.code === LANE_PUSH_NOT_FAST_FORWARD)
        // The suggested merge keeps the tree and makes the push a fast-forward.
        run(clone, ["fetch", "-q", "origin"])
        run(clone, ["merge", "-q", "-s", "ours", "--allow-unrelated-histories", "-m", "join", "origin/lane/x"])
        assert.equal(nonFastForward(git, { remote: "origin", branch: "lane/x", source: "HEAD" }), undefined)
    } finally {
        cleanup()
    }
})

void test("a remote that cannot be read is no verdict: git judges the push itself", () => {
    const unreadable: LaneGit = () => ({ exitCode: 128, stdout: "" })
    assert.equal(nonFastForward(unreadable, { remote: "origin", branch: "lane/x", source: "HEAD" }), undefined)
})
