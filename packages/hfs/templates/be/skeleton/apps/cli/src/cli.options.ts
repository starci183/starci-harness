import type { MonitorConfig } from "@starci/monitor"
import type { DatabaseConnectionOptions } from "@modules/platform/database"

/** The parsed configuration handed to the cli composition root. */
export interface CliAppOptions {
    /** The connections the cli opens, each before its entities are bound. */
    readonly connections: ReadonlyArray<DatabaseConnectionOptions>
    /** Who this program is to its monitor, and which parts of it run. */
    readonly monitor: MonitorConfig
}

/** Passes the parsed `core` connection to composition without adding registrations. */
export const createCliAppOptions = (core: DatabaseConnectionOptions, monitor: MonitorConfig): CliAppOptions => ({
    connections: [core],
    monitor,
})
