// The secret scan of a push covers every file the pushed range changes, whatever git calls the change. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import { pushJudged } from "./push.js"

void test("a secret in a file git reports as a copy is found in the pushed range", async (t) => {
    const base = mkdtempSync(join(tmpdir(), "starci-push-range-"))
    t.after(() => { rmSync(base, { recursive: true, force: true }) })
    const git = (cwd: string, ...args: string[]): void => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
        assert.equal(run.exitCode, 0, run.stderr)
    }
    const origin = join(base, "origin.git")
    const root = join(base, "work")
    git(base, "init", "-q", "--bare", "-b", "main", origin)
    git(base, "clone", "-q", origin, root)
    git(root, "config", "diff.renames", "copies")
    git(root, "switch", "-q", "-c", "main")
    const lines = Array.from({ length: 40 }, (_, at) => `line ${String(at)}`).join("\n")
    writeFileSync(join(root, "a.txt"), `${lines}\n`)
    git(root, "add", ".")
    git(root, "commit", "-q", "-m", "start")
    git(root, "push", "-q", "origin", "main")
    copyFileSync(join(root, "a.txt"), join(root, "b.txt"))
    // Put together here so that this file holds no key shape of its own.
    writeFileSync(join(root, "b.txt"), `key: ${["AKIA", "QWERTYUIOPASDFGH"].join("")}\n`, { flag: "a" })
    writeFileSync(join(root, "a.txt"), "changed\n", { flag: "a" })
    git(root, "add", ".")
    git(root, "commit", "-q", "-m", "copy")
    await assert.rejects(pushJudged(root, "origin", "main", true, []), { code: "PUSH_SECRET_FOUND" })
})
