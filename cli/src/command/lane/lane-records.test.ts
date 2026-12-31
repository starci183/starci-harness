import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { assertCleanAfterGate, commitCacheRecords, settleCacheRecords } from "./lane-records.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const git = (root: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim()

/** A repository with one commit and a local identity: a CI runner has no global one. */
const repository = (): string => {
    const root = mkdtempSync(join(tmpdir(), "lane-records-"))
    git(root, "init", "-q")
    git(root, "config", "user.name", "t")
    git(root, "config", "user.email", "t@example.test")
    put(root, "notes.md", "init\n")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "init")
    return root
}

/** A harness worktree whose `.cache/check` records are tracked and union-merged, as the harness's are. */
const cached = (): string => {
    const root = repository()
    put(root, ".gitattributes", ".cache/** merge=union\n")
    put(root, ".gitignore", "ignored/\ncli/dist/\n")
    put(root, ".cache/check/test/packages-a.jsonl", '{"hash":"one"}\n')
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "records")
    return root
}

void test("check records an earlier gate left modified are committed with the lane before the merge, so the merge never stops on them", async () => {
    const root = cached()
    try {
        git(root, "branch", "base")
        git(root, "checkout", "-q", "-b", "lane/x")
        // dev moved the same record; the lane's earlier gate rewrote it in the tree and committed nothing
        git(root, "checkout", "-q", "base")
        put(root, ".cache/check/test/packages-a.jsonl", '{"hash":"one"}\n{"hash":"dev"}\n')
        git(root, "commit", "-q", "-am", "dev record")
        git(root, "checkout", "-q", "lane/x")
        put(root, ".cache/check/test/packages-a.jsonl", '{"hash":"one"}\n{"hash":"lane"}\n')
        assert.throws(() => git(root, "merge", "--no-edit", "base"), /would be overwritten|overwritten by merge/u, "the failure the settle step prevents")
        const settled = await settleCacheRecords(root, "harness")
        assert.deepEqual(settled.files, [".cache/check/test/packages-a.jsonl"])
        assert.equal(git(root, "log", "-1", "--format=%s"), "chore(cache): harness check records (lane gate)")
        assert.equal(git(root, "status", "--porcelain"), "")
        git(root, "merge", "--no-edit", "base")
        assert.equal(git(root, "status", "--porcelain"), "")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a tree with work changes beside the records is left to the dirty-tree refusal: nothing is committed for it", async () => {
    const root = cached()
    try {
        put(root, ".cache/check/test/packages-a.jsonl", '{"hash":"one"}\n{"hash":"two"}\n')
        put(root, "notes.md", "work\n")
        const head = git(root, "rev-parse", "HEAD")
        assert.deepEqual((await settleCacheRecords(root, "harness")).files, [])
        assert.equal(git(root, "rev-parse", "HEAD"), head)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("the last step of a gate: a clean tree passes, a tracked change or an untracked file is refused LANE_GATE_DIRTY_AFTER, an ignored file is not", async () => {
    const root = cached()
    try {
        await assertCleanAfterGate(root)
        put(root, "ignored/scratch.txt", "x\n")
        await assertCleanAfterGate(root)
        put(root, ".cache/check/test/packages-a.jsonl", '{"hash":"one"}\n{"hash":"two"}\n')
        await assert.rejects(assertCleanAfterGate(root), (error: unknown) => error instanceof Refusal && error.code === "LANE_GATE_DIRTY_AFTER" && error.message.includes("packages-a.jsonl"))
        await commitCacheRecords(root, "harness")
        await assertCleanAfterGate(root)
        put(root, "stray.txt", "left by a gate\n")
        await assert.rejects(assertCleanAfterGate(root), (error: unknown) => error instanceof Refusal && error.code === "LANE_GATE_DIRTY_AFTER" && error.message.includes("stray.txt"))
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
