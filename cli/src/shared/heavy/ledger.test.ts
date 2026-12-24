// The table of runs stays right when something dies. Every state is judged on the two processes a row names, the holder that opened it and the child that
// does the work, each by its pid, its start and the boot; the database itself refuses a change of a finished row. Each spec has a database of its own.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import test from "node:test"
import type { TestContext } from "node:test"
import { ledgerOn, provenGone, runsTable } from "./ledger.js"
import type { LedgerHost } from "./ledger.js"
import type { Figure, RunOpening, RunProcess } from "./types.js"

const BOOT = Date.parse("2026-12-24T00:00:00.000Z")
const START = BOOT + 3_600_000
const at = (ms: number): string => new Date(ms).toISOString()
const FIGURE: Figure = { mb: 1200, source: "history" }
const TSC: RunOpening = { kind: "tsc", label: "app check types be", cwd: "D:/lanes/x/be", lane: "x" }

interface Machine {
    bootMs: number
    /** The processes that run: pid to start. A null start is one the OS does not tell. */
    readonly live: Map<number, number | null>
    /** How many times the OS was asked for starts. */
    asked: number
    /** The OS does not answer. */
    mute: boolean
}

const storeIn = (dir: string): LedgerHost["transact"] => {
    const file = join(dir, "core.sqlite")
    return (work) => {
        const db = new DatabaseSync(file, { timeout: 30_000 })
        try {
            db.exec(`PRAGMA journal_mode = WAL; ${runsTable}; BEGIN IMMEDIATE`)
            try {
                const value = work(db)
                db.exec("COMMIT")
                return value
            } catch (error: unknown) {
                db.exec("ROLLBACK")
                throw error
            }
        } finally {
            db.close()
        }
    }
}

const fixture = (t: TestContext) => {
    const dir = mkdtempSync(join(tmpdir(), "starci-ledger-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    })
    const machine: Machine = { bootMs: BOOT, live: new Map<number, number | null>([[100, START]]), asked: 0, mute: false }
    const transact = storeIn(dir)
    const on = (holder: RunProcess = process(999)) =>
        ledgerOn({
            transact,
            runtimeDir: dir,
            projectOf: () => "app-1",
            self: () => holder,
            bootMs: () => machine.bootMs,
            startsOf: (pids) => {
                machine.asked += 1
                if (machine.mute) return undefined
                return new Map(pids.flatMap((pid) => { const start = machine.live.get(pid); return typeof start === "number" ? [[pid, start] as const] : [] }))
            },
            alive: (pid) => machine.live.has(pid),
            parentPid: 998,
        })
    const row = (id: string): Record<string, unknown> => transact((db) => db.prepare("SELECT * FROM runs WHERE id = ?").get(id)) ?? {}
    return { dir, machine, transact, on, row }
}

const process = (pid: number, startMs = START, bootMs = BOOT): RunProcess => ({ pid, startedAt: at(startMs), bootedAt: at(bootMs) })

void test("a run is written queued before it starts, then running with its child, then once with its end", (t) => {
    const { on, row, dir } = fixture(t)
    const ledger = on(process(100))
    const id = ledger.open({ ...TSC, parentId: "gate-row" }, FIGURE, "real")
    const queued = row(id)
    assert.deepEqual(
        [queued.state, queued.project, queued.kind, queued.lane, queued.mode, queued.parent_id, queued.pid, queued.pid_start, queued.boot, queued.reserved_mb, queued.figure_source, queued.log_path, queued.started_at, queued.ended_at],
        ["queued", "app-1", "tsc", "x", "real", "gate-row", 100, at(START), at(BOOT), 1200, "history", join(dir, "runs", `${id}.jsonl`), null, null],
    )
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 1 }), false, "a run that never ran cannot pass")
    assert.equal(ledger.start(id, process(200)), true)
    assert.equal(ledger.start(id, process(201)), false, "a second start changes nothing")
    assert.deepEqual([row(id).state, row(id).child_pid], ["running", 200])
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 1033.6 }), true)
    const done = row(id)
    assert.deepEqual([done.state, done.exit_code, done.peak_mb, done.reason], ["passed", 0, 1034, null])
    assert.match(String(done.ended_at), /Z$/u, "UTC")
    assert.equal(ledger.finish(id, { state: "failed", exitCode: 1, peakMb: 9 }), false)
    assert.deepEqual(row(id), done, "a final row never changes")
    assert.equal(ledger.finish("absent", { state: "failed", exitCode: 1, peakMb: null }), false)
})

