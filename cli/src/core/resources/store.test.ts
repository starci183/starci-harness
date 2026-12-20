import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { corePath, openCore } from "../state/ledger.js"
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
