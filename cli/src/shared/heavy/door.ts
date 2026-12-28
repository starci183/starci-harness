import type { DatabaseSync } from "node:sqlite"
import { allocation, parentKey } from "../allocation.js"
import { captureCommand } from "../exec.js"
import { peakProbe } from "../peak-rss.js"
import { listProcesses } from "../process-table.js"
import { readHost } from "../host-reader.js"
import { withCore } from "../state/store.js"
import { heavyPorts, ledgerHost, liveMachine } from "./host.js"
import type { Machine } from "./host.js"
import { ledgerOn } from "./ledger.js"
import { pruneRunLogs, runLogOn } from "./log.js"
import type { CoordinatorKind, Kind, Ledger, RunEnd, RunLog } from "./types.js"

/** What the door of heavy work stands on (index.ts `run`, coordinate.ts): the host, its store, the spawn, and the runs this process runs under. */

/** The seams of the door: the host, its store, and the spawn. The live ones, or a spec's. */
export interface DoorHost {
    readonly machine: Machine
    readonly ledger: Ledger
    readonly log: (id: string, kind: Kind | CoordinatorKind) => RunLog
    readonly capture: typeof captureCommand
    /** Follows the memory of a child's tree from its spawn. */
    readonly probe: typeof peakProbe
    /** Marks the lost rows and deletes the logs whose row is gone; done beside a run, never before it. */
    readonly tidy: () => Promise<void>
}

/** Rows are swept against one listing of the processes, taken without blocking. */
const tidyStore = async (): Promise<void> => {
    const host = ledgerHost()
    const rows = process.platform === "win32" ? (await readHost())?.rows : await listProcesses()
    if (rows === undefined || typeof rows === "string") return
    const starts = new Map(rows.flatMap((row) => (row.startedMs === null ? [] : [[row.pid, row.startedMs] as const])))
    // Its own ledger: this one answers from the listing just taken.
    ledgerOn({ ...host, startsOf: () => starts }).sweep()
    pruneRunLogs(host.transact, host.runtimeDir)
}

let tidied = false
// One ledger per process: it remembers which processes it proved to be the same, and proving starts a process of its own.
let ledger: Ledger | undefined
export const liveDoor = (): DoorHost => {
    const host = ledgerHost()
    ledger ??= ledgerOn(host)
    return {
        machine: liveMachine(),
        ledger,
        log: (id, kind) => runLogOn({ runtimeDir: host.runtimeDir, silent: heavyPorts().silent() }, id, kind),
        capture: captureCommand,
        probe: peakProbe,
        tidy: async () => {
            if (tidied) return
            tidied = true
            await tidyStore()
        },
    }
}

/** The runs this process runs under, outermost first. */
export const parentsOf = (): string[] => (allocation.getStore() ?? process.env[parentKey] ?? "").split(",").filter((id) => id !== "")

/** SQLite's codes for a store that cannot be written or opened, and the file system's for its folder. */
const UNWRITABLE_SQLITE: ReadonlySet<unknown> = new Set([8, 14])
const UNWRITABLE_FOLDER: ReadonlySet<unknown> = new Set(["EACCES", "EPERM", "EROFS", "ENOENT", "ENOTDIR"])

/**
 * Whether this host has a store to share a pool through. A job container with a read-only file system has none, and nothing to share either. A busy or damaged
 * store is no such case: it refuses the run, as every other use of it does.
 */
export const hasStore = (): boolean => {
    try {
        withCore(() => undefined)
        return true
    } catch (error: unknown) {
        if (error instanceof Error && (("errcode" in error && UNWRITABLE_SQLITE.has(error.errcode)) || ("code" in error && UNWRITABLE_FOLDER.has(error.code)))) return false
        throw error
    }
}

/** The text of what was thrown. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Closes the log of a run and records its end, with what `record` adds to the store in the same write. */
export const closeRun = (ledger: Ledger, log: RunLog, run: { readonly id: string; readonly label: string }, end: RunEnd, record?: (db: DatabaseSync) => void): void => {
    log.close()
    try {
        ledger.finish(run.id, end, record)
    } catch (error: unknown) {
        // What the command came to stands, whatever its record did.
        log.event("error", `${run.label}: its end was not recorded: ${messageOf(error)}`)
    }
}

/** How far a peak lies from what was booked, in MiB and in percent of it; null for what nobody measured. */
export const missOf = (peakMb: number | null, bookedMb: number): { readonly deltaMb: number | null; readonly deltaPercent: number | null } => {
    if (peakMb === null) return { deltaMb: null, deltaPercent: null }
    const deltaMb = peakMb - bookedMb
    return { deltaMb, deltaPercent: Math.round((1000 * deltaMb) / bookedMb) / 10 }
}