void test("a run refused in the queue ends without having started, and a retry is a new row", (t) => {
    const { on, row } = fixture(t)
    const ledger = on()
    const first = ledger.open(TSC, FIGURE, "real")
    assert.equal(ledger.finish(first, { state: "failed", exitCode: null, peakMb: null, reason: "the command could not be started: ENOENT" }), true)
    assert.deepEqual([row(first).state, row(first).started_at, row(first).exit_code], ["failed", null, null])
    const second = ledger.open({ ...TSC, retryOf: first }, FIGURE, "real")
    assert.notEqual(second, first)
    assert.deepEqual([row(second).state, row(second).retry_of], ["queued", first])
})

void test("the history figure lands with the end of the run or not at all", (t) => {
    const { on, row, transact } = fixture(t)
    const ledger = on()
    transact((db) => {
        db.exec("CREATE TABLE figures (mb INTEGER)")
    })
    const figures = (): number => Number(transact((db) => db.prepare("SELECT count(*) AS n FROM figures").get())?.n)
    const learn = (db: DatabaseSync): void => {
        db.exec("INSERT INTO figures VALUES (7)")
    }
    const id = ledger.open(TSC, FIGURE, "real")
    ledger.start(id, process(200))
    assert.throws(() =>
        ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }, (db) => {
            learn(db)
            throw new Error("the figure is broken")
        }),
    )
    assert.deepEqual([row(id).state, figures()], ["running", 0], "both rolled back")
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }, learn), true)
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }, learn), false)
    assert.equal(figures(), 1, "a finish that changes no row records no figure")
})

void test("passed is exit 0 of a run that was not asked to measure only; the table refuses it from any writer", (t) => {
    const { on, row, transact } = fixture(t)
    const ledger = on()
    const id = ledger.open({ ...TSC, smokeOnly: true }, FIGURE, "smoke")
    ledger.start(id, process(200))
    assert.throws(() => ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }), /measure only/u)
    assert.throws(() => ledger.finish(id, { state: "passed", exitCode: 1, peakMb: 5 }), /exit 0 only/u)
    assert.throws(() => ledger.finish(id, { state: "lost", exitCode: null, peakMb: null }), /by sweep/u)
    assert.throws(() => transact((db) => db.prepare("UPDATE runs SET state = 'passed', exit_code = 0, ended_at = 'x' WHERE id = ?").run(id)), /CHECK/u)
    assert.equal(ledger.finish(id, { state: "measured", exitCode: 0, peakMb: 5 }), true)
    assert.equal(row(id).state, "measured")
    const real = ledger.open(TSC, FIGURE, "real")
    ledger.start(real, process(200))
    assert.throws(() => ledger.finish(real, { state: "measured", exitCode: 0, peakMb: 5 }), /only a smoke/u)
    assert.throws(() => transact((db) => db.prepare("UPDATE runs SET state = 'failed', ended_at = 'x' WHERE id = ?").run(id)), /only moves forward/u)
    assert.throws(() => transact((db) => db.prepare("UPDATE runs SET state = 'queued' WHERE id = ?").run(real)), /only moves forward/u)
    assert.throws(() => transact((db) => db.prepare("DELETE FROM runs WHERE id = ?").run(real)), /never deleted/u)
})

void test("a smoke stopped at its limit keeps its partial peak, and the real run that follows is another row", (t) => {
    const { on, row } = fixture(t)
    const ledger = on()
    const smoke = ledger.open(TSC, { mb: 8192, source: "cap" }, "smoke")
    ledger.start(smoke, process(200))
    assert.equal(ledger.finish(smoke, { state: "measured", exitCode: null, peakMb: 5400, reason: "smoke limit" }), true)
    const real = ledger.open({ ...TSC, retryOf: smoke }, { mb: 8100, source: "partial" }, "real")
    assert.deepEqual([row(smoke).state, row(smoke).exit_code, row(smoke).peak_mb, row(smoke).reason], ["measured", null, 5400, "smoke limit"])
    assert.deepEqual([row(real).mode, row(real).retry_of, row(real).figure_source], ["real", smoke, "partial"])
    // An automatic smoke that ends in time is a run like any other.
    const ended = ledger.open(TSC, { mb: 8192, source: "cap" }, "smoke")
    ledger.start(ended, process(200))
    assert.equal(ledger.finish(ended, { state: "passed", exitCode: 0, peakMb: 900 }), true)
})

