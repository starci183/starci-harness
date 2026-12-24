// A verb that only calls other runs books nothing, so on a full host its refusal is there at once. Driven through the built CLI on a state folder of its own,
// whose pool another command holds whole.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { processStartMs } from "../process-start.js"
import { heavySlots } from "./pool.js"
import { withCore } from "../state/store.js"

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "main.js")

const REFUSED: readonly (readonly string[])[] = [
    ["slot", "run", "gate", "--wait", "soon", "--", "npm", "ci"],
    ["pkg", "branch", "none-such"],
    ["lane", "batch"],
]

for (const words of REFUSED) {
    void test(`starci ${words.join(" ")} is refused while the pool is full`, (t) => {
        const root = mkdtempSync(join(tmpdir(), "starci-full-pool-"))
        t.after(() => { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })
        const app = join(root, "app")
        mkdirSync(app)
        writeFileSync(join(app, "package.json"), JSON.stringify({ name: "app", version: "1.0.0" }))
        process.env.STARCI_LOCAL_ROOT = root
        heavySlots()
        withCore((db) => db.prepare("INSERT INTO heavy_slots (id, pid, pid_start, kind, label, cwd, state, at, root_id, priority, weight, page_mb) VALUES ('holder', ?, ?, 'build', 'holds it all', '/elsewhere', 'running', ?, 'holder', 0, 100000000, 0)").run(process.pid, new Date(processStartMs(process.pid) ?? 0).toISOString(), new Date().toISOString()))
        const env = { ...process.env, CI: undefined, STARCI_LOCAL_ROOT: root, STARCI_LANE: "refusal" }
        const ran = spawnSync(process.execPath, [CLI, "--json", ...words], { cwd: app, env, encoding: "utf8", timeout: 60_000 })
        const answer = JSON.parse(ran.stdout) as { ok?: boolean; code?: string }
        assert.equal(ran.error, undefined, "it was still waiting after a minute")
        assert.ok(ran.status !== 0 && typeof answer.code === "string" && answer.code !== "HEAVY_DEFERRED", ran.stdout + ran.stderr)
        assert.doesNotMatch(ran.stderr, /waits for memory/u)
        assert.equal(withCore((db) => db.prepare("SELECT COUNT(*) AS n FROM heavy_slots").get())?.n, 1, "it left a place in the pool")
    })
}
