/**
 * `starci app db bootstrap|adopt|migrate` on a small host, as a deployment's Job runs it: the built CLI in a process of its own that is no CI runner
 * and reads 1 GiB of RAM (less than the governor's RAM reserve) and no free commit, as a Linux container does, so no heavy command has any capacity.
 */
import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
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

/** One `starci app db <args>` of the built CLI on that host, with a state folder of its own. */
const runDb = (name: string, args: readonly string[]): { readonly output: string; readonly store: string } => {
    const state = join(scratch, name)
    // An undefined variable is left out of the child's environment: the run is no CI runner and no child of this test runner.
    const env: NodeJS.ProcessEnv = { ...process.env, STARCI_LOCAL_ROOT: state, HOME: scratch, USERPROFILE: scratch, CI: undefined, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined, STARCI_ROLE: undefined, DATABASE_URL: undefined }
    const run = spawnSync(process.execPath, ["--import", smallHost, main, "app", "db", ...args], { cwd: app, env, encoding: "utf8", timeout: 90_000 })
    return { output: `${run.stdout}${run.stderr}`, store: join(state, "core.sqlite") }
}

for (const verb of ["bootstrap", "adopt", "migrate"]) {
    void test(`app db ${verb} takes no row of the heavy queue: a small host runs it and writes no host store`, () => {
        const { output, store } = runDb(verb, [verb, "--database", "core", "--db-url-env", "DATABASE_URL"])
        assert.doesNotMatch(output, /HEAVY_DEFERRED/u)
        assert.equal(existsSync(store), false, output)
    })
}

void test("a global flag of @starci/hfs before the db verb changes nothing", () => {
    assert.doesNotMatch(runDb("quiet", ["--quiet", "migrate", "--database", "core"]).output, /HEAVY_DEFERRED/u)
})

void test("every other app db verb still goes through the governor", () => {
    assert.match(runDb("drift", ["drift"]).output, /HEAVY_DEFERRED.*app db requires 512 MiB, host capacity 0/u)
})
