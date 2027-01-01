import { randomBytes } from "node:crypto"
import { allocation, parentKey } from "../allocation.js"
import { captureCommand } from "../exec.js"
import { listProcesses } from "../process-table.js"
import { readHost } from "../host-reader.js"
import { withCore } from "../state/store.js"
import { ledgerHost, runPorts } from "./host.js"
import { ledgerOn } from "./ledger.js"
import { pruneRunLogs, runLogOn, tidyDue } from "./log.js"
import { takeTurn } from "./turns.js"
import type { TakeTurn } from "./turns.js"
import type { CoordinatorKind, Kind, Ledger, RunEnd, RunLog } from "./types.js"
import { workMeter } from "./work.js"

/** What the door stands on (index.ts `run`, coordinate.ts): the store of the host, the spawn, and the runs this process runs under. */

/** The seams of the door. The live ones, or a spec's. */
export interface DoorHost {
    readonly ledger: Ledger
    readonly log: (id: string, kind: Kind | CoordinatorKind) => RunLog
    readonly takeTurn: TakeTurn
    readonly capture: typeof captureCommand
    /** Reads the processor time of a child's tree. */
    readonly meter: typeof workMeter
    /** Marks the lost rows and deletes the logs whose row is gone; done beside a run, never before it. */
    readonly tidy: () => Promise<void>
}

/** Once an hour per host: to ask which of the recorded processes still run starts a process of its own, and a row that is marked `lost` late harms nobody. */
const tidyStore = async (): Promise<void> => {
    const host = ledgerHost()
    if (!tidyDue(host.transact)) return
    const rows = process.platform === "win32" ? (await readHost())?.rows : await listProcesses()
    if (rows === undefined || typeof rows === "string") return
    const starts = new Map(rows.flatMap((row) => (row.startedMs === null ? [] : [[row.pid, row.startedMs] as const])))
    // Its own ledger: this one answers from the listing just taken.
    ledgerOn({ ...host, startsOf: () => starts }).sweep()
    pruneRunLogs(host.transact, host.runtimeDir)
}

// One ledger per process: it remembers which processes it proved to be the same, and proving starts a process of its own.
let ledger: Ledger | undefined
export const liveDoor = (): DoorHost => {
    const host = ledgerHost()
    ledger ??= ledgerOn(host)
    return {
        ledger,
        log: (id, kind) => runLogOn({ runtimeDir: host.runtimeDir, silent: runPorts().silent }, id, kind),
        takeTurn,
        capture: captureCommand,
        meter: workMeter,
        tidy: tidyStore,
    }
}

/** The runs this process runs under, outermost first. */
export const parentsOf = (): string[] => (allocation.getStore() ?? process.env[parentKey] ?? "").split(",").filter((id) => id !== "")

/** SQLite's codes for a store that cannot be written or opened, and the file system's for its folder. */
const UNWRITABLE_SQLITE: ReadonlySet<unknown> = new Set([8, 14])
const UNWRITABLE_FOLDER: ReadonlySet<unknown> = new Set(["EACCES", "EPERM", "EROFS", "ENOENT", "ENOTDIR"])

/**
 * Whether this host has a store to keep the rows in. A job container with a read-only file system has none. A busy or damaged store is no such case: it refuses
 * the run, as every other use of it does.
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

/** The door of a host without a store: the command runs, and no row or log of it is kept. */
export const withoutStore = (host: DoorHost): DoorHost => ({
    ...host,
    ledger: { open: () => randomBytes(8).toString("hex"), start: () => true, finish: () => true, ended: () => false, sweep: () => 0 },
    log: () => ({ path: "", event: () => undefined, plan: () => undefined, output: () => undefined, close: () => undefined }),
    tidy: () => Promise.resolve(),
})

/** The text of what was thrown. */
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Closes the log of a run and records its end. */
export const closeRun = (ledger: Ledger, log: RunLog, run: { readonly id: string; readonly label: string }, end: RunEnd): void => {
    log.close()
    try {
        ledger.finish(run.id, end)
    } catch (error: unknown) {
        // What the command came to stands, whatever its record did.
        log.event("error", `${run.label}: its end was not recorded: ${messageOf(error)}`)
    }
}
