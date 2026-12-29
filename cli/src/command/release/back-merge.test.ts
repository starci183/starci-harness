// A release train lands dev on main and publish.yml may add the cli-follow commit on main; `release back-merge` brings main back into dev at once, so the two
// lines never drift (command/release/back-merge.ts). Dry until --execute.
import assert from "node:assert/strict"
import test from "node:test"
import { backMerge, backMergeMessage, backMergeSettled } from "./back-merge.js"
import type { BackMergeGit } from "./back-merge.js"

const MAIN = "a".repeat(40)
const DEV = "b".repeat(40)
const MERGED = "c".repeat(40)

/** A fake git: `main` holds dev (fast-forward), dev holds main (in sync), or neither (merge); `conflict` makes the merge fail. */
const fakeGit = (shape: "in-sync" | "fast-forward" | "merge", conflict = false): { readonly git: BackMergeGit; readonly calls: (readonly string[])[] } => {
    const calls: (readonly string[])[] = []
    const git: BackMergeGit = (_cwd, args) => {
        calls.push(args)
        const ok = { ok: true, out: "", err: "" }
        if (args[0] === "rev-parse") return Promise.resolve({ ...ok, out: args[1] === "origin/main" ? MAIN : args[1] === "origin/dev" ? DEV : MERGED })
        if (args[0] === "merge-base") {
            const [ancestor] = args.slice(2)
            const holds = (shape === "in-sync" && ancestor === MAIN) || (shape === "fast-forward" && ancestor === DEV)
            return Promise.resolve({ ...ok, ok: holds })
        }
        if (args[0] === "log") return Promise.resolve({ ...ok, out: shape === "in-sync" ? "" : "aaaaaaa cli 1.1.0-alpha.195: require @starci/hfs@6.17.9 (cli-follow)" })
        if (args[0] === "merge" && args[1] === "--no-ff") return Promise.resolve(conflict ? { ok: false, out: "", err: "conflict" } : ok)
        if (args[0] === "diff") return Promise.resolve({ ...ok, out: "cli/package.json" })
        return Promise.resolve(ok)
    }
    return { git, calls }
}

void test("a dev that holds main changes nothing, executed or not", async () => {
    const { git, calls } = fakeGit("in-sync")
    const done = await backMerge({ root: "/r", execute: true, git })
    assert.equal(done.kind, "in-sync")
    assert.equal(done.pushed, undefined)
    assert.equal(calls.some((args) => args[0] === "push"), false)
})

void test("a dry run reports the commits main holds that dev lacks and pushes nothing", async () => {
    const { git, calls } = fakeGit("merge")
    const done = await backMerge({ root: "/r", execute: false, git })
    assert.equal(done.kind, "merge")
    assert.equal(done.dryRun, true)
    assert.deepEqual(done.missing, ["aaaaaaa cli 1.1.0-alpha.195: require @starci/hfs@6.17.9 (cli-follow)"])
    assert.equal(calls.some((args) => args[0] === "push" || args[0] === "worktree"), false)
})

void test("a dev behind main is fast-forwarded to it by a push of main's commit", async () => {
    const { git, calls } = fakeGit("fast-forward")
    const done = await backMerge({ root: "/r", execute: true, git })
    assert.equal(done.pushed, MAIN)
    assert.deepEqual(calls.find((args) => args[0] === "push"), ["push", "origin", `${MAIN}:refs/heads/dev`])
})

void test("a dev apart from main gets a merge commit made in a temporary worktree at dev, pushed to dev, and the worktree goes", async () => {
    const { git, calls } = fakeGit("merge")
    const done = await backMerge({ root: "/r", execute: true, git, scratch: () => "/tmp/bm" })
    assert.equal(done.pushed, MERGED)
    assert.deepEqual(calls.find((args) => args[0] === "worktree" && args[1] === "add"), ["worktree", "add", "--detach", "/tmp/bm", DEV])
    const merge = calls.find((args) => args[0] === "merge" && args[1] === "--no-ff")
    assert.equal(merge?.at(-1), MAIN)
    assert.ok(merge.includes("--no-commit"))
    assert.deepEqual(calls.find((args) => args[0] === "commit"), ["commit", "-m", backMergeMessage(MAIN, done.missing)])
    assert.deepEqual(calls.find((args) => args[0] === "push"), ["push", "origin", `${MERGED}:refs/heads/dev`])
    assert.deepEqual(calls.at(-1), ["worktree", "remove", "--force", "/tmp/bm"])
})

