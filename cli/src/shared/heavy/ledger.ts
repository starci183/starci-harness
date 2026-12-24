import { randomBytes } from "node:crypto"
import type { DatabaseSync } from "node:sqlite"
import { pidAlive } from "../exec.js"
import { processStarts } from "../process-table.js"
import { cleanText, runLogPath } from "./log.js"
import type { Ledger, RunProcess } from "./types.js"

/**
 * The table `runs` of the host store: one row per run, written before its process exists and once more when it ends, so a reader can say exactly what
 * runs, what waits and what a run came to (contexts/harness/run-ledger.md is the contract of its readers). It is a record, never a lock: the pool admits
 * by its own rows.
 *
 * A row names two processes. The holder (`pid`) is the CLI process that opened it and is the only one that can write its end; the child (`child_pid`) is
 * the command. Both are needed to be right when something dies: a child that ended while its holder still measures is no lost run, and a killed holder
 * whose child goes on still has a running command. A row is `lost` only when both are proven gone (`provenGone`), never by its age.
 *
 * The database itself holds the rules, so no other writer can break them: a final row never changes, a state never goes back, an unfinished row is never
 * deleted, and `passed` needs exit 0 of a run that was not asked to measure only.
 *
 * This file takes the store and the host's facts as arguments (`LedgerHost`): nothing of shared/ imports core/.
 */
export const runsTable = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, project TEXT NOT NULL, cwd TEXT NOT NULL, lane TEXT, kind TEXT NOT NULL, label TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('real', 'smoke', 'coordinator')), measure_only INTEGER NOT NULL DEFAULT 0 CHECK (measure_only IN (0, 1)),
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'passed', 'failed', 'measured', 'stopped', 'lost')),
  parent_id TEXT, retry_of TEXT, pid INTEGER NOT NULL, pid_start TEXT NOT NULL, boot TEXT NOT NULL, child_pid INTEGER, child_start TEXT,
  reserved_mb INTEGER NOT NULL, figure_source TEXT, peak_mb INTEGER, exit_code INTEGER, reason TEXT, log_path TEXT NOT NULL,
  queued_at TEXT NOT NULL, started_at TEXT, ended_at TEXT,
  CHECK ((state IN ('queued', 'running')) = (ended_at IS NULL)),
  CHECK (state != 'passed' OR (exit_code IS 0 AND measure_only = 0 AND started_at IS NOT NULL)),
  CHECK (state != 'measured' OR mode = 'smoke'));
CREATE INDEX IF NOT EXISTS runs_unfinished ON runs (state) WHERE state IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS runs_by_project ON runs (project, queued_at);
CREATE INDEX IF NOT EXISTS runs_by_parent ON runs (parent_id) WHERE parent_id IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS runs_forward BEFORE UPDATE ON runs
  WHEN OLD.state NOT IN ('queued', 'running') OR (OLD.state = 'running' AND NEW.state = 'queued')
  BEGIN SELECT RAISE(ABORT, 'a run only moves forward, and a finished run never changes'); END;
CREATE TRIGGER IF NOT EXISTS runs_kept BEFORE DELETE ON runs WHEN OLD.state IN ('queued', 'running')
  BEGIN SELECT RAISE(ABORT, 'an unfinished run is never deleted'); END;