void test("a holder that dies between the insert and the spawn leaves a queued row, lost once it is proven gone", (t) => {
    const { on, row, machine } = fixture(t)
    const ledger = on(process(100))
    const other = on()
    const id = ledger.open(TSC, FIGURE, "real")
    assert.equal(other.sweep(), 0, "its holder lives")
    machine.live.delete(100)
    assert.equal(other.sweep(), 1)
    assert.deepEqual([row(id).state, row(id).started_at, row(id).reason], ["lost", null, "holder pid 100 is not alive"])
    assert.equal(other.sweep(), 0, "once")
})

void test("a killed holder whose child goes on is still running; the row is lost when the child is gone too", (t) => {
    const { on, row, machine } = fixture(t)
    const ledger = on(process(100))
    const other = on()
    const id = ledger.open(TSC, FIGURE, "real")
    machine.live.set(200, START + 5000)
    ledger.start(id, process(200, START + 5000))
    machine.live.delete(100)
    assert.equal(other.sweep(), 0)
    assert.equal(row(id).state, "running", "the command does run")
    machine.live.delete(200)
    assert.equal(other.sweep(), 1)
    assert.equal(row(id).reason, "holder pid 100 is not alive; child pid 200 is not alive")
})

void test("a child that ended while its holder still measures is not lost, and its end is recorded", (t) => {
    const { on, row } = fixture(t)
    const ledger = on(process(100))
    const other = on()
    const id = ledger.open(TSC, FIGURE, "real")
    ledger.start(id, process(200))
    assert.equal(other.sweep(), 0, "pid 200 is gone, its holder is not")
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }), true)
    assert.equal(row(id).state, "passed")
})

void test("a finish after lost changes nothing", (t) => {
    const { on, row, machine } = fixture(t)
    const ledger = on(process(100))
    const other = on()
    const id = ledger.open(TSC, FIGURE, "real")
    ledger.start(id, process(200))
    machine.live.clear()
    assert.equal(other.sweep(), 1)
    const lost = row(id)
    assert.equal(ledger.finish(id, { state: "passed", exitCode: 0, peakMb: 5 }, () => assert.fail("no figure of a lost run")), false)
    assert.deepEqual(row(id), lost)
})

void test("a coordinator that dies while its children run is lost alone: each row is judged by its own processes", (t) => {
    const { on, row, machine } = fixture(t)
    const gate = on(process(100))
    const gateRow = gate.open({ kind: "gate", label: "lane gate", cwd: "D:/lanes/x", lane: "x" }, null, "coordinator")
    assert.equal(gate.start(gateRow), true, "a coordinator has no child of its own")
    assert.deepEqual([row(gateRow).reserved_mb, row(gateRow).figure_source, row(gateRow).child_pid], [0, null, null])
    // One child runs through a CLI process of its own, the other was started by the gate's process itself.
    machine.live.set(300, START).set(301, START).set(200, START)
    const nested = on(process(300))
    const nestedRow = nested.open({ ...TSC, parentId: gateRow }, FIGURE, "real")
    nested.start(nestedRow, process(301))
    const ownRow = gate.open({ ...TSC, parentId: gateRow }, FIGURE, "real")
    gate.start(ownRow, process(200))
    machine.live.delete(100)
    assert.equal(nested.sweep(), 1)
    assert.deepEqual([row(gateRow).state, row(nestedRow).state, row(ownRow).state], ["lost", "running", "running"])
    machine.live.delete(200)
    assert.equal(nested.sweep(), 1)
    assert.deepEqual([row(nestedRow).state, row(ownRow).state], ["running", "lost"])
    assert.equal(nested.finish(nestedRow, { state: "passed", exitCode: 0, peakMb: 5 }), true)
})

