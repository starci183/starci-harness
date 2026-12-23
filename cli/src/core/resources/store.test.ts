import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import test from "node:test"
import { corePath, inTransaction, openCore } from "../../shared/state/ledger.js"
import { trimHistory } from "../../shared/state/history.js"
import { candidateConfig } from "../config/runtime-config.js"
import { retentionLimits } from "./retention.js"
import { withSlotStore } from "./slot-store.js"
import { ledgerOn } from "../../shared/heavy/ledger.js"
import { heavySlots } from "../../shared/heavy/pool.js"
import { bootMs, selfStartMs } from "../../shared/process-start.js"
import { withCore } from "../../shared/state/store.js"

void test("registry, lane reservations and heavy accounting share one core database", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "core-store-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    withSlotStore((db) => {
        db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES ('2026', 'probe', 'slot', '{}')").run()
    })
    assert.deepEqual(heavySlots(), [])
    const db = openCore()
    try {
        assert.equal(db.prepare("SELECT subject FROM host_events WHERE kind = 'probe'").get()?.subject, "slot")
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name)
        for (const table of ["runs", "lane_slots", "heavy_slots", "ledgers", "package_handoffs", "telegram_channel"]) assert.ok(tables.includes(table))
        for (const table of ["seats", "tickets", "workflows", "tasks", "supervisor_workers"]) assert.ok(!tables.includes(table))
    } finally {
        db.close()
    }
    assert.equal(corePath(), join(dir, "core.sqlite"))
    assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".sqlite")), ["core.sqlite"])
})
void test("prune previews without writing, keeps active rows and bounds subsequent writes from other connections", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "retention-"))
    const file = join(dir, "core.sqlite")
    t.after(() => { rmSync(dir, { recursive: true, force: true }) })
    const limits = { hostEvents: 2, slotEvents: 1, memoryProfiles: 2, runs: 5 }
    const db = openCore(file)
    const memory = "INSERT OR REPLACE INTO heavy_history VALUES ('p', ?, '[10,20,30,40,50]', 36, 0)"
    const event = "INSERT INTO host_events (at,kind,subject,data_json) VALUES ('now','heavy-memory',?, '{}')"
    const slot = "INSERT INTO slot_events (at,action,slot,by,evidence) VALUES ('now','take',?,'pid','proof')"
    try {
        db.exec("CREATE TABLE heavy_slots(id TEXT PRIMARY KEY); INSERT INTO heavy_slots VALUES ('live')")
        for (const key of ["a", "b", "c"]) for (const sql of [memory, event, slot]) db.prepare(sql).run(key)
        const changes = (): unknown => db.prepare("SELECT total_changes() AS n").get()?.n
        const before = changes()
        assert.deepEqual(trimHistory(db, limits, false).map(x => x.excess), [1, 2, 1, 0])
        assert.equal(changes(), before)
        inTransaction(db, () => trimHistory(db, limits, true))
        assert.deepEqual(trimHistory(db, limits, false).map(x => x.excess), [0, 0, 0, 0])
    } finally {
        db.close()
    }
    const writer = openCore(file)
    try {
        writer.prepare(memory).run("b")
        for (const sql of [memory, event, slot]) writer.prepare(sql).run("d")
        assert.deepEqual(writer.prepare("SELECT subject FROM host_events ORDER BY id").all().map(x => x.subject), ["c", "d"])
        assert.deepEqual(writer.prepare("SELECT slot FROM slot_events").all().map(x => x.slot), ["d"])
        assert.deepEqual(writer.prepare("SELECT job FROM heavy_history ORDER BY rowid").all().map(x => x.job), ["b", "d"])
        assert.equal(writer.prepare("SELECT peaks FROM heavy_history WHERE job='b'").get()?.peaks, "[10,20,30,40,50]")
        assert.equal(writer.prepare("SELECT id FROM heavy_slots").get()?.id, "live")
    } finally {
        writer.close()
    }
})

/** A row of `runs` written as a CLI process would, in the state given. */
const addRun = (db: DatabaseSync, id: string, state: "queued" | "running" | "failed"): void => {
    db.prepare(
        `INSERT INTO runs (id, project, cwd, kind, label, mode, state, pid, pid_start, boot, reserved_mb, log_path, queued_at, ended_at)
         VALUES (?, 'p', 'D:/x', 'tsc', 'tsc', 'real', ?, 1, 'start', 'boot', 1, 'log', 'now', ?)`,
    ).run(id, state, state === "failed" ? "now" : null)
}
const runIds = (db: DatabaseSync): unknown[] => db.prepare("SELECT id FROM runs ORDER BY rowid").all().map((row) => row.id)

