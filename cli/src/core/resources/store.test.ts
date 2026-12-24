import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import test from "node:test"
import { corePath, openCore } from "../../shared/state/ledger.js"
import { HOST_FILE } from "../../shared/state/schema.js"
import { retentionTriggers } from "../../shared/state/history.js"
import { ledgerOn } from "../../shared/heavy/ledger.js"
import { heavySlots } from "../../shared/heavy/pool.js"
import { bootMs, selfStartMs } from "../../shared/process-start.js"
import { withCore } from "../../shared/state/store.js"

void test("registry, locks and heavy accounting share one core database", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "core-store-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    withCore((db) => {
        db.prepare("INSERT INTO host_events (at, kind, subject, data_json) VALUES ('2026', 'probe', 'lock', '{}')").run()
    })
    assert.deepEqual(heavySlots(), [])
    const db = openCore()
    try {
        assert.equal(db.prepare("SELECT subject FROM host_events WHERE kind = 'probe'").get()?.subject, "lock")
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name)
        for (const table of ["runs", "lane_locks", "heavy_slots", "ledgers", "package_handoffs", "telegram_channel"]) assert.ok(tables.includes(table))
        for (const table of ["seats", "tickets", "workflows", "tasks", "supervisor_workers"]) assert.ok(!tables.includes(table))
    } finally {
        db.close()
    }
    assert.equal(corePath(), join(dir, HOST_FILE))
    assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".sqlite")), [HOST_FILE])
})

/** The store in `file`, whose history keeps only `keeps` rows on this connection's writes. */
const keeping = (file: string, keeps: NonNullable<Parameters<typeof retentionTriggers>[0]>): DatabaseSync => {
    const db = openCore(file)
    for (const [name, statement] of Object.entries(retentionTriggers(keeps))) db.exec(`DROP TRIGGER ${name}; ${statement}`)
    return db
}

void test("each history table drops its oldest rows as new ones are written, and no active row", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "retention-"))
    const file = join(dir, "store.sqlite")
    t.after(() => { rmSync(dir, { recursive: true, force: true }) })
    const memory = "INSERT OR REPLACE INTO heavy_history (project, job, peaks, mb, heap, family) VALUES ('p', ?, '[10,20,30,40,50]', 36, 0, 'f')"
    const event = "INSERT INTO host_events (at,kind,subject,data_json) VALUES ('now','heavy-memory',?, '{}')"
    const lock = "INSERT INTO slot_events (at,action,slot,by,evidence) VALUES ('now','taken',?,'pid','proof')"
    const writer = keeping(file, { host_events: 2, slot_events: 1, heavy_history: 2, runs: 5 })
    try {
        writer.exec("INSERT INTO heavy_slots (id, pid, pid_start, kind, label, cwd, state, at, root_id, priority, weight, page_mb) VALUES ('live', 1, 'then', 'tsc', 'live', '.', 'running', 'now', 'live', 0, 1, 0)")
        for (const key of ["a", "b", "c", "b", "d"]) for (const sql of [memory, event, lock]) writer.prepare(sql).run(key)
        assert.deepEqual(writer.prepare("SELECT subject FROM host_events ORDER BY id").all().map((x) => x.subject), ["b", "d"])
        assert.deepEqual(writer.prepare("SELECT slot FROM slot_events").all().map((x) => x.slot), ["d"])
        assert.deepEqual(writer.prepare("SELECT job FROM heavy_history ORDER BY rowid").all().map((x) => x.job), ["b", "d"])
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
    const file = join(dir, "store.sqlite")
    const db = keeping(file, { host_events: 2, slot_events: 2, heavy_history: 2, runs: 2 })
    t.after(() => {
        db.close()
        rmSync(dir, { recursive: true, force: true })
    })
    addRun(db, "old-running", "running")
    addRun(db, "old-queued", "queued")
    for (const id of ["a", "b", "c", "d", "e"]) addRun(db, id, "failed")
    assert.deepEqual(runIds(db), ["old-running", "old-queued", "d", "e"])
    for (const id of ["q1", "q2", "q3"]) addRun(db, id, "queued")
    assert.deepEqual(runIds(db), ["old-running", "old-queued", "d", "e", "q1", "q2", "q3"], "unfinished runs are not counted")
    db.prepare("UPDATE runs SET state = 'lost', ended_at = 'now' WHERE id = 'old-running'").run()
    addRun(db, "f", "queued")
    assert.deepEqual(runIds(db), ["old-queued", "d", "e", "q1", "q2", "q3", "f"], "a run that ended is history like the others")
})

void test("a run and a lock record the same boot, and a real sweep keeps a run that lives", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "runs-boot-"))
    const file = join(dir, "store.sqlite")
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
