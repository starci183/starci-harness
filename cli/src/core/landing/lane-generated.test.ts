import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { BEGIN_MARKER, END_MARKER } from "../contexts/anatomy-render.js"
import { Refusal } from "../../shared/errors.js"
import { GENERATED_COMMIT_MESSAGE, assertCleanAfterGate, commitCacheRecords, commitGenerated, settleCacheRecords } from "./lane-generated.js"

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const git = (root: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim()

/** A harness worktree with a stale generated block, committed. */
const lane = (): string => {
    const root = mkdtempSync(join(tmpdir(), "lane-generated-"))
    put(root, "cli/package.json", "{}")
    put(root, "contexts/README.md", "# Contexts\n")
    put(root, "packages/.gitkeep", "")
    put(root, "contexts/hfs/slots.yaml", "slots: []\n")
    put(root, "contexts/hfs/rules.yaml", "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n")
    mkdirSync(join(root, "contexts/code/be"), { recursive: true })
    put(root, "contexts/code/be/.gitkeep", "")
    put(root, "contexts/code/fe/.gitkeep", "")
    put(root, "contexts/project/anatomy.md", `# Anatomy\n\n${BEGIN_MARKER}\nstale\n${END_MARKER}\n`)
    git(root, "init", "-q")
    // commitGenerated commits with the repository's own identity, as a lane worktree has one; a CI runner has no global identity, so the fixture sets a local one.
    git(root, "config", "user.name", "t")
    git(root, "config", "user.email", "t@example.test")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "init")
    return root
}

void test("a lane's gate regenerates the stale generated files and commits only them with the lane", async () => {
    const root = lane()
    try {
        put(root, "contexts/harness/extra.md", "# Extra\n\nA page the lane added.\n")
        git(root, "add", "-A")
        git(root, "commit", "-q", "-m", "lane: a docs change")
        put(root, "notes.txt", "not generated, not committed")
        const done = await commitGenerated(root)
        assert.ok(done.files.includes("contexts/project/index.md"), "the stale index is regenerated")
        assert.ok(done.files.includes("contexts/project/anatomy.md"))
        assert.ok(!done.files.includes("notes.txt"))
        assert.equal(git(root, "log", "-1", "--format=%s"), GENERATED_COMMIT_MESSAGE)
        assert.equal(git(root, "log", "-1", "--format=%H"), done.sha)
        const committed = git(root, "show", "--name-only", "--format=", "HEAD").split("\n").sort((left, right) => left.localeCompare(right))
        assert.deepEqual(committed, [...done.files].sort((left, right) => left.localeCompare(right)))
        assert.equal(git(root, "status", "--porcelain"), "?? notes.txt", "only the unrelated file stays outside the commit")
        assert.ok(git(root, "show", "HEAD:contexts/project/index.md").includes("harness/extra.md"), "the committed index lists the new page")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a lane whose generated files are current commits nothing", async () => {
    const root = lane()
    try {
        await commitGenerated(root)
        const head = git(root, "rev-parse", "HEAD")
        const again = await commitGenerated(root)
        assert.deepEqual(again, { files: [] })
        assert.equal(git(root, "rev-parse", "HEAD"), head)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a tree that is no harness is left alone", async () => {
    const root = mkdtempSync(join(tmpdir(), "lane-generated-app-"))
    try {
        assert.deepEqual(await commitGenerated(root), { files: [] })
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

/** A harness worktree whose `.cache/check` records are tracked and union-merged, as the harness's are. */
const cached = (): string => {
    const root = lane()
    put(root, ".gitattributes", ".cache/** merge=union\n")
    put(root, ".gitignore", "ignored/\n")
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
        put(root, "contexts/hfs/rules.yaml", "enforcerKinds:\n  hfs: edited\nrules: []\n")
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