void test("a reused pid is another process; the same process is never taken for one", () => {
    const probe = (startMs: number | null, bootMs = BOOT) => ({ alive: () => true, startMs: () => startMs, bootMs: () => bootMs })
    assert.equal(provenGone(process(100), probe(START)), undefined)
    assert.match(provenGone(process(100), probe(START + 60_000)) ?? "", /now runs a process started/u)
    // The recorded start is read after the process began, seconds later on a full host: an earlier true start is the same process.
    assert.equal(provenGone(process(100), probe(START - 20_000)), undefined)
    // The clock was set ten seconds forward: the start and the boot read ten seconds later, both.
    assert.equal(provenGone(process(100), probe(START + 10_000, BOOT + 10_000)), undefined)
    assert.equal(provenGone(process(100), probe(null)), undefined, "a start the OS does not tell proves nothing")
})

void test("after a reboot a row is lost, also when its pid runs something else or does not tell its start", (t) => {
    const { on, row, machine } = fixture(t)
    const before = on()
    const gone = before.open(TSC, FIGURE, "real")
    machine.live.set(101, START).set(102, START)
    const reused = on(process(101)).open(TSC, FIGURE, "real")
    const silent = on(process(102)).open(TSC, FIGURE, "real")
    const later = BOOT + 86_400_000
    machine.bootMs = later
    machine.live.clear()
    machine.live.set(101, later + 60_000).set(102, null).set(500, later + 90_000)
    const after = on(process(500, later + 90_000, later))
    const own = after.open(TSC, FIGURE, "real")
    assert.equal(after.sweep(), 3)
    assert.deepEqual([gone, reused, silent, own].map((id) => row(id).state), ["lost", "lost", "lost", "queued"])
    assert.match(String(row(silent).reason), /this host booted/u)
})

void test("the drift of the boot reading, a clock set back and an OS that does not answer never make a live run lost", (t) => {
    const { on, row, machine } = fixture(t)
    // Its start is not told, so the boot is all there is to compare.
    machine.live.set(100, null)
    const id = on(process(100)).open(TSC, FIGURE, "real")
    const other = on()
    for (const drift of [900, -1500, 120_000, -120_000, 290_000, -7_200_000]) {
        machine.bootMs = BOOT + drift
        assert.equal(other.sweep(), 0, `the boot reads ${String(drift)} ms from the recorded one`)
    }
    machine.live.set(100, START + 60_000)
    machine.mute = true
    assert.equal(other.sweep(), 0, "a failed question is no proof")
    assert.equal(row(id).state, "queued")
    machine.mute = false
    assert.equal(other.sweep(), 1, "and is asked again")
})

void test("a sweep asks the OS once for all its rows, and never about this process or the one that waits for it", (t) => {
    const { on, machine } = fixture(t)
    const sweeper = on(process(999))
    machine.live.set(999, START).set(998, START)
    sweeper.open(TSC, FIGURE, "real")
    on(process(998)).open(TSC, FIGURE, "real")
    assert.deepEqual([sweeper.sweep(), machine.asked], [0, 0])
    for (let pid = 1; pid <= 20; pid += 1) {
        machine.live.set(pid, START).set(1000 + pid, START)
        const ledger = on(process(pid))
        ledger.start(ledger.open(TSC, FIGURE, "real"), process(1000 + pid))
    }
    assert.deepEqual([sweeper.sweep(), machine.asked], [0, 1])
    // A row of an earlier process with this pid is no row of this one.
    on(process(999, START - 3_600_000)).open(TSC, FIGURE, "real")
    assert.deepEqual([sweeper.sweep(), machine.asked], [1, 2])
})

void test("a living process is asked for its start once a minute, and its death is still seen at once", (t) => {
    const { on, machine } = fixture(t)
    const ledger = on()
    on(process(100)).open(TSC, FIGURE, "real")
    for (let poll = 0; poll < 5; poll += 1) assert.equal(ledger.sweep(), 0)
    assert.equal(machine.asked, 1)
    machine.live.clear()
    assert.equal(ledger.sweep(), 1)
})

void test("the texts of a row are redacted, on one line and short", (t) => {
    const { on, row } = fixture(t)
    const ledger = on()
    const token = `ghp_${"a1B2".repeat(10)}`
    const id = ledger.open({ ...TSC, label: `npm run x\n${token}` }, FIGURE, "real")
    ledger.finish(id, { state: "failed", exitCode: 1, peakMb: null, reason: `${"long ".repeat(200)}${token}` })
    assert.equal(row(id).label, "npm run x [redacted:github-token]")
    assert.ok(String(row(id).reason).length <= 500)
    assert.ok(!JSON.stringify(row(id)).includes("a1B2a1B2"))
})