void test("retention keeps the newest finished runs and every unfinished one, however old", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "retention-runs-"))
    const db = openCore(join(dir, "core.sqlite"))
    t.after(() => {
        db.close()
        rmSync(dir, { recursive: true, force: true })
    })
    const limits = { hostEvents: 2, slotEvents: 2, memoryProfiles: 2, runs: 2 }
    addRun(db, "old-running", "running")
    addRun(db, "old-queued", "queued")
    for (const id of ["a", "b", "c", "d"]) addRun(db, id, "failed")
    const runs = (execute: boolean): unknown => trimHistory(db, limits, execute).find((row) => row.table === "runs")
    assert.deepEqual(runs(false), { table: "runs", before: 4, limit: 2, excess: 2, remaining: 4 })
    assert.deepEqual(runs(true), { table: "runs", before: 4, limit: 2, excess: 2, remaining: 2 })
    assert.deepEqual(runIds(db), ["old-running", "old-queued", "c", "d"])
    // From here the trigger holds the limit on every insert.
    addRun(db, "e", "failed")
    assert.deepEqual(runIds(db), ["old-running", "old-queued", "d", "e"])
    for (const id of ["q1", "q2", "q3"]) addRun(db, id, "queued")
    assert.deepEqual(runIds(db), ["old-running", "old-queued", "d", "e", "q1", "q2", "q3"], "unfinished runs are not counted")
    db.prepare("UPDATE runs SET state = 'lost', ended_at = 'now' WHERE id = 'old-running'").run()
    addRun(db, "f", "queued")
    assert.deepEqual(runIds(db), ["old-queued", "d", "e", "q1", "q2", "q3", "f"], "a run that ended is history like the others")
})

void test("a run and a lane slot record the same boot, and a real sweep keeps a run that lives", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "runs-boot-"))
    const file = join(dir, "core.sqlite")
    t.after(() => { rmSync(dir, { recursive: true, force: true }) })
    // The holder is the process that runs this spec, asked about as a stranger: by the OS's own answer for its start.
    const holder = { pid: process.pid, startedAt: new Date(selfStartMs()).toISOString(), bootedAt: new Date(bootMs()).toISOString() }
    const ledger = (self: typeof holder) => ledgerOn({ transact: (work) => withCore(work, file), runtimeDir: dir, projectOf: () => "p", self: () => self, bootMs, parentPid: 0 })
    const id = ledger(holder).open({ kind: "tsc", label: "tsc", cwd: dir }, null, "real")
    assert.equal(ledger({ ...holder, pid: 0 }).sweep(), 0)
    const row = withCore((db) => db.prepare("SELECT state, boot FROM runs WHERE id = ?").get(id), file)
    assert.equal(row?.state, "queued")
    assert.ok(Math.abs(Date.parse(String(row.boot)) - bootMs()) <= 2000, "one reading, so the two rows differ by its rounding at most")
})

/** What a CLI of before the runs table does to the store at every open, copied from that version. It is the past: it never changes with this one. */
const OLD_OPEN = `
CREATE TABLE IF NOT EXISTS core_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO core_meta (key, value) VALUES ('version', '1') ON CONFLICT(key) DO NOTHING;
CREATE TABLE IF NOT EXISTS host_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, data_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS slot_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, slot TEXT NOT NULL, holder TEXT,
    pid INTEGER, child_pid INTEGER, command TEXT, by TEXT NOT NULL, evidence TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS retain_host_events AFTER INSERT ON host_events
        WHEN NEW.rowid - (SELECT min(rowid) FROM host_events) >= COALESCE((SELECT CAST(value AS INTEGER) FROM core_meta WHERE key='retention.hostEvents' AND CAST(value AS INTEGER)>0),50000)
        BEGIN DELETE FROM host_events WHERE id <= NEW.id - COALESCE((SELECT CAST(value AS INTEGER) FROM core_meta WHERE key='retention.hostEvents' AND CAST(value AS INTEGER)>0),50000); END;`

void test("a CLI that does not know the runs table shares the store with one that does", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "old-cli-"))
    const file = join(dir, "core.sqlite")
    const old = new DatabaseSync(file, { timeout: 30_000 })
    old.exec(`PRAGMA journal_mode = WAL;${OLD_OPEN}`)
    const event = old.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES ('now', 'heavy-memory', ?, '{}')")
    event.run("before")
    // The new CLI opens the same file while the old one has it open, and both go on writing in turn.
    const current = openCore(file)
    t.after(() => {
        current.close()
        old.close()
        rmSync(dir, { recursive: true, force: true })
    })
    addRun(current, "one", "queued")
    event.run("beside")
    old.exec(OLD_OPEN)
    inTransaction(current, () => {
        addRun(current, "two", "running")
    })
    event.run("after")
    assert.deepEqual(old.prepare("SELECT subject FROM host_events ORDER BY id").all().map((row) => row.subject), ["before", "beside", "after"])
    assert.equal(old.prepare("SELECT value FROM core_meta WHERE key = 'version'").get()?.value, "1", "no version that an old CLI would refuse")
    assert.deepEqual(runIds(current), ["one", "two"])
})

void test("an invalid history cap cannot erase telemetry", () => {
    for (const n of [0, -2, 0.5, "9", null]) {
        assert.throws(() => candidateConfig.run({ name: "retention.yaml", data: { hostEvents: n } }, retentionLimits), /retention.yaml/u)
    }
})
