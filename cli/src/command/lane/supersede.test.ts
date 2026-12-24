// A new gate of a lane ends the lane's running gate and takes its lock back (command/lane/supersede.ts), on a host store of this file's own.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { hostname, tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { withCore } from "../../shared/state/store.js"
import { insertLock, lockRows } from "../../shared/state/lock-store.js"
import { gateLock } from "../../shared/state/locks.js"
import type { HostProbe } from "../../shared/state/locks.js"
import { cancelLaneGate } from "./supersede.js"

void test("a new gate of a lane kills the process tree of its running one and drops its lock; another lane's gate, its own and a dead one are left", () => {
    const dir = mkdtempSync(join(tmpdir(), "lane-supersede-"))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    try {
        const now = Date.now()
        const iso = (ms: number): string => new Date(ms).toISOString()
        const hold = (lane: string, pid: number): void => {
            const row = { id: gateLock(lane), lane, pid, pidStart: iso(now - 1000), childPid: null, command: "lane gate", cwd: dir, boot: iso(now - 3_600_000), host: hostname(), takenAt: iso(now) }
            assert.ok(withCore((db) => insertLock(db, row)))
        }
        hold("lane-x", 111)
        hold("lane-y", 222)
        hold("lane-z", process.pid)
        const probe: HostProbe = { bootMs: now - 3_600_000, hostname: hostname(), alive: () => true, startMs: () => now - 1000 }
        const killed: number[] = []
        assert.equal(cancelLaneGate("lane-x", process.pid, (pid) => killed.push(pid) > 0, probe), 111)
        assert.deepEqual(killed, [111])
        assert.deepEqual(withCore(lockRows).map((row) => row.id), ["gate:lane-y", "gate:lane-z"])
        const never = (): boolean => assert.fail("nothing is killed")
        assert.equal(cancelLaneGate("lane-z", process.pid, never, probe), undefined, "its own")
        assert.equal(cancelLaneGate("lane-y", process.pid, never, { ...probe, alive: () => false }), undefined, "the next take drops the lock of a dead one")
        assert.equal(cancelLaneGate("lane-none", process.pid, never, probe), undefined)
    } finally {
        if (before === undefined) Reflect.deleteProperty(process.env, "STARCI_LOCAL_ROOT")
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(dir, { recursive: true, force: true })
    }
})
