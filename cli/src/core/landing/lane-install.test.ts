// The install of a worktree (lane-install.ts): one that runs no lifecycle script never touches the shared cache, which holds what the scripts made.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { ownStore } from "../../shared/heavy/virtual-host-fixture.js"
import { captureGitSync } from "../../shared/git.js"
import { installWorktree } from "./lane-install.js"

const store = ownStore("starci-lane-install-")
test.after(store.remove)

void test("an install without lifecycle scripts asks npm for that and neither reads nor fills the shared cache", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "starci-lane-install-app-"))
    t.after(() => { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })
    assert.equal(captureGitSync(["init", "-q", root], root).exitCode, 0)
    const asked: (readonly string[])[] = []
    const said: string[] = []
    const install = (scripts?: boolean): Promise<string> => installWorktree({
        root, holder: "x", slots: store.dir, wait: undefined, ref: "HEAD", force: false, scripts, devSyncCheckout: undefined, say: (line) => { said.push(line) },
        npm: (args) => { asked.push(args); return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false }) },
    })
    assert.equal(await install(false), "npm ci")
    assert.deepEqual(asked, [["ci", "--no-audit", "--no-fund", "--ignore-scripts"]])
    assert.ok(said.includes("--ignore-scripts: npm ci, no shared install"))
    assert.equal(said.some((line) => /shared install (?:not used|:)|cache entry/u.test(line)), false)
    await install()
    assert.deepEqual(asked[1], ["ci", "--no-audit", "--no-fund"])
    assert.ok(said.some((line) => line.startsWith("shared install not used")), "the usual install asks the cache first")
})
