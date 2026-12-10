import type { DatabaseConnectionOptions } from "@modules/platform/database"

/** The parsed database configuration handed to the cli composition root. */
export interface CliAppOptions {
    /** The connections the cli opens, each before its entities are bound. */
    readonly connections: ReadonlyArray<DatabaseConnectionOptions>
}

/** Passes the parsed `core` connection to composition without adding registrations. */
export const createCliAppOptions = (core: DatabaseConnectionOptions): CliAppOptions => ({
    connections: [core],
})
