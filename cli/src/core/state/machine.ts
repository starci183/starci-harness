import { existsSync } from "node:fs"
import type { DatabaseSync } from "node:sqlite"
import { inTransaction, machinePath, openMachine } from "./ledger.js"
export const withMachine = <T>(work: (db: DatabaseSync) => T, file?: string): T => {
    const db = openMachine(file)
    try {
        return inTransaction(db, () => work(db))
    } finally {
        db.close()
    }
}

/** Reads the host store; with no harness.sqlite yet nothing is created and `empty` is the answer. */
export const readMachine = <T>(work: (db: DatabaseSync) => T, empty: T): T => (existsSync(machinePath()) ? withMachine(work) : empty)

/** A TEXT column as a string, null kept. */
export const textOf = (value: unknown): string | null => {
    if (value === null || value === undefined) return null
    return typeof value === "string" ? value : JSON.stringify(value)
}
