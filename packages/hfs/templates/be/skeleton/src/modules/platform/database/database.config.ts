import type { EnvSource } from "@modules/platform/config"
import type { DatabaseConnectionOptions } from "./database.options"
import type { DatabaseName } from "./database.names"

/**
 * Reads the least-privilege PostgreSQL connection of one named database: `<N>_DB_URL`, `<N>_DB_SCHEMA`, `<N>_DB_POOL_MAX` and
 * `<N>_DB_ACQUIRE_TIMEOUT`, `<N>` being the upper-case name (`CORE_DB_URL`). URL and schema have no default.
 */
export const parseDatabaseConfig = (env: EnvSource, name: DatabaseName): DatabaseConnectionOptions => {
    const prefix = `${name.toUpperCase()}_DB`
    return {
        name,
        provider: "postgres",
        url: env.secret(`${prefix}_URL`),
        schema: env.string(`${prefix}_SCHEMA`),
        poolMax: env.int(`${prefix}_POOL_MAX`, 20),
        acquireTimeoutMs: env.duration(`${prefix}_ACQUIRE_TIMEOUT`, 10_000),
    }
}
