import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import test from "node:test"
import { machinePath, openMachine } from "../state/ledger.js"
import { corePath } from "./store.js"
import { withSlotStore } from "./slot-store.js"
import { legacyHeavyRows, loadHeavyRules } from "./heavy.js"

void test("slot writes stay in core, old running holders count and only durable metadata is imported once", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "store-split-"))
    const saved = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = dir
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(dir, { recursive: true, force: true })
    })
    const old = join(dir, "machine.sqlite")
    const previous = new DatabaseSync(old)
    previous.exec(`CREATE TABLE heavy_slots (id, pid, kind, label, cwd, state, at, weight);
        CREATE TABLE telegram_channel (id, chat_id, chat_name, connected_at, update_offset, bridge_pid);
        INSERT INTO telegram_channel VALUES (1, 'chat', 'name', '2026', 2, 12345);
        CREATE TABLE seats (id);`)
    previous.prepare("INSERT INTO heavy_slots VALUES ('active', ?, 'tsc', 'check', '.', 'running', '2026', 3)").run(process.pid)
    previous.close()
    const before = readFileSync(old)
    assert.equal(legacyHeavyRows(loadHeavyRules())[0]?.weight, 3)
    withSlotStore((db) => {
        assert.equal(db.prepare("SELECT count(*) AS n FROM lane_slots").get()?.n, 0)
        assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name IN ('seats','ledgers')").get(), undefined)
    })
    assert.equal(corePath(), join(dir, "core.sqlite"))
    assert.ok(existsSync(corePath()))
    assert.ok(!existsSync(machinePath()))
    const metadata = openMachine()
    try {
        const row = metadata.prepare("SELECT * FROM telegram_channel").get()
        assert.equal(row?.chat_id, "chat")
        assert.equal(row?.bridge_pid, null)
        assert.equal(metadata.prepare("SELECT name FROM sqlite_master WHERE name IN ('seats','heavy_slots','lane_slots')").get(), undefined)
        metadata.exec("DELETE FROM telegram_channel")
    } finally {
        metadata.close()
    }
    const again = openMachine()
    try {
        assert.equal(again.prepare("SELECT * FROM telegram_channel").get(), undefined)
    } finally {
        again.close()
    }
    assert.deepEqual(readFileSync(old), before)
})
