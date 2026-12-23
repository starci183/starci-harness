import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { corePath, inTransaction, openCore } from "../../shared/state/ledger.js"
import { trimHistory } from "../../shared/state/history.js"
import { candidateConfig } from "../config/runtime-config.js"
import { retentionLimits } from "./retention.js"
import { withSlotStore } from "./slot-store.js"
import { heavySlots, loadHeavyRules } from "./heavy.js"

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
    assert.deepEqual(heavySlots(loadHeavyRules()), [])
    const db = openCore()
    try {
        assert.equal(db.prepare("SELECT subject FROM host_events WHERE kind = 'probe'").get()?.subject, "slot")
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name)
        for (const table of ["lane_slots", "heavy_slots", "ledgers", "package_handoffs", "telegram_channel"]) assert.ok(tables.includes(table))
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
    const limits = { hostEvents: 2, slotEvents: 1, memoryProfiles: 2 }
    const db = openCore(file)
    const memory = "INSERT OR REPLACE INTO heavy_history VALUES ('p', ?, '[10,20,30,40,50]', 36, 0)"
    const event = "INSERT INTO host_events (at,kind,subject,data_json) VALUES ('now','heavy-memory',?, '{}')"
    const slot = "INSERT INTO slot_events (at,action,slot,by,evidence) VALUES ('now','take',?,'pid','proof')"
    try {
        db.exec("CREATE TABLE heavy_slots(id TEXT PRIMARY KEY); INSERT INTO heavy_slots VALUES ('live')")
        for (const key of ["a", "b", "c"]) for (const sql of [memory, event, slot]) db.prepare(sql).run(key)
        const changes = (): unknown => db.prepare("SELECT total_changes() AS n").get()?.n
        const before = changes()
        assert.deepEqual(trimHistory(db, limits, false).map(x => x.excess), [1, 2, 1])
        assert.equal(changes(), before)
        inTransaction(db, () => trimHistory(db, limits, true))
        assert.deepEqual(trimHistory(db, limits, false).map(x => x.excess), [0, 0, 0])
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

void test("an invalid history cap cannot erase telemetry", () => {
    for (const n of [0, -2, 0.5, "9", null]) {
        assert.throws(() => candidateConfig.run({ name: "retention.yaml", data: { hostEvents: n } }, retentionLimits), /retention.yaml/u)
    }
})
