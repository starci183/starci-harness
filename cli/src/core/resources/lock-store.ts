import type { DatabaseSync } from "node:sqlite"
import type { SlotEvent } from "../../shared/state/slot-events.js"
import { withCore } from "../../shared/state/store.js"

/**
 * The locks held on this host (locks.ts), in the host store beside the pool: `lane_locks`, one row per lock, whose id is its name. A row names the ONE process it
 * lives as long as (`pid`, with its OS start, so that a pid the OS gave to another process is told apart), the command it is held for and, once spawned, the child
 * that does the work. Whatever happens to a row is logged in `slot_events`, beside the events of the pool's rows.
 */
/** One lock that is held. */
export interface LockRow {
    /** Its name: `stack`, `gate:<lane>`, `install:<folder>`. */
    readonly id: string
    /** The lane it is held for; null outside a lane. */
    readonly lane: string | null
    readonly pid: number
    readonly pidStart: string
    readonly childPid: number | null
    readonly command: string
    readonly cwd: string
    readonly boot: string
    readonly host: string
    readonly takenAt: string
}

const rowOf = (row: Record<string, unknown>): LockRow => ({
    id: String(row.id),
    lane: typeof row.lane === "string" ? row.lane : null,
    pid: Number(row.pid),
    pidStart: String(row.pid_start),
    childPid: typeof row.child_pid === "number" ? row.child_pid : null,
    command: String(row.command),
    cwd: String(row.cwd),
    boot: String(row.boot),
    host: String(row.host),
    takenAt: String(row.taken_at),
})

/** Every lock that is held, by name. */
export const lockRows = (db: DatabaseSync): LockRow[] => db.prepare("SELECT * FROM lane_locks ORDER BY id").all().map(rowOf)

/** Writes the row; false when the lock is held. */
export const insertLock = (db: DatabaseSync, row: LockRow): boolean =>
    db
        .prepare("INSERT INTO lane_locks (id, lane, pid, pid_start, command, cwd, boot, host, taken_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING")
        .run(row.id, row.lane, row.pid, row.pidStart, row.command, row.cwd, row.boot, row.host, row.takenAt).changes === 1

/** Deletes the row as it was read, so that a lock taken again in between stays; true when it went. */
export const deleteLock = (db: DatabaseSync, row: Pick<LockRow, "id" | "pid" | "takenAt">): boolean =>
    db.prepare("DELETE FROM lane_locks WHERE id = ? AND pid = ? AND taken_at = ?").run(row.id, row.pid, row.takenAt).changes === 1

/** Records the child that does the work of a lock, so that a waiting command can name it. */
export const recordLockChild = (id: string, pid: number, child: number): void => {
    withCore((db) => db.prepare("UPDATE lane_locks SET child_pid = ?, child_start = ? WHERE id = ? AND pid = ?").run(child, new Date().toISOString(), id, pid))
}

/** The newest `limit` events of the locks and of the pool's rows, newest last. */
export const recentEvents = (limit: number): (SlotEvent & { readonly at: string })[] =>
    withCore((db) =>
        db
            .prepare("SELECT * FROM slot_events ORDER BY id DESC LIMIT ?")
            .all(limit)
            .reverse()
            .map((row) => ({
                at: String(row.at),
                action: String(row.action) as SlotEvent["action"],
                slot: String(row.slot),
                holder: typeof row.holder === "string" ? row.holder : null,
                pid: row.pid === null ? null : Number(row.pid),
                childPid: row.child_pid === null ? null : Number(row.child_pid),
                command: typeof row.command === "string" ? row.command : null,
                by: String(row.by),
                evidence: String(row.evidence),
            })),
    )
