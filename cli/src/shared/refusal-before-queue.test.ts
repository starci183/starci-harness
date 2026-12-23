// A command that is refused says so at once: it takes no place in the machine's queue, so a full host never holds a refusal back. Driven through the built CLI,
// on a state folder of its own, with a docker client that only leaves a mark: no container of this machine is touched.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "main.js")

const REFUSED: readonly (readonly [string, readonly string[]])[] = [
    ["DOCKER_DELETES_DATA", ["docker", "up", "--", "-V"]],
    ["DOCKER_DELETES_DATA", ["docker", "down", "--", "--volumes"]],
    ["DOCKER_DELETES_DATA", ["docker", "build", "--", "prune"]],
    ["CLI_USAGE", ["docker", "up", "--", "--watch"]],
    ["NPM_SCRIPT_UNKNOWN", ["npm", "run", "nope"]],
    ["RUN_KIND_REQUIRED", ["npm", "exec", "--", "turbo", "run", "build"]],
    ["NPM_EXEC_INSTALL", ["npm", "exec", "--", "npm", "ci"]],
    ["RUN_SMOKE_KIND", ["npm", "exec", "--smoke", "--kind", "install", "--", "thing"]],
    ["CLI_USAGE", ["npm", "install", "../elsewhere"]],
    ["NPM_NO_LOCKFILE", ["npm", "ci"]],
    ["SLOT_NPM_OWNED", ["slot", "run", "npm", "--", "npm", "ci"]],
]

for (const [code, words] of REFUSED) {
    void test(`starci ${words.join(" ")} is refused before it queues`, (t) => {
        const root = mkdtempSync(join(tmpdir(), "starci-refusal-"))
        t.after(() => { rmSync(root, { recursive: true, force: true }) })
        const [app, bin, state, mark] = [join(root, "app"), join(root, "bin"), join(root, "state"), join(root, "docker-was-called")]
        for (const dir of [app, bin, state]) mkdirSync(dir)
        writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", version: "1.0.0", scripts: { test: "node -v" } }))
        writeFileSync(join(bin, "docker.cmd"), `@echo called> "${mark}"\r\n`)
        writeFileSync(join(bin, "docker"), `#!/bin/sh\necho called > "${mark}"\n`)
        chmodSync(join(bin, "docker"), 0o755)
        // Only node's own folder follows the stand-in, so the real client is not found even where a program ignores a .cmd.
        const env = { ...process.env, STARCI_LOCAL_ROOT: state, STARCI_LANE: "refusal", PATH: [bin, dirname(process.execPath)].join(delimiter), Path: undefined }
        const ran = spawnSync(process.execPath, [CLI, "--json", ...words], { cwd: app, env, encoding: "utf8", timeout: 60_000 })
        assert.equal((JSON.parse(ran.stdout) as { code?: string }).code, code, ran.stderr)
        assert.equal(ran.status, ["NPM_SCRIPT_UNKNOWN", "NPM_EXEC_INSTALL", "NPM_NO_LOCKFILE", "SLOT_NPM_OWNED"].includes(code) ? 1 : 2)
        assert.equal(existsSync(mark), false, "the docker client was started")
        assert.equal(existsSync(join(state, "core.sqlite")), false, "it took a place in the queue")
    })
}
