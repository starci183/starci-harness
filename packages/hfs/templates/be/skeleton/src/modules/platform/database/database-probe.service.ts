import type { EntityManager } from "typeorm"
import type { DatabaseName } from "./database.names"

/** One connection the probe checks: its name and its shared EntityManager. */
export interface ProbedConnection {
    readonly name: DatabaseName
    readonly entityManager: EntityManager
}

/** The health of one connection, by name. */
export interface ConnectionHealth {
    readonly name: DatabaseName
    readonly ok: boolean
}

/** Checks that every required database of the app accepts and commits a transaction. Built by the database module, one entry per connection. */
export class DatabaseProbeService {
    constructor(private readonly connections: ReadonlyArray<ProbedConnection>) {}

    /** Reaches every database and fails (with the first cause) when any transaction cannot complete. */
    async probe(): Promise<void> {
        await Promise.all(this.connections.map((connection) => connection.entityManager.transaction(() => Promise.resolve(undefined))))
    }

    /** Reaches every database and reports each by name; never rejects. */
    async health(): Promise<ReadonlyArray<ConnectionHealth>> {
        return Promise.all(
            this.connections.map(async ({ name, entityManager }) => {
                try {
                    await entityManager.transaction(() => Promise.resolve(undefined))
                    return { name, ok: true }
                } catch {
                    return { name, ok: false }
                }
            }),
        )
    }
}
