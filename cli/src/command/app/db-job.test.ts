/**
 * `starci app db bootstrap|adopt|migrate` as a deployment's Job runs it: the built CLI in a process of its own that is no CI runner, in a container whose file
 * system may be read-only.
 */
import { strict as assert } from "node:assert"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"

const main = fileURLToPath(new URL("../../main.js", import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), "starci-db-job-"))
const app = join(scratch, "app")
mkdirSync(join(app, "be"), { recursive: true })
writeFileSync(join(app, "hfs.json"), "{}\n")
after(() => {
    rmSync(scratch, { recursive: true, force: true })
})

/** One `starci app db <args>` of the built CLI, with the state folder `state`. */
const runDb = (state: string, args: readonly string[]): string => {
    // An undefined variable is left out of the child's environment: the run is no CI runner and no child of this test runner.
    const env: NodeJS.ProcessEnv = { ...process.env, STARCI_LOCAL_ROOT: state, HOME: scratch, USERPROFILE: scratch, CI: undefined, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined, STARCI_ROLE: undefined, DATABASE_URL: undefined }
    const run = spawnSync(process.execPath, [main, "app", "db", ...args], { cwd: app, env, encoding: "utf8", timeout: 90_000 })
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
    void test(`app db ${name} answers the same with a state folder and without one`, () => {
        const kept = runDb(join(scratch, name.replaceAll(/\W/gu, "")), args)
        assert.notEqual(kept.trim(), "")
        assert.equal(runDb(nowhere, args), kept)
    })
}
