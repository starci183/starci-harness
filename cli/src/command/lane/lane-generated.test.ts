import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { Refusal } from "../../shared/errors.js"
import { putHfs } from "../../shared/hfs-fixture.js"
import { GENERATED_COMMIT_MESSAGE, assertCleanAfterGate, commitCacheRecords, commitGenerated, settleCacheRecords } from "./lane-generated.js"
import type { StepRunner } from "../../shared/release/check-steps.js"

/** The CLI these specs run in: its generator is the "running" one. */
const RUNNING_CLI = fileURLToPath(new URL("../../main.js", import.meta.url))

/**
 * The build of a lane whose generator is the running one: its dist hands over to it, and answers the gaps that `cli/dist/gaps.json` holds in place of the real ones.
 * A fixture has no flow that names the commands of the real CLI, so the real judge finds a gap there for each of them.
 */
const sameCli: StepRunner = (root, step) => {
    if (step.kind === "build") {
        put(root, "cli/dist/main.js", `import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
const run = spawnSync(process.execPath, [${JSON.stringify(RUNNING_CLI)}, ...process.argv.slice(2)], { encoding: "utf8", maxBuffer: 1e8 })
const answer = JSON.parse(run.stdout)
const given = join(import.meta.dirname, "gaps.json")
answer.data.gaps = existsSync(given) ? JSON.parse(readFileSync(given, "utf8")) : []
console.log(JSON.stringify(answer))
process.exitCode = answer.data.gaps.length === 0 ? 0 : 1
`)
    }
    return Promise.resolve({ ok: true, output: "" })
}

const put = (root: string, path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
}

const git = (root: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { cwd: root, encoding: "utf8" }).trim()

/** A harness worktree with a stale index page, committed. */
const lane = (): string => {
    const root = mkdtempSync(join(tmpdir(), "lane-generated-"))
    put(root, "cli/package.json", '{"type":"module"}')
    put(root, ".gitignore", "cli/dist/\n")
    put(root, "hfs.json", '{ "kind": "runtime" }')
    put(root, "packages/.gitkeep", "")
    putHfs(root, { rules: "enforcerKinds:\n  hfs: a check of the hfs CLI\nrules: []\n" })
    mkdirSync(join(root, "contexts/code/be"), { recursive: true })
    put(root, "contexts/code/be/.gitkeep", "")
    put(root, "contexts/code/fe/.gitkeep", "")
    put(root, "contexts/index/main.md", "stale\n")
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
        const done = await commitGenerated(root, undefined, sameCli)
        assert.ok(done.files.includes("contexts/index/main.md"), "the stale page is regenerated")
        assert.ok(!done.files.includes("notes.txt"))
        assert.equal(git(root, "log", "-1", "--format=%s"), GENERATED_COMMIT_MESSAGE)
        assert.equal(git(root, "log", "-1", "--format=%H"), done.sha)
        const committed = git(root, "show", "--name-only", "--format=", "HEAD").split("\n").sort((left, right) => left.localeCompare(right))
        assert.deepEqual(committed, [...done.files].sort((left, right) => left.localeCompare(right)))
        assert.equal(git(root, "status", "--porcelain"), "?? notes.txt", "only the unrelated file stays outside the commit")
        assert.ok(git(root, "show", "HEAD:contexts/index/main.md").startsWith("#"), "the committed page is the generated one")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a lane whose generated files are current commits nothing", async () => {
    const root = lane()
    try {
        await commitGenerated(root, undefined, sameCli)
        const head = git(root, "rev-parse", "HEAD")
        const again = await commitGenerated(root, undefined, sameCli)
        assert.deepEqual(again, { files: [] })
        assert.equal(git(root, "rev-parse", "HEAD"), head)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a lane that changes the generator is written by its own CLI, the one that judges it, never by the CLI that runs the gate", async () => {
    const root = lane()
    try {
        const built: string[] = []
        const ownCli: StepRunner = (tree, step) => {
            built.push(`${step.kind} ${step.dir}`)
            if (step.kind === "build") {
                put(tree, "cli/dist/main.js", `import { writeFileSync } from "node:fs"
import { join } from "node:path"
const file = join(process.cwd(), "contexts/index/main.md")
writeFileSync(file, "the lane's generator\\n")
console.log(JSON.stringify({ data: { files: [{ file }] } }))
`)
            }
            return Promise.resolve({ ok: true, output: "" })
        }
        const done = await commitGenerated(root, undefined, ownCli)
        assert.deepEqual(built, ["install cli", "build cli"], "the lane's CLI is built from its tree first")
        assert.deepEqual(done.files, ["contexts/index/main.md"])
        assert.equal(git(root, "show", "HEAD:contexts/index/main.md"), "the lane's generator")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a lane whose own CLI does not build is refused with the build's output, and nothing is committed", async () => {
    const root = lane()
    try {
        const head = git(root, "rev-parse", "HEAD")
        const broken: StepRunner = (_tree, step) => Promise.resolve(step.kind === "build" ? { ok: false, output: "src/main.ts(1,1): error TS1005" } : { ok: true, output: "" })
        await assert.rejects(commitGenerated(root, undefined, broken), (error: unknown) => error instanceof Refusal && error.code === "LANE_GATE_GENERATED" && error.message.includes("TS1005"))
        assert.equal(git(root, "rev-parse", "HEAD"), head)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a lane with a gap the gate would end red on is refused before the gate's long steps: five findings named, the others counted, nothing committed", async () => {
    const root = lane()
    try {
        const head = git(root, "rev-parse", "HEAD")
        const refusedWith = async (gaps: number): Promise<string> => {
            put(root, "cli/dist/gaps.json", JSON.stringify(Array.from({ length: gaps }, (_, at) => ({ code: "ANATOMY_TRUTH_FORM", subject: "code/be", detail: `truth ${String(at + 1)} answers nothing` }))))
            let said = ""
            await assert.rejects(commitGenerated(root, undefined, sameCli), (error: unknown) => {
                said = error instanceof Refusal && error.code === "LANE_GATE_GENERATED" ? error.message : ""
                return said !== ""
            })
            return said
        }
        assert.match(await refusedWith(1), /red on 1 finding\(s\) of contexts anatomy: ANATOMY_TRUTH_FORM: truth 1 answers nothing\. Mend them/u)
        assert.match(await refusedWith(7), /red on 7 finding\(s\) [^]*truth 5 answers nothing; and 2 more\. Mend them/u)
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
        putHfs(root, { rules: "enforcerKinds:\n  hfs: edited\nrules: []\n" })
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
