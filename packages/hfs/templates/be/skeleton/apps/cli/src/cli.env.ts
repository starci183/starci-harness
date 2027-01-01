import { parseMonitorConfig } from "@starci/monitor"
import type { EnvSource } from "@modules/platform/config"
import { parseDatabaseConfig } from "@modules/platform/database"

/** The cli environment values required before composition. */
export interface CliEnv {
    /** The `core` database (`CORE_DB_*`). */
    readonly database: ReturnType<typeof parseDatabaseConfig>
    /** Who this program is to its monitor, and which parts of it run: each is off without its setting. */
    readonly monitor: ReturnType<typeof parseMonitorConfig>
}

/** Reads the cli environment; database secret readers prefer mounted files. */
export const readCliEnv = (env: EnvSource): CliEnv => ({
    database: parseDatabaseConfig(env, "core"),
    monitor: parseMonitorConfig(env, { app: "{{project}}" }),
})
