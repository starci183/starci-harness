// The worker a gate's file checks go to: the process that was started is the one that serves, holds its booking in the pool while it does and gives it back.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { mainScript } from "../services/host.js"
import { liveDoor } from "../heavy/door.js"
import { heavySlots } from "../heavy/pool.js"
import { ownStore } from "../heavy/virtual-host-fixture.js"
import { withCore } from "../state/store.js"
import { manageChecks, workerChannel } from "./check-daemon.js"

// Short names: the socket of a worker lies in its cache folder, and Unix takes no socket path over 103 bytes.
const store = ownStore("w-")
process.env.STARCI_CACHE_HOME = join(store.dir, "c")
test.after(store.remove)

void test("the process started to serve a gate is its worker, booked while it serves and only then", { timeout: 120_000 }, async (t) => {
    const app = join(store.dir, "app")
    mkdirSync(app)
    const channel = workerChannel(app, "hfs")
    // As a client that starts a worker does.
    mkdirSync(dirname(channel), { recursive: true })
    const served = spawn(process.execPath, [mainScript(), "app", "daemon", "serve", "--gate", "hfs"], { cwd: app, stdio: "ignore", windowsHide: true })
    const ended = once(served, "exit")
    t.after(() => { served.kill() })
    while (!existsSync(channel) && served.exitCode === null) await delay(100)
    assert.deepEqual(heavySlots().map((slot) => [slot.label, slot.state, slot.pid]), [["app check resident hfs", "running", served.pid]])
    assert.deepEqual(await manageChecks(app, "stop"), [{ gate: "hfs", previous: served.pid, current: undefined }])
    const [code] = (await ended) as [number | null]
    assert.equal(code, 0)
    assert.deepEqual(heavySlots(), [])
})

void test("the run record of a worker that died is closed by the sweep", { timeout: 120_000 }, async (t) => {
    const app = join(store.dir, "crashed")
    mkdirSync(app)
    const channel = workerChannel(app, "hfs")
    const served = spawn(process.execPath, [mainScript(), "app", "daemon", "serve", "--gate", "hfs"], { cwd: app, stdio: "ignore", windowsHide: true })
    const ended = once(served, "exit")
    t.after(() => { served.kill() })
    while (!existsSync(channel) && served.exitCode === null) await delay(100)
    const states = () => withCore((db) => db.prepare("SELECT state FROM runs WHERE pid = ?").all(served.pid ?? 0).map((row) => String(row.state)))
    assert.deepEqual(states(), ["running", "running"], "the verb's row and the worker's")
    served.kill("SIGKILL")
    await ended
    await liveDoor().tidy()
    assert.deepEqual(states(), ["lost", "lost"])
    assert.deepEqual(heavySlots(), [])
})
