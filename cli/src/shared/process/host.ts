import type { DatabaseSync } from "node:sqlite"
import { bootMs, selfStartMs } from "../process-start.js"
import { corePath, projectIdFor } from "../state/ledger.js"
import { logsOf } from "../state/schema.js"
import { withCore } from "../state/store.js"
import type { LedgerHost } from "./ledger.js"
import type { Kind, RunProcess } from "./types.js"

/** What the door stands on besides the spawn: this process, the host store, and the two things only the CLI can hand in (`connectRuns`), since nothing of shared/ imports core/. */

/** What the CLI hands in once, at its start. */
export interface RunPorts {
    /** Refuses a command that must not start in `cwd` (a worktree `lane remove` is unlinking). */
    readonly guard: (kind: Kind, cwd: string) => void
    /** Under `--json` the console says nothing. */
    readonly silent: boolean
}

let ports: RunPorts = { guard: () => undefined, silent: false }

/** Hands in the CLI's guard and whether its console is silent. */
export const connectRuns = (given: Partial<RunPorts>): void => {
    ports = { ...ports, ...given }
}

/** The ports in force. */
export const runPorts = (): RunPorts => ports

/** This process, as the holder of a row. */
export const thisProcess = (): RunProcess => ({ pid: process.pid, startedAt: new Date(selfStartMs()).toISOString(), bootedAt: new Date(bootMs()).toISOString() })

/** The facts the ledger and the logs take: the host store every CLI copy shares, and its folder. */
export const ledgerHost = (): LedgerHost => ({
    transact: <T>(work: (db: DatabaseSync) => T): T => withCore(work),
    runtimeDir: logsOf(corePath()),
    projectOf: projectIdFor,
    self: thisProcess,
    bootMs,
})
