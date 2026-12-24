import { runsTable } from "../heavy/ledger.js"
import { heavyTables } from "../heavy/tables.js"

/** How many of its newest rows each history table keeps. */
const KEEPS = { host_events: 50_000, slot_events: 10_000, heavy_history: 10_000, runs: 10_000 } as const

// An unfinished run is never history: it is neither counted nor removed.
const FINISHED = "runs WHERE state NOT IN ('queued', 'running')"

/** The statement that drops what a table holds past `kept` rows. The rows are only counted when holes from replaced profiles could matter. */
const excessOf = (table: string, kept: string): string => {
    if (table === "heavy_history") return `DELETE FROM heavy_history WHERE rowid = (SELECT min(rowid) FROM heavy_history) AND (SELECT count(*) FROM heavy_history) > ${kept};`
    if (table === "runs") return `DELETE FROM runs WHERE rowid IN (SELECT rowid FROM ${FINISHED} ORDER BY rowid LIMIT max(0, (SELECT count(*) FROM ${FINISHED}) - ${kept}));`
    return `DELETE FROM ${table} WHERE id <= NEW.id - ${kept};`
}

/** The triggers that drop the oldest rows of each history table as new ones are written, by name, so that nothing has to prune them. */
export const retentionTriggers = (keeps: Readonly<Record<keyof typeof KEEPS, number>> = KEEPS): Readonly<Record<string, string>> =>
    Object.fromEntries(Object.entries(keeps).map(([table, count]) => {
        const kept = String(count)
        // The smallest rowid is checked first.
        return [`retain_${table}`, `CREATE TRIGGER IF NOT EXISTS retain_${table} AFTER INSERT ON ${table}
        WHEN NEW.rowid - (SELECT min(rowid) FROM ${table}) >= ${kept}
        BEGIN ${excessOf(table, kept)} END;`]
    }))

export const historySchema = Object.values(heavyTables).map((statement) => `${statement};\n`).join("") + runsTable + Object.values(retentionTriggers()).join("\n")
