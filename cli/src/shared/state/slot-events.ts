import type { DatabaseSync } from "node:sqlite"
import { now } from "./ledger.js"
import { withCore } from "./store.js"

/** One event of a lock or of a row of the pool. */
export interface SlotEvent {
    readonly action: "taken" | "released" | "reclaimed" | "killed"
    /** What it happened to: the name of a lock, `heavy <id>` of a row of the pool. */
    readonly slot: string
    readonly holder?: string | null
    readonly pid?: number | null
    readonly childPid?: number | null
    readonly command?: string | null
    readonly by: string
    readonly evidence: string
}

/** Appends one event inside an open store. */
export const logEvent = (db: DatabaseSync, event: SlotEvent): void => {
    db.prepare("INSERT INTO slot_events (at, action, slot, holder, pid, child_pid, command, by, evidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
        now(),
        event.action,
        event.slot,
        event.holder ?? null,
        event.pid ?? null,
        event.childPid ?? null,
        event.command ?? null,
        event.by,
        event.evidence,
    )
}

/** Appends one event on its own; never fails the caller (the log is a record, the slot change already stands). */
export const recordEvent = (event: SlotEvent): void => {
    try {
        withCore((db) => {
            logEvent(db, event)
        })
    } catch {
        // a busy or unreadable store loses one log line, never a release
    }
}
