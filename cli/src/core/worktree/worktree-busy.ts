import { resolve } from "node:path"
import type { DatabaseSync } from "node:sqlite"
import { now, openExistingLedger } from "../../shared/state/ledger.js"
import { trimEndChars } from "../../shared/trim.js"

/** Worktree custody events share the project ledger with the busy retry records. */
export const recordWorktreeEvent = (db: DatabaseSync, kind: string, subject: string | null, data: unknown): void => {
    db.prepare("INSERT INTO events (at, kind, subject, data_json) VALUES (?, ?, ?, ?)").run(now(), kind, subject, JSON.stringify(data))
}

export const BUSY_EVENT = "worktree-remove-busy"

/** The event that ends a busy record: the folder was removed, or is gone. */
export const BUSY_CLEARED_EVENT = "worktree-remove-busy-cleared"

/** The first retry waits this long; each later one twice the previous, up to BUSY_BACKOFF_MAX_MS. */
const BUSY_BACKOFF_BASE_MS = 60_000

const BUSY_BACKOFF_MAX_MS = 60 * 60_000

/** What the host says when a folder or a file in it is held: Node's and git's words on Windows and POSIX. */
const BUSY = /\bEBUSY\b|\bEPERM\b|\bEACCES\b|resource busy|device or resource busy|permission denied|being used by another process|access is denied|open in another program|WORKTREE_TURN_BUSY/i

/** True when a removal failure reads as the folder being held, not as a missing or invalid worktree. */
export const isBusyFailure = (detail: string): boolean => BUSY.test(detail)

/** One left removal: the folder, the repository it is removed from, its owner and kind, the attempt it is at and when it is next due. */
export interface BusyRecord {
    readonly path: string
    readonly repo: string
    readonly owner: string | null
    readonly kind: string
    readonly attempt: number
    readonly nextAt: string
    readonly detail: string
    /** Who held the folder at this attempt, or what was tried to name its holder. */
    readonly holders: string
}

/** The subject a folder's busy events are kept under: one spelling of the path, whatever slashes or case a caller used. */
export const busySubject = (path: string): string => {
    const slashed = trimEndChars(resolve(path).replaceAll("\\", "/"), "/")
    return process.platform === "win32" ? slashed.toLowerCase() : slashed
}

const BUSY_KINDS = [BUSY_EVENT, BUSY_CLEARED_EVENT]

const asRecord = (data: unknown): BusyRecord | undefined => {
    if (typeof data !== "object" || data === null) return undefined
    const row = data as Record<string, unknown>
    if (typeof row.path !== "string" || typeof row.repo !== "string" || typeof row.nextAt !== "string") return undefined
    return {
        path: row.path,
        repo: row.repo,
        owner: typeof row.owner === "string" ? row.owner : null,
        kind: typeof row.kind === "string" ? row.kind : "orphan",
        attempt: typeof row.attempt === "number" ? row.attempt : 1,
        nextAt: row.nextAt,
        detail: typeof row.detail === "string" ? row.detail : "",
        holders: typeof row.holders === "string" ? row.holders : "",
    }
}

/** The open busy record of a folder: its newest busy event, unless a clear came after it. */
export const busyRecordOf = (db: DatabaseSync, path: string): BusyRecord | undefined => {
    const row = db.prepare(`SELECT kind, data_json FROM events WHERE subject = ? AND kind IN (?, ?) ORDER BY id DESC LIMIT 1`).get(busySubject(path), ...BUSY_KINDS)
    return row?.kind === BUSY_EVENT ? asRecord(JSON.parse(String(row.data_json))) : undefined
}

/** Every open busy record of a ledger. */
export const openBusyRecords = (db: DatabaseSync): BusyRecord[] =>
    db
        .prepare(`SELECT e.data_json FROM events e WHERE e.kind = ? AND e.id = (SELECT MAX(id) FROM events l WHERE l.subject = e.subject AND l.kind IN (?, ?))`)
        .all(BUSY_EVENT, ...BUSY_KINDS)
        .flatMap((row) => {
            const record = asRecord(JSON.parse(String(row.data_json)))
            return record === undefined ? [] : [record]
        })

/** True when a busy record's backoff has run out, so a retry is due. */
export const busyDue = (record: BusyRecord, at: number = Date.now()): boolean => Date.parse(record.nextAt) <= at

const backoffMs = (attempt: number): number => Math.min(BUSY_BACKOFF_BASE_MS * 2 ** Math.max(0, attempt - 1), BUSY_BACKOFF_MAX_MS)

/** Ends a folder's busy record, if it has one. */
export const clearBusy = (db: DatabaseSync, path: string, how: string): void => {
    if (busyRecordOf(db, path) !== undefined) recordWorktreeEvent(db, BUSY_CLEARED_EVENT, busySubject(path), { path, how })
}

/** Record a held folder with bounded retry backoff. */
export const recordBusy = (root: string, removal: Omit<BusyRecord, "attempt" | "nextAt">): BusyRecord => {
    const db = openExistingLedger(root)
    try {
        const previous = db === undefined ? undefined : busyRecordOf(db, removal.path)
        const attempt = (previous?.attempt ?? 0) + 1
        const record: BusyRecord = { ...removal, attempt, nextAt: new Date(Date.now() + backoffMs(attempt)).toISOString() }
        if (db !== undefined) recordWorktreeEvent(db, BUSY_EVENT, busySubject(removal.path), record)
        return record
    } finally {
        db?.close()
    }
}
