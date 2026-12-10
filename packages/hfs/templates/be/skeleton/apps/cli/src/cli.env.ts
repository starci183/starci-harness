import type { EnvSource } from "@modules/platform/config"
import { parseDatabaseConfig, type DatabaseConnectionOptions } from "@modules/platform/database"

/** Reads the cli environment: the `core` database (`CORE_DB_*`); database secret readers prefer mounted files. */
export const readCliEnv = (env: EnvSource): DatabaseConnectionOptions => parseDatabaseConfig(env, "core")
