import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { connect, inTransaction, machinePath } from "../../harness/ledger.js"

/** All CLI copies share the same resource ledger, separate from project metadata. */
export const corePath = (): string => join(dirname(machinePath()), "core.sqlite")

export const withCore = <T>(work: (db: DatabaseSync) => T, file = corePath()): T => {
    mkdirSync(dirname(file), { recursive: true })
    const db = connect(file)
    try {
        db.exec(`CREATE TABLE IF NOT EXISTS host_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, data_json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS slot_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, slot TEXT NOT NULL, holder TEXT,
            pid INTEGER, child_pid INTEGER, command TEXT, by TEXT NOT NULL, evidence TEXT NOT NULL);`)
        return inTransaction(db, () => work(db))
    } finally {
        db.close()
    }
}
