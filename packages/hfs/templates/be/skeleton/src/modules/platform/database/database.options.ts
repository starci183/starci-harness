import type { Secret } from "@modules/platform/config"
import type { DatabaseName } from "./database.type"

/** An entity class as TypeORM registers it. */
export type EntityClass = new () => object

/** What the connection parser reads from the environment. */
export interface DatabaseConnectionConfig {
    /** The logical database name declared in `hfs.json` `databases`. */
    readonly name: DatabaseName
    /** The PostgreSQL provider; schema changes remain under `db/migrations`. */
    readonly provider: "postgres"
    /** The dedicated least-privilege application role's connection URL. */
    readonly url: Secret
}

/** Runtime connection options add only the isolated PostgreSQL schema; the options hold no entity or migration registry. */
export interface DatabaseConnectionOptions extends DatabaseConnectionConfig {
    /** The schema named by the `hfs.json` isolation contract. */
    readonly schema?: string
    /** The most connections the pool opens (`<N>_DB_POOL_MAX`, default 20). */
    readonly poolMax?: number
    /** How long a caller waits for a free connection before it fails with a retryable error, milliseconds (`<N>_DB_ACQUIRE_TIMEOUT`, default 10 s). */
    readonly acquireTimeoutMs?: number
}

/** One connection the app opens, with the TypeORM entities that connection maps (an app lists `CORE_ENTITIES` and the like of `@modules/platform/database/entities`, in its composition root only). */
export interface DatabaseConnectionRegistration extends DatabaseConnectionOptions {
    /** The entities this connection maps, and no other connection's. */
    readonly entities: ReadonlyArray<EntityClass>
}

/** Options of the database capability. */
export interface DatabaseOptions {
    /** The connections this app opens; one per named database. */
    readonly connections: ReadonlyArray<DatabaseConnectionRegistration>
}
