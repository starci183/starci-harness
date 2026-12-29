import type { EntityManager } from "typeorm"
import type { DatabaseName } from "./database.type"

/** One connection the probe checks: its name and its shared EntityManager. */
export interface ProbedConnection {
    /** The declared name of the database this connection reaches. */
    readonly name: DatabaseName
    /** The shared EntityManager of that database; the probe only opens a transaction on it. */
    readonly entityManager: Pick<EntityManager, "transaction">
}

/** The health of one connection, by name. */
export interface ConnectionHealth {
    /** The declared name of the database that was probed. */
    readonly name: DatabaseName
    /** Whether a transaction on that database opened and committed. */
    readonly ok: boolean
}

/** Checks that every required database of the app accepts and commits a transaction. Built by the database module, one entry per connection. */
export class DatabaseProbeService {
    constructor(private readonly connections: ReadonlyArray<ProbedConnection>) {}

    /** Reaches every database and fails (with the first cause) when any transaction cannot complete. */
    async probe(): Promise<void> {
        await Promise.all(
            this.connections.map((connection) =>
                connection.entityManager.transaction(() => Promise.resolve(undefined)),
            ),
        )
    }

    /** Reaches every database and reports each by name; never rejects. */
    health(): Promise<ReadonlyArray<ConnectionHealth>> {
        return Promise.all(
            this.connections.map(({ name, entityManager }) =>
                entityManager
                    .transaction(() => Promise.resolve(undefined))
                    .then(
                        () => ({ name, ok: true }),
                        () => ({ name, ok: false }),
                    ),
            ),
        )
    }
}
