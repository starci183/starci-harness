import type { DatabaseSync } from "node:sqlite"
import { runsTable } from "../heavy/ledger.js"

/** How many rows each history table keeps when .config/retention.yaml says nothing (core/config/defaults.ts carries it as that file's default). */
export const retentionDefaults = { hostEvents: 50000, slotEvents: 10000, memoryProfiles: 10000, runs: 10000 } as const
const defaults = retentionDefaults
export type HistoryLimits = Record<keyof typeof defaults, number>
export const profileTable = "CREATE TABLE IF NOT EXISTS heavy_history (project TEXT NOT NULL, job TEXT NOT NULL, peaks TEXT NOT NULL, mb INTEGER NOT NULL, heap INTEGER NOT NULL, PRIMARY KEY(project, job))"
const tables = [
    ["host_events", "hostEvents"],
    ["slot_events", "slotEvents"],
    ["heavy_history", "memoryProfiles"],
    ["runs", "runs"],
] as const
// An unfinished run is never history: it is neither counted nor removed.
const finished = "state NOT IN ('queued', 'running')"
const rowsOf = (table: string): string => (table === "runs" ? `runs WHERE ${finished}` : table)

// Shared by every writer, including older CLIs. Never put a machine-supplied value in SQL text.
// Check the smallest rowid first. Only count if holes from profile replacements could matter.
export const historySchema = profileTable + ";\n" + runsTable + tables.map(([table, key]) => {
    const cap = `COALESCE((SELECT CAST(value AS INTEGER) FROM core_meta WHERE key='retention.${key}' AND CAST(value AS INTEGER)>0),${String(defaults[key])})`
    const excess = table === "heavy_history"
        ? `DELETE FROM heavy_history WHERE rowid = (SELECT min(rowid) FROM heavy_history) AND (SELECT count(*) FROM heavy_history) > ${cap};`
        : table === "runs"
            ? `DELETE FROM runs WHERE rowid IN (SELECT rowid FROM ${rowsOf(table)} ORDER BY rowid LIMIT max(0, (SELECT count(*) FROM ${rowsOf(table)}) - ${cap}));`
            : `DELETE FROM ${table} WHERE id <= NEW.id - ${cap};`
    return `CREATE TRIGGER IF NOT EXISTS retain_${table} AFTER INSERT ON ${table}
        WHEN NEW.rowid - (SELECT min(rowid) FROM ${table}) >= ${cap}
        BEGIN ${excess} END;`
}).join("\n")

/** Called under the host write lock for execution or in a read-only connection for preview. */
export const trimHistory = (db: DatabaseSync, limits: HistoryLimits, execute: boolean): { table: string; before: number; limit: number; excess: number; remaining: number }[] => tables.map(([table, key]) => {
    const limit = limits[key]
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError(key)
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
    const before = exists ? Number(db.prepare(`SELECT count(*) AS n FROM ${rowsOf(table)}`).get()?.n) : 0
    const excess = Math.max(0, before - limit)
    if (execute) {
        db.prepare("INSERT OR REPLACE INTO core_meta (key, value) VALUES (?, ?)").run("retention." + key, String(limit))
        if (excess > 0) db.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${rowsOf(table)} ORDER BY rowid LIMIT ?)`).run(excess)
    }
    return { table, before, limit, excess, remaining: execute ? before - excess : before }
})
