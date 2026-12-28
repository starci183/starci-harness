// A worker whose judge never ends is ended by a caller that waited for it, on proof of the process; a worker that only has a queue is left alone.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { pidAlive } from "../exec.js"
import { liveMachine } from "../heavy/host.js"
import { endHungWorker, residentClient } from "./check-daemon.js"

/** How long a judge may run here. */
const LIMIT_MS = 1500

/** A worker of its own process: `stuck.ts` loops without ever giving its thread back, any other file takes a second. */
const workerSource = `import { serveChecks } from ${JSON.stringify(new URL("./check-daemon.js", import.meta.url).href)}
await serveChecks(process.argv[2], "lint", async files => {
    if (files[0] === "stuck.ts") for (;;) {}
    await new Promise(done => setTimeout(done, 1000))
    return { checked: files.length, findings: [], reasons: [], expanded: [] }
}, 60000)
`

const worker = async (t: TestContext): Promise<{ cwd: string; channel: string; served: ChildProcess }> => {
    const cwd = mkdtempSync(join(tmpdir(), "starci-hung-"))
    const script = join(cwd, "worker.mjs")
    writeFileSync(script, workerSource)
    const channel = join(cwd, "lint.json")
    const served = spawn(process.execPath, [script, channel], { cwd, stdio: "ignore", windowsHide: true })
    t.after(async () => {
        if (served.exitCode === null && served.signalCode === null) {
            served.kill("SIGKILL")
            await once(served, "exit")
        }
        rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })
    while (!existsSync(channel) && served.exitCode === null) await delay(50)
    return { cwd, channel, served }
}

/** A client that starts no worker of its own. */
const clientOf = (cwd: string) => residentClient(cwd, cwd, () => Promise.resolve(), LIMIT_MS)

void test("a judge stuck in a synchronous loop: the caller that timed out ends the worker and removes its channel", { timeout: 30_000 }, async (t) => {
    const { cwd, channel, served } = await worker(t)
    assert.equal(await clientOf(cwd)("lint", ["stuck.ts"], []), undefined)
    if (served.exitCode === null && served.signalCode === null) await once(served, "exit")
    assert.equal(existsSync(channel), false)
})

void test("a queue that outlasts one caller: that caller goes on alone and the worker serves the others", { timeout: 30_000 }, async (t) => {
    const { cwd, served } = await worker(t)
    const ask = async (file: string, after: number) => {
        await delay(after)
        return (await clientOf(cwd)("lint", [file], []))?.checked
    }
    assert.deepEqual(await Promise.all([ask("a.ts", 0), ask("b.ts", 100), ask("c.ts", 200)]), [1, 1, undefined])
    assert.equal(served.exitCode, null, "a worker with a queue is not ended")
    await delay(1000)
    assert.equal(await ask("d.ts", 0), 1)
})

void test("a channel replaced meanwhile stays: only the hung worker is ended", { timeout: 30_000 }, async (t) => {
    const { cwd, channel, served } = await worker(t)
    const asked = clientOf(cwd)("lint", ["stuck.ts"], [])
    await delay(500)
    const next = JSON.stringify({ id: "00000000-0000-4000-8000-000000000000", pid: process.pid, startedMs: 1 })
    writeFileSync(channel, next)
    assert.equal(await asked, undefined)
    if (served.exitCode === null && served.signalCode === null) await once(served, "exit")
    assert.equal(readFileSync(channel, "utf8"), next)
})

void test("a pid that runs another process than the worker's is never ended", { timeout: 30_000 }, async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "starci-reused-"))
    const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true, detached: process.platform !== "win32" })
    t.after(() => {
        other.kill("SIGKILL")
        rmSync(cwd, { recursive: true, force: true })
    })
    await once(other, "spawn")
    const pid = other.pid ?? 0
    const startedMs = (await liveMachine().startsOf([pid]))?.get(pid)
    assert.ok(startedMs !== undefined)
    const channel = join(cwd, "lint.json")
    const identity = { id: "00000000-0000-4000-8000-000000000001", pid, startedMs: startedMs - 60_000 }
    writeFileSync(channel, JSON.stringify(identity))
    assert.equal(await endHungWorker(channel, identity), false)
    assert.equal(pidAlive(pid), true)
    assert.equal(existsSync(channel), false, "the channel of a worker that is gone goes")
    assert.equal(await endHungWorker(channel, { ...identity, startedMs }), true)
    await once(other, "exit")
})
