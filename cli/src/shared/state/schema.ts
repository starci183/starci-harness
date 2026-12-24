import { createHash } from "node:crypto"
import { readdirSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { historySchema } from "./history.js"

/**
 * The stores of the harness and the names of their files. A store's file carries the fingerprint of its schema, so a CLI whose schema says something else has a file
 * of its own beside it, which starts empty: no store is ever brought from one shape to another, and two CLIs of different ages work side by side, each in its book.
 */

/** The host store: the pool, the runs, the locks, the registry of repositories and what the bridge keeps. */
export const HOST_SCHEMA = `
CREATE TABLE IF NOT EXISTS core_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ledgers (
  ledger_id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, repo_common_dir TEXT NOT NULL UNIQUE, repo_root TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'idle', 'retired')),
  registered_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS package_handoffs (
  branch TEXT NOT NULL, head TEXT NOT NULL, harness TEXT NOT NULL, worktree TEXT NOT NULL, app TEXT NOT NULL, packages TEXT NOT NULL,
  urgent INTEGER NOT NULL, note TEXT, by_role TEXT, at TEXT NOT NULL, PRIMARY KEY (branch, head));

CREATE TABLE IF NOT EXISTS telegram_channel (
  id INTEGER PRIMARY KEY CHECK (id = 1), chat_id TEXT, chat_name TEXT, connected_at TEXT, update_offset INTEGER NOT NULL DEFAULT 0,
  bridge_pid INTEGER, bridge_beat TEXT);
CREATE TABLE IF NOT EXISTS telegram_notices (
  key TEXT PRIMARY KEY, kind TEXT NOT NULL, project TEXT NOT NULL, project_root TEXT NOT NULL, workflow_id TEXT, subject TEXT NOT NULL,
  text TEXT NOT NULL, status TEXT NOT NULL, tries INTEGER NOT NULL, chat_id TEXT, message_id INTEGER, at TEXT NOT NULL, sent_at TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS host_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, data_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS slot_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, slot TEXT NOT NULL, holder TEXT,
    pid INTEGER, child_pid INTEGER, command TEXT, by TEXT NOT NULL, evidence TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lane_locks (
  id TEXT PRIMARY KEY, lane TEXT, pid INTEGER NOT NULL, pid_start TEXT NOT NULL, child_pid INTEGER, child_start TEXT,
  command TEXT NOT NULL, cwd TEXT NOT NULL, boot TEXT NOT NULL, host TEXT NOT NULL, taken_at TEXT NOT NULL);
${historySchema}
`

/** The ledger of one project: the events of its worktrees and the green rows of its checks (core/testing/check-reuse.ts). */
export const PROJECT_SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL,
  subject TEXT, data_json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS check_rows (
  digest TEXT PRIMARY KEY, gate TEXT NOT NULL, package TEXT NOT NULL, command TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL);
`

/** The first 8 hex digits of the sha256 of a schema whose white space is one blank. */
export const fingerprintOf = (schema: string): string => createHash("sha256").update(schema.trim().replaceAll(/\s+/gu, " ")).digest("hex").slice(0, 8)

/** The file of the host store in its folder: `host-<fingerprint>.sqlite`. */
export const HOST_FILE = `host-${fingerprintOf(HOST_SCHEMA)}.sqlite`

/** The file of a project's ledger in the project's state folder: `project-<fingerprint>.sqlite`. */
export const PROJECT_FILE = `project-${fingerprintOf(PROJECT_SCHEMA)}.sqlite`

const STORE_FILE = /^(host|project)-[0-9a-f]{8}\.sqlite$/u

/** How long nothing was written to a store of another schema before it goes. */
const UNUSED_MS = 7 * 24 * 60 * 60 * 1000

/** Whether no process has the store open: WAL is only left while nobody else is connected. */
const unopened = (file: string): boolean => {
    const db = new DatabaseSync(file, { timeout: 0 })
    try {
        return db.prepare("PRAGMA journal_mode = DELETE").get()?.journal_mode === "delete"
    } finally {
        db.close()
    }
}

/** When a store was last written: its file, or the log of what is not in it yet. An empty log says nothing: whoever only reads a store at rest makes one. */
const writtenMs = (file: string): number => {
    const wal = statSync(`${file}-wal`, { throwIfNoEntry: false })
    return Math.max(statSync(file).mtimeMs, wal === undefined || wal.size === 0 ? 0 : wal.mtimeMs)
}

/**
 * Deletes, with the logs beside them, the stores next to `own` that are of the same kind and another schema, that nothing wrote for seven days and no process has open.
 * Any other file stays, whatever it is. A store that cannot be judged or deleted now is left to a later start.
 */
export const dropUnusedStores = (folder: string, own: string, nowMs: number = Date.now()): string[] => {
    const kind = STORE_FILE.exec(own)?.[1]
    if (kind === undefined) return []
    return readdirSync(folder).filter((name) => {
        if (name === own || STORE_FILE.exec(name)?.[1] !== kind) return false
        const file = join(folder, name)
        try {
            if (nowMs - writtenMs(file) < UNUSED_MS || !unopened(file)) return false
            for (const path of [file, `${file}-wal`, `${file}-shm`]) rmSync(path, { force: true })
            rmSync(logsOf(file), { recursive: true, force: true })
            return true
        } catch {
            return false
        }
    })
}

/** The folder of what a store keeps outside itself, the logs of its runs: named as the store, without `.sqlite`. */
export const logsOf = (file: string): string => file.replace(/\.sqlite$/u, "")
