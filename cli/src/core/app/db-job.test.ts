/**
 * `starci app db bootstrap|adopt|migrate` on a small host, as a deployment's Job runs it: the built CLI in a process of its own that is no CI runner
 * and reads 1 GiB of RAM and no free commit, as a Linux container does.
 */
import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const main = fileURLToPath(new URL("../../main.js", import.meta.url))
// The reading of free commit is Windows' alone: with no system folder it fails, so a Windows run judges what the Linux container does.
const preload = [
    'import os from "node:os"',
    'import { syncBuiltinESMExports } from "node:module"',
    "os.totalmem = () => 1024 ** 3",
    "syncBuiltinESMExports()",
    'if (process.platform === "win32") process.env.SystemRoot = "Z:/no-system-root"',
].join("; ")
const smallHost = `data:text/javascript,${encodeURIComponent(preload)}`
const scratch = mkdtempSync(join(tmpdir(), "starci-db-job-"))
const app = join(scratch, "app")
mkdirSync(join(app, "be"), { recursive: true })
writeFileSync(join(app, "hfs.json"), "{}\n")
after(() => {
    rmSync(scratch, { recursive: true, force: true })
})

/** One `starci app db <args>` of the built CLI on that host, with the state folder `state`. */
const runDb = (state: string, args: readonly string[]): string => {
    // An undefined variable is left out of the child's environment: the run is no CI runner and no child of this test runner.
    const env: NodeJS.ProcessEnv = { ...process.env, STARCI_LOCAL_ROOT: state, HOME: scratch, USERPROFILE: scratch, CI: undefined, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined, STARCI_ROLE: undefined, DATABASE_URL: undefined }
    const run = spawnSync(process.execPath, ["--import", smallHost, main, "app", "db", ...args], { cwd: app, env, encoding: "utf8", timeout: 90_000 })
    return `${run.stdout}${run.stderr}`
}

// A folder that can never be made: its parent is a file, as the state folder of a container with a read-only file system cannot be.
const nowhere = join(scratch, "file", "state")
writeFileSync(join(scratch, "file"), "")

for (const [name, args] of Object.entries({
    bootstrap: ["bootstrap", "--database", "core", "--db-url-env", "DATABASE_URL"],
    adopt: ["adopt", "--database", "core", "--db-url-env", "DATABASE_URL"],
    migrate: ["migrate", "--database", "core", "--db-url-env", "DATABASE_URL"],
    "--quiet migrate": ["--quiet", "migrate", "--database", "core"],
    drift: ["drift"],
})) {
    void test(`app db ${name} books nothing: a small host runs it, with a state folder and without one, and answers the same`, () => {
        const kept = runDb(join(scratch, name.replaceAll(/\W/gu, "")), args)
        assert.doesNotMatch(kept, /HEAVY_DEFERRED|waits for memory/u)
        assert.notEqual(kept.trim(), "")
        assert.equal(runDb(nowhere, args), kept)
    })
}
