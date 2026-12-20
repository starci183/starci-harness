import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync } from "../../shared/git.js"
import { loadPolicy, locatePolicy } from "./policy.js"

const copyOfPolicy = (): string => {
    const folder = mkdtempSync(join(tmpdir(), "starci-policy-"))
    cpSync(locatePolicy(), folder, { recursive: true })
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
        writeFileSync(file, `${readFileSync(file, "utf8")}\ngate:\n  errorLimit: 20\n`)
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

/** A committed git repository at `root` holding a copy of the runtime policy under `policyAt` (relative to `root`). */
const repositoryWithPolicy = (root: string, policyAt: string, extra: Readonly<Record<string, string>> = {}): void => {
    cpSync(locatePolicy(), join(root, policyAt), { recursive: true })
    for (const [file, text] of Object.entries(extra)) writeFileSync(join(root, file), text)
    assert.equal(captureGitSync(["init", "-q", "-b", "dev", root], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "add", "-A", "-f"], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x"], root).exitCode, 0)
}

const overlayRefused = (error: unknown): boolean => {
    assert.ok(error instanceof Refusal)
    assert.equal(error.code, "POLICY_OVERLAY_REFUSED")
    return true
}

void test("a linked worktree of the runtime repository is the runtime: its policy/ is no overlay and keeps the runtime's exceptions", (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-policy-wt-"))
    t.after(() => {
        rmSync(base, { recursive: true, force: true })
    })
    const runtime = join(base, "runtime")
    mkdirSync(runtime)
    repositoryWithPolicy(runtime, "policy")
    const worktree = join(base, "release-main")
    assert.equal(captureGitSync(["-C", runtime, "worktree", "add", "-q", "-b", "main", worktree], runtime).exitCode, 0)
    const own = loadPolicy(runtime, join(runtime, "policy"))
    const linked = loadPolicy(worktree, join(runtime, "policy"))
    assert.equal(linked.overlay, undefined)
    assert.ok(own.loosening.exceptions.length > 0)
    assert.deepEqual(linked.loosening.exceptions, own.loosening.exceptions)
    assert.deepEqual(linked.security.exceptions, own.security.exceptions)
})

void test("a separate repository carrying quality.yaml is still refused, whatever its hfs.json claims or where the runtime copy sits", (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-policy-app-"))
    t.after(() => {
        rmSync(base, { recursive: true, force: true })
    })
    const runtime = join(base, "runtime")
    mkdirSync(runtime)
    repositoryWithPolicy(runtime, "policy")
    const app = join(base, "app")
    mkdirSync(join(app, "node_modules", "starci-harness"), { recursive: true })
    repositoryWithPolicy(app, "policy", { "hfs.json": `${JSON.stringify({ kind: "runtime", policy: "runtime" })}\n` })
    // The published CLI copy inside the app's node_modules lies in the app's git repository but at no worktree's top.
    cpSync(locatePolicy(), join(app, "node_modules", "starci-harness", "policy"), { recursive: true })
    assert.throws(() => loadPolicy(app, join(runtime, "policy")), overlayRefused)
    assert.throws(() => loadPolicy(app, join(app, "node_modules", "starci-harness", "policy")), overlayRefused)
})