`

/** What the ledger needs of the host, handed in. */
export interface LedgerHost {
    /** Runs `work` on the host store in one immediate transaction (`withCore`). */
    readonly transact: <T>(work: (db: DatabaseSync) => T) => T
    /** The runtime folder the logs of runs live under. */
    readonly runtimeDir: string
    /** The project a folder belongs to, as the other tables name it. */
    readonly projectOf: (db: DatabaseSync, cwd: string) => string
    /** This process: the holder of the rows it opens. */
    readonly self: () => RunProcess
    /** When the host booted, epoch ms: the one reading `lane_locks.boot` is written from too (`bootMs`), so a row never reads as of another boot by a second source. */
    readonly bootMs: () => number
    /** When the processes now running as `pids` started, epoch ms; absent for a pid whose start is not told, undefined when nothing could be asked. The host's own answer when absent. */
    readonly startsOf?: (pids: readonly number[]) => ReadonlyMap<number, number> | undefined
    /** Whether a process runs as `pid`; the host's own answer when absent. */
    readonly alive?: (pid: number) => boolean
    /** The process that started this one. */
    readonly parentPid?: number
}

/** How far a process start may lie after the recorded one and still be the same process (rounding). */
const START_TOLERANCE_MS = 2000
/** The same for two readings of one boot, which a clock step or a suspend moves. */
const BOOT_TOLERANCE_MS = 300_000
/** How long a process proven the same is not asked about again: asking the OS starts a process of its own. A later answer only delays a `lost`. */
const PROOF_MS = 60_000

const LABEL_CHARS = 300
const REASON_CHARS = 500
const PATH_CHARS = 1000

const isoOf = (ms: number): string => new Date(ms).toISOString()

/** The readings a judgement is made on; a start is null when the host does not tell it, undefined when it could not be asked. */
export interface ProcessProbe {
    readonly bootMs: () => number
    readonly startMs: (pid: number) => number | null | undefined
    readonly alive: (pid: number) => boolean
}

/**
 * Why a recorded process is proven gone, or undefined when it is not. A pid that is not alive is gone. A pid whose process started after the recorded start
 * is another one: the record is written by or right after the process it names, so the true start never lies later. A start that moved exactly as the boot
 * reading did is a step of the clock and proves nothing. With no start to compare, only a boot well after the recorded one is proof: two readings of one boot
 * drift apart. A question that failed proves nothing.
 */
export const provenGone = (recorded: RunProcess, probe: ProcessProbe): string | undefined => {
    const name = `pid ${String(recorded.pid)}`
    if (!probe.alive(recorded.pid)) return `${name} is not alive`
    const started = probe.startMs(recorded.pid)
    if (started === undefined) return undefined
    const booted = probe.bootMs()
    const bootMoved = booted - Date.parse(recorded.bootedAt)
    if (started === null) return bootMoved > BOOT_TOLERANCE_MS ? `${name} is of the boot of ${recorded.bootedAt}; this host booted ${isoOf(booted)}` : undefined
    const later = started - Date.parse(recorded.startedAt)
    if (later <= START_TOLERANCE_MS || Math.abs(later - bootMoved) <= START_TOLERANCE_MS) return undefined
    return `${name} now runs a process started ${isoOf(started)}, not the one of ${recorded.startedAt}`
}

interface Unfinished {
    readonly id: string
    readonly state: string
    readonly holder: RunProcess
    readonly child: RunProcess | undefined
}

const unfinishedRows = (db: DatabaseSync): Unfinished[] =>
    db
        .prepare("SELECT id, state, pid, pid_start, boot, child_pid, child_start FROM runs WHERE state IN ('queued', 'running') ORDER BY rowid")
        .all()
        .map((row) => {
            const bootedAt = String(row.boot)
            return {
                id: String(row.id),
                state: String(row.state),
                holder: { pid: Number(row.pid), startedAt: String(row.pid_start), bootedAt },
                child: row.child_pid === null ? undefined : { pid: Number(row.child_pid), startedAt: String(row.child_start), bootedAt },
            }
        })

const optional = (text: string | undefined, chars: number): string | null => (text === undefined || text === "" ? null : cleanText(text, chars))
const wholeMb = (mb: number | null): number | null => (mb === null ? null : Math.round(mb))

/** The ledger on `host`. */
export const ledgerOn = (host: LedgerHost): Ledger => {
    const alive = host.alive ?? pidAlive
    const startsOf = host.startsOf ?? processStarts
    const parentPid = host.parentPid ?? process.ppid
    const proven = new Map<string, number>()
    const keyOf = (recorded: RunProcess): string => `${String(recorded.pid)} ${recorded.startedAt}`
    // Proven a moment ago. A pid that died is seen at once whatever was proven before; only the costly question who runs under it is spared.
    const known = (recorded: RunProcess): boolean => Date.now() - (proven.get(keyOf(recorded)) ?? -Infinity) < PROOF_MS && alive(recorded.pid)
    /** The holders that need no question: this process, and the one that waits for it. */
    const near = (holder: RunProcess, self: RunProcess): boolean =>
        (holder.pid === self.pid && Math.abs(Date.parse(holder.startedAt) - Date.parse(self.startedAt)) <= START_TOLERANCE_MS) || (holder.pid === parentPid && alive(parentPid))
    /** The rows whose processes are all proven gone, with the proof. The OS is asked once for all of them, and not at all when every pid is dead or known. */
    const goneOf = (rows: readonly Unfinished[]): { readonly row: Unfinished; readonly reason: string }[] => {
        const self = host.self()
        const others = rows.filter((row) => !near(row.holder, self) && !known(row.holder))
        const asked = new Set(others.flatMap((row) => (row.child === undefined ? [row.holder] : [row.holder, row.child])).filter((one) => !known(one) && alive(one.pid)).map((one) => one.pid))
        const starts = asked.size === 0 ? new Map<number, number>() : startsOf([...asked])
        const judge = (recorded: RunProcess): string | undefined => {
            if (known(recorded)) return undefined
            const startMs = (pid: number): number | null | undefined => (starts === undefined || !asked.has(pid) ? undefined : (starts.get(pid) ?? null))
            const gone = provenGone(recorded, { alive, bootMs: host.bootMs, startMs })
            if (gone === undefined && starts?.has(recorded.pid) === true) proven.set(keyOf(recorded), Date.now())
            return gone
        }
        return others.flatMap((row) => {
            const holder = judge(row.holder)
            if (holder === undefined) return []
            const child = row.child === undefined ? "" : judge(row.child)
            if (child === undefined) return []
            const ofChild = child === "" ? "" : `; child ${child}`
            return [{ row, reason: `holder ${holder}${ofChild}` }]
        })
    }
    return {
        open: (request, figure, mode) => {
            const id = randomBytes(8).toString("hex")
            const holder = host.self()
            host.transact((db) => {
                db.prepare(
                    `INSERT INTO runs (id, project, cwd, lane, kind, label, mode, measure_only, state, parent_id, retry_of, pid, pid_start, boot, reserved_mb, figure_source, log_path, queued_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                ).run(
                    id,
                    host.projectOf(db, request.cwd),
                    cleanText(request.cwd, PATH_CHARS),
                    optional(request.lane, LABEL_CHARS),
                    request.kind,
                    cleanText(request.label, LABEL_CHARS),
                    mode,
                    request.smokeOnly === true ? 1 : 0,
                    optional(request.parentId, LABEL_CHARS),
                    optional(request.retryOf, LABEL_CHARS),
                    holder.pid,
                    holder.startedAt,
                    holder.bootedAt,
                    Math.round(figure?.mb ?? 0),
                    figure?.source ?? null,
                    runLogPath(host.runtimeDir, id),
                    isoOf(Date.now()),
                )
            })
            return id
        },
        start: (id, child, mode) =>
            host.transact(
                (db) =>
                    Number(
                        db
                            .prepare("UPDATE runs SET state = 'running', started_at = ?, child_pid = ?, child_start = ?, mode = COALESCE(?, mode) WHERE id = ? AND state = 'queued'")
                            .run(isoOf(Date.now()), child?.pid ?? null, child?.startedAt ?? null, mode ?? null, id).changes,
                    ) === 1,
            ),
        finish: (id, end, figure) => {
            if (end.state === "lost") throw new TypeError("a run is marked lost by sweep, on proof, never by finish")
            if (end.state === "passed" && end.exitCode !== 0) throw new TypeError(`a run passes with exit 0 only, not ${String(end.exitCode)}`)
            return host.transact((db) => {
                const row = db.prepare("SELECT state, mode, measure_only FROM runs WHERE id = ?").get(id)
                if (row === undefined) return false
                if (end.state === "passed" && row.measure_only === 1) throw new TypeError("a run asked to measure only never passes: finish it as measured")
                if (end.state === "measured" && row.mode !== "smoke") throw new TypeError("only a smoke ends measured")
                // A run refused in the queue, or whose process never started, ends without having run.
                const from = row.state === "queued" ? end.state === "failed" || end.state === "stopped" : row.state === "running"
                if (!from) return false
                db.prepare("UPDATE runs SET state = ?, exit_code = ?, peak_mb = ?, reason = ?, ended_at = ? WHERE id = ?").run(end.state, end.exitCode, wholeMb(end.peakMb), optional(end.reason, REASON_CHARS), isoOf(Date.now()), id)
                figure?.(db)
                return true
            })
        },
        sweep: () => {
            // Judged outside the transaction: asking the OS about a process is slow, and the store's one write lock is everybody's.
            const lost = goneOf(host.transact(unfinishedRows))
            if (lost.length === 0) return 0
            return host.transact((db) => {
                const mark = db.prepare("UPDATE runs SET state = 'lost', reason = ?, ended_at = ? WHERE id = ? AND state = ? AND child_pid IS ?")
                return lost.reduce((count, { row, reason }) => count + Number(mark.run(cleanText(reason, REASON_CHARS), isoOf(Date.now()), row.id, row.state, row.child?.pid ?? null).changes), 0)
            })
        },
    }
}
