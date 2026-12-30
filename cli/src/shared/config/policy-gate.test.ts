import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { parse, stringify } from "yaml"
import { Refusal } from "../errors.js"
import { captureGitSync } from "../git.js"
import { loadPolicy, locateLaneData } from "./policy.js"

import { ruleBookIds } from "./rule-book.js"

void test("policy resolves exact rule paths and slot names without loading unrelated rules, falling back for embedded ids", t => {
    const root = mkdtempSync(join(tmpdir(), "starci-citations-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    const dir = join(root, "contexts")
    mkdirSync(join(dir, "hfs", "harness-slot"), { recursive: true })
    writeFileSync(join(dir, "hfs", "harness-slot", "charts.chart.yaml"), "{}")
    writeFileSync(join(dir, "scope.yaml"), "{}")
    writeFileSync(join(dir, "other.yaml"), "id: hidden-7")
    mkdirSync(join(dir, "hfs", "rule", "repo"), { recursive: true })
    writeFileSync(join(dir, "hfs", "rule", "repo", "tech-debt.yaml"), "{}")
    const read = (ids: string[]) => ruleBookIds(root, ids)
    const known = read(["scope", "charts.chart"])
    assert.ok(known.has("scope") && known.has("charts.chart"))
    assert.equal(known.has("other"), false)
    assert.ok(read(["hfs/rule/repo/tech-debt"]).has("hfs/rule/repo/tech-debt"))
    assert.equal(read(["tech-debt"]).has("tech-debt"), false)
    assert.ok(read(["hidden-7"]).has("hidden-7"))
    for (const bad of ["Scope", "../scope", "other/../scope", "missing"]) assert.equal(read([bad]).has(bad), false)
})

const copyOfPolicy = (): string => {
    const folder = mkdtempSync(join(tmpdir(), "starci-policy-"))
    cpSync(locateLaneData(), folder, { recursive: true })
    return folder
}

void test("quality.yaml carries no gate key: the policy loads and app check has no error limit", () => {
    const folder = copyOfPolicy()
    try {
        const policy = loadPolicy(undefined, folder)
        assert.equal("gate" in policy.quality, false)
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("a quality.yaml that sets gate.errorLimit is refused with a message that says there is no limit", () => {
    const folder = copyOfPolicy()
    try {
        const file = join(folder, "quality.yaml")
        writeFileSync(file, `${readFileSync(file, "utf8")}\n  gate:\n    errorLimit: 20\n`)
        assert.throws(() => loadPolicy(undefined, folder), (error: unknown) => {
            assert.ok(error instanceof Refusal)
            assert.equal(error.code, "POLICY_INVALID")
            assert.match(error.message, /quality\.yaml has no `gate`: `starci app check` is green only with zero error findings/u)
            return true
        })
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

/** A committed git repository at `root` holding a copy of the runtime checks under `contexts/lane/data/`. */
const repositoryWithChecks = (root: string): void => {
    cpSync(locateLaneData(), join(root, "contexts", "lane", "data"), { recursive: true })
    assert.equal(captureGitSync(["init", "-q", "-b", "dev", root], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "add", "-A", "-f"], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x"], root).exitCode, 0)
}

void test("a linked worktree of the runtime repository is the runtime and keeps its exceptions; any other repository has none", (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-policy-wt-"))
    t.after(() => {
        rmSync(base, { recursive: true, force: true })
    })
    const runtime = join(base, "runtime")
    mkdirSync(runtime)
    repositoryWithChecks(runtime)
    const worktree = join(base, "release-main")
    assert.equal(captureGitSync(["-C", runtime, "worktree", "add", "-q", "-b", "main", worktree], runtime).exitCode, 0)
    const checks = join(runtime, "contexts", "lane", "data")
    const own = loadPolicy(runtime, checks)
    const linked = loadPolicy(worktree, checks)
    assert.ok(own.loosening.exceptions.length > 0)
    assert.deepEqual(linked.loosening.exceptions, own.loosening.exceptions)
    assert.deepEqual(linked.security.exceptions, own.security.exceptions)
    const app = join(base, "app")
    mkdirSync(app)
    repositoryWithChecks(app)
    const other = loadPolicy(app, checks)
    assert.deepEqual(other.loosening.exceptions, [])
    assert.deepEqual(other.security.exceptions, [])
})

for (const key of ["refusedPaths", "refusedKeys"]) {
    for (const [fault, renamed] of [["missing", undefined], ["misspelt", `${key}s`]] as const) {
        void test(`security.yaml with ${key} ${fault} is refused: a scan without that list would pass what it was to refuse`, () => {
            const folder = copyOfPolicy()
            try {
                const file = join(folder, "security.yaml")
                const truth = parse(readFileSync(file, "utf8")) as { data: Record<string, unknown> }
                const { [key]: list, ...rest } = truth.data
                assert.ok(Array.isArray(list) && list.length > 0, `the shipped security.yaml holds ${key}`)
                writeFileSync(file, stringify({ ...truth, data: renamed === undefined ? rest : { ...rest, [renamed]: list } }))
                assert.throws(() => loadPolicy(undefined, folder), (error: unknown) => error instanceof Refusal && error.code === "POLICY_INVALID" && error.message.includes(key))
            } finally {
                rmSync(folder, { recursive: true, force: true })
            }
        })
    }
}
