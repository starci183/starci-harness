// The locks of a host on a store of this file's own: what they exclude and what they never count, that a lock goes with its process, and that a kill is proven.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess, ChildProcessByStdio } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Readable } from "node:stream"
import test from "node:test"
import { pathToFileURL } from "node:url"
import { recentEvents } from "./lock-store.js"
import type { LockRow } from "./lock-store.js"
import { STACK_LOCK, gateLock, heldLocks, installLock, judgeHolder, killLock, liveProbe, releaseLaneLocks, withLock } from "./locks.js"
import type { HostProbe } from "./locks.js"

const root = mkdtempSync(join(tmpdir(), "starci-locks-"))
const before = process.env.STARCI_LOCAL_ROOT
process.env.STARCI_LOCAL_ROOT = root
const others = new Set<ChildProcess>()
test.after(() => {
    for (const one of others) one.kill("SIGKILL")
    if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
    else process.env.STARCI_LOCAL_ROOT = before
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const module = JSON.stringify(pathToFileURL(join(import.meta.dirname, "locks.js")).href)
const ids = (): string[] => heldLocks().map((row) => row.id)

/** Another process that holds the lock `id` for `lane` and says so; what it does then is `then`. */
const holding = async (id: string, lane: string, then = "setInterval(() => {}, 1000); await new Promise(() => {})"): Promise<ChildProcessByStdio<null, Readable, null>> => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", `const m = await import(${module}); await m.withLock(${JSON.stringify(root)}, ${JSON.stringify(id)}, { lane: ${JSON.stringify(lane)}, command: "its work" }, async () => { console.log("held"); ${then} })`], { stdio: ["ignore", "pipe", "inherit"] })
    others.add(child)
    await new Promise<void>((settle) => { child.stdout.once("data", () => { settle() }) })
    return child
}
const ended = (child: ChildProcess): Promise<unknown> => new Promise((settle) => { if (child.exitCode !== null || child.signalCode !== null) settle(null); else child.once("exit", settle) })
const end = async (child: ChildProcess): Promise<void> => {
    child.kill("SIGKILL")
    await ended(child)
}

void test("twelve gates of twelve lanes and twelve installs of twelve folders hold their locks together: a lock counts nothing", async () => {
    const names = Array.from({ length: 12 }, (_, at) => [gateLock(`lane-${String(at)}`), installLock(join(root, `app-${String(at)}`))]).flat()
    let most = 0
    let up = 0
    await Promise.all(names.map((id) => withLock(root, id, { lane: undefined, waitSeconds: 0 }, async () => {
        up += 1
        while (up < names.length) await new Promise((settle) => setTimeout(settle, 5))
        most = Math.max(most, ids().length)
    })))
    assert.equal(most, 24)
    assert.deepEqual(ids(), [])
})

void test("a second install in one folder waits for the first, by whatever path it comes, and names the id that starci lane kill takes", async () => {
    const folder = join(root, "one-app")
    mkdirSync(folder)
    symlinkSync(folder, join(root, "same-app"), "junction")
    const id = installLock(folder)
    assert.equal(installLock(join(root, "same-app")), id)
    assert.notEqual(installLock(join(root, "worktree-of-it")), id)
    const other = await holding(id, "first")
    const said: string[] = []
    await assert.rejects(withLock(root, id, { lane: "second", waitSeconds: 1, say: (line) => said.push(line) }, () => assert.fail("it is held")), (error: Error) => (error as { code?: string }).code === "LOCK_BUSY" && /held by lane first under pid \d+ .*\(its work\); starci lane kill install:/u.test(error.message))
    assert.match(said.join(), /^waiting: the lock install:/u)
    await end(other)
    await withLock(root, id, { lane: "second", waitSeconds: 0 }, () => Promise.resolve())
})

void test("a lock taken again under its own holder goes with the first, and one whose work fails is let go", async () => {
    await withLock(root, STACK_LOCK, { lane: "x" }, async (first) => {
        assert.equal(first.already, false)
        await withLock(root, STACK_LOCK, { lane: "x", waitSeconds: 0 }, (second) => {
            assert.equal(second.already, true)
            return Promise.resolve()
        })
        assert.deepEqual(ids(), [STACK_LOCK])
    })
    await assert.rejects(withLock(root, STACK_LOCK, { lane: "x" }, () => Promise.reject(new Error("boom"))), /boom/u)
    assert.deepEqual(ids(), [])
})

void test("a lock names its process and its child, and each take and release is logged", async () => {
    const seen = await withLock(root, STACK_LOCK, { lane: "row-lane", command: "docker compose up" }, (held) => {
        held.spawned(4242)
        return Promise.resolve(heldLocks()[0])
    })
    assert.deepEqual([seen?.pid, seen?.childPid, seen?.command, seen?.lane, seen?.judged.state], [process.pid, 4242, "docker compose up", "row-lane", "held"])
    assert.deepEqual(recentEvents(50).filter((event) => event.holder === "row-lane").map((event) => event.action), ["taken", "released"])
})

void test("the next take drops the lock of a process that was killed", async () => {
    const other = await holding(gateLock("crash"), "crash")
    assert.deepEqual(ids(), [gateLock("crash")])
    await end(other)
    assert.equal(heldLocks()[0]?.judged.state, "dead")
    const said: string[] = []
    await withLock(root, STACK_LOCK, { lane: "other", say: (line) => said.push(line) }, () => {
        assert.deepEqual(ids(), [STACK_LOCK])
        return Promise.resolve()
    })
    assert.match(said.join(), /took the lock gate:crash back from a holder that is gone: pid \d+ is not alive/u)
})

void test("a process that exits or is signalled at its work lets its lock go", async () => {
    for (const how of ["process.exit(3)", "process.emit('SIGINT'); await new Promise(() => {})"]) {
        const other = await holding(STACK_LOCK, "exits", how)
        await ended(other)
        assert.deepEqual(ids(), [], how)
    }
})

void test("a lane that is done lets every lock of its own go and no other's", async () => {
    const all = await Promise.all([holding(gateLock("lane-a"), "lane-a"), holding(installLock(join(root, "a")), "lane-a"), holding(gateLock("lane-b"), "lane-b")])
    assert.equal(releaseLaneLocks("lane-a", "lane remove").length, 2)
    assert.deepEqual(ids(), [gateLock("lane-b")])
    assert.equal(recentEvents(50).filter((event) => event.action === "released" && event.by === "lane remove").length, 2)
    await Promise.all(all.map(end))
})

/** A host whose boot and pids are given, so each judgement is exact. */
const probeOf = (over: Partial<HostProbe>): HostProbe => ({ bootMs: Date.parse("2026-11-25T06:00:00Z"), hostname: "box", alive: () => false, startMs: () => null, ...over })

void test("a holder is judged on evidence: a pid that is gone or reused, or another boot, is gone; age and another host say nothing", () => {
    const row: LockRow = { id: STACK_LOCK, lane: "lane-r", pid: 4242, pidStart: "2026-11-26T08:59:00.000Z", childPid: null, command: "x", cwd: "D:/lanes", boot: "2026-11-25T06:00:00.000Z", host: "box", takenAt: "2026-11-26T09:00:00.000Z" }
    const started = (at: string): HostProbe => probeOf({ alive: () => true, startMs: () => Date.parse(at) })
    const reused = judgeHolder(row, started("2026-11-26T11:30:00Z"))
    assert.equal(reused.state, "reused")
    assert.match(reused.evidence, /pid 4242 now runs a process started 2026-11-26T11:30:00.000Z, not the holder started 2026-11-26T08:59:00.000Z/u)
    assert.deepEqual([judgeHolder(row, started("2026-11-26T08:59:01Z")).state, judgeHolder(row, started("2026-11-26T08:59:01Z")).proven], ["held", true])
    assert.equal(judgeHolder(row, probeOf({})).state, "dead")
    const unread = probeOf({ alive: () => true })
    assert.deepEqual([judgeHolder(row, unread).state, judgeHolder(row, unread).proven], ["held", false])
    assert.equal(judgeHolder({ ...row, boot: "2026-11-20T06:00:00.000Z" }, unread).state, "rebooted")
    assert.equal(judgeHolder({ ...row, host: "elsewhere" }, probeOf({})).state, "held", "a pid of another host says nothing here")
})

void test("a kill ends the holder's process tree only when its start proves it, drops the lock and logs it", async () => {
    const other = await holding(STACK_LOCK, "kill-lane")
    const row = heldLocks()[0]
    assert.ok(row !== undefined && row.pid === other.pid)
    const base = liveProbe()
    const started = Date.parse(row.pidStart)
    const never = (): boolean => assert.fail("nothing is killed")
    const asked = (startMs: number | null, execute: boolean, kill: (pid: number) => boolean) => killLock(STACK_LOCK, { execute, by: "spec", probe: { ...base, startMs: () => startMs }, kill })
    const refusedAs = (code: string) => (error: Error & { code?: string }): boolean => error.code === code
    assert.throws(() => asked(started + 600_000, true, never), refusedAs("LANE_KILL_REUSED"))
    assert.throws(() => asked(null, true, never), refusedAs("LANE_KILL_UNPROVEN"))
    assert.deepEqual([asked(started, false, never)?.target, asked(started, false, never)?.killed], [row.pid, false])
    const done = asked(started, true, (pid) => { assert.equal(pid, row.pid); return other.kill("SIGKILL") })
    assert.equal(done?.killed, true)
    assert.deepEqual(ids(), [])
    assert.ok(recentEvents(10).some((event) => event.action === "killed" && event.pid === row.pid && event.by === "spec"))
    assert.equal(asked(started, true, never), undefined, "nothing holds it any more")
    await ended(other)
})