/** A real CLI process on the store of `dir`: it runs `body` with `ledger`, `child` (a process that waits) and `say`. */
const holderProcess = (dir: string, body: string): ChildProcess => {
    const script = `
        import { spawn } from "node:child_process"
        import { DatabaseSync } from "node:sqlite"
        import { ledgerOn } from ${JSON.stringify(new URL("ledger.js", import.meta.url).href)}
        const boot = ${JSON.stringify(at(BOOT))}
        const transact = (work) => {
            const db = new DatabaseSync(${JSON.stringify(join(dir, "core.sqlite"))}, { timeout: 30000 })
            try {
                db.exec("BEGIN IMMEDIATE")
                const value = work(db)
                db.exec("COMMIT")
                return value
            } finally { db.close() }
        }
        const self = () => ({ pid: process.pid, startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(), bootedAt: boot })
        const ledger = ledgerOn({ transact, runtimeDir: ${JSON.stringify(dir)}, projectOf: () => "app-1", self, bootMs: () => Date.parse(boot), startsOf: () => undefined })
        const request = { kind: "tsc", label: "spec", cwd: "D:/x" }
        const figure = { mb: 1, source: "history" }
        const child = () => spawn(process.execPath, ["-e", "setTimeout(() => undefined, 60000)"], { stdio: "ignore", detached: true, windowsHide: true })
        const say = (value) => process.stdout.write(JSON.stringify(value) + "\\n")
        ${body}`
    return spawn(globalThis.process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true })
}

const firstLine = async (child: ChildProcess): Promise<string> => {
    let text = ""
    for await (const chunk of child.stdout ?? []) {
        text += String(chunk)
        if (text.includes("\n")) break
    }
    return text
}

/** This host's own answer about a pid. */
const really = (dir: string) => ledgerOn({ transact: storeIn(dir), runtimeDir: dir, projectOf: () => "app-1", self: () => process(globalThis.process.pid), bootMs: () => BOOT, startsOf: () => undefined })

void test("real processes: a holder killed outright leaves its child running, and the row is lost only after the child", async (t) => {
    const { dir, row } = fixture(t)
    const ledger = really(dir)
    assert.equal(ledger.sweep(), 0, "an empty table")
    const holder = holderProcess(
        dir,
        `const id = ledger.open(request, figure, "real")
        const work = child()
        ledger.start(id, { ...self(), pid: work.pid })
        say({ id, child: work.pid })
        setTimeout(() => undefined, 60000)`,
    )
    const { id, child } = JSON.parse(await firstLine(holder)) as { readonly id: string; readonly child: number }
    t.after(() => {
        try {
            globalThis.process.kill(child, "SIGKILL")
        } catch {
            // ended by the spec
        }
    })
    assert.equal(ledger.sweep(), 0)
    const exited = once(holder, "exit")
    holder.kill("SIGKILL")
    await exited
    assert.equal(ledger.sweep(), 0)
    assert.equal(row(id).state, "running")
    globalThis.process.kill(child, "SIGKILL")
    for (let tries = 0; tries < 100 && ledger.sweep() === 0; tries += 1) await new Promise((next) => setTimeout(next, 50))
    assert.equal(row(id).state, "lost")
})

void test("real processes: two writers that finish one row at the same moment, one wins and its row stands", async (t) => {
    const { dir, on, row } = fixture(t)
    const ledger = on()
    const ids = Array.from({ length: 20 }, () => {
        const id = ledger.open(TSC, FIGURE, "real")
        ledger.start(id, process(200))
        return id
    })
    const go = Date.now() + 1500
    const writer = (exitCode: number): ChildProcess =>
        holderProcess(
            dir,
            `while (Date.now() < ${String(go)}) { /* both start together */ }
            say(${JSON.stringify(ids)}.map((id) => ledger.finish(id, { state: "failed", exitCode: ${String(exitCode)}, peakMb: ${String(exitCode)} })))`,
        )
    const [one, two] = (await Promise.all([writer(1), writer(2)].map(firstLine))).map((line) => JSON.parse(line) as boolean[])
    ids.forEach((id, index) => {
        assert.notEqual(one?.[index], two?.[index], "exactly one of them finished it")
        const winner = one?.[index] === true ? 1 : 2
        assert.deepEqual([row(id).exit_code, row(id).peak_mb], [winner, winner])
    })
})