void test("a conflicting back-merge pushes nothing, names its files and removes its worktree", async () => {
    const { git, calls } = fakeGit("merge", true)
    await assert.rejects(backMerge({ root: "/r", execute: true, git, scratch: () => "/tmp/bm" }), /cli\/package\.json/)
    assert.equal(calls.some((args) => args[0] === "push"), false)
    assert.ok(calls.some((args) => args[0] === "merge" && args[1] === "--abort"))
    assert.deepEqual(calls.at(-1), ["worktree", "remove", "--force", "/tmp/bm"])
})

void test("a back-merge whose push dev refused (dev moved meanwhile) is judged again, BACK_MERGE_TRIES at most; a conflict is never retried", async () => {
    const { git: base } = fakeGit("fast-forward")
    let pushes = 0
    const racing: BackMergeGit = (cwd, args) => {
        if (args[0] !== "push") return base(cwd, args)
        pushes += 1
        return Promise.resolve(pushes === 1 ? { ok: false, out: "", err: "rejected (fetch first)" } : { ok: true, out: "", err: "" })
    }
    const said: string[] = []
    const done = await backMergeSettled({ root: "/r", execute: true, git: racing, say: (line) => said.push(line) })
    assert.equal(done.pushed, MAIN)
    assert.equal(pushes, 2)
    assert.match(said[0] ?? "", /trying again/u)
    const refusing: BackMergeGit = (cwd, args) => (args[0] === "push" ? Promise.resolve({ ok: false, out: "", err: "rejected" }) : base(cwd, args))
    await assert.rejects(backMergeSettled({ root: "/r", execute: true, git: refusing }), (error: { code?: string }) => error.code === "RELEASE_BACKMERGE_PUSH")
    const { git: conflicting, calls } = fakeGit("merge", true)
    await assert.rejects(backMergeSettled({ root: "/r", execute: true, git: conflicting, scratch: () => "/tmp/bm" }), (error: { code?: string }) => error.code === "RELEASE_BACKMERGE_CONFLICT")
    assert.equal(calls.filter((args) => args[0] === "fetch").length, 1, "a conflict is not tried again")
})

void test("a divergent train keeps one dev proof for a merged step and leaves one-sided changes intact", async () => {
    const { git: base, calls } = fakeGit("merge")
    const proof = ".cache/check/test/packages-hfs.jsonl"
    const git: BackMergeGit = (cwd, args) => {
        if (args[0] !== "diff") return base(cwd, args)
        calls.push(args)
        const other = args.includes(DEV) ? "only-main" : "only-dev"
        return Promise.resolve({ ok: true, out: [proof, ".cache/check/test/" + other + ".jsonl", "cli/package.json", ""].join("\0"), err: "" })
    }
    await backMerge({ root: "/r", execute: true, git, scratch: () => "/tmp/bm" })
    assert.deepEqual(calls.find((args) => args[0] === "restore"), ["restore", "--source=" + DEV, "--staged", "--worktree", "--", proof])
    assert.ok(calls.findIndex((args) => args[0] === "restore") < calls.findIndex((args) => args[0] === "commit"))
})

void test("a failed cache comparison, restore or commit leaves dev untouched", async () => {
    for (const step of ["diff", "restore", "commit"]) {
        const { git: base, calls } = fakeGit("merge")
        const git: BackMergeGit = (cwd, args) => {
            if (args[0] === step) return Promise.resolve({ ok: false, out: "", err: "blocked" })
            if (args[0] === "diff") return Promise.resolve({ ok: true, out: ".cache/check/test/packages-hfs.jsonl\0", err: "" })
            return base(cwd, args)
        }
        await assert.rejects(backMerge({ root: "/r", execute: true, git, scratch: () => "/tmp/bm" }), /blocked/u)
        assert.equal(calls.some((args) => args[0] === "push"), false)
        assert.equal(calls.at(-1)?.[1], "remove")
    }
})
