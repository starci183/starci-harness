import { existsSync } from "node:fs"
import type { DatabaseSync } from "node:sqlite"
import { inTransaction, corePath, openCore } from "./ledger.js"
export const withCore = <T>(work: (db: DatabaseSync) => T, file?: string): T => {
    const db = openCore(file)
    try {
        return inTransaction(db, () => work(db))
    } finally {
        db.close()
    }
}

/** Reads the host store; with no core.sqlite yet nothing is created and `empty` is the answer. */
export const readCore = <T>(work: (db: DatabaseSync) => T, empty: T): T => (existsSync(corePath()) ? withCore(work) : empty)

/** A TEXT column as a string, null kept. */
export const textOf = (value: unknown): string | null => {
    if (value === null || value === undefined) return null
    return typeof value === "string" ? value : JSON.stringify(value)
}
