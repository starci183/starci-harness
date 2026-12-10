export { DatabaseModule } from "./database.module"
export { advisoryXactLock, callDbFunction } from "./database.client"
export {
    DATABASE_PROBE,
    InjectDatabaseProbe,
    InjectEntityManagerOf,
    entityManagerToken,
} from "./database.decorators"
export type { DatabaseName } from "./database.names"
export { DatabaseProbeService, type ConnectionHealth, type ProbedConnection } from "./database-probe.service"
export type { DatabaseConnectionOptions, DatabaseConnectionRegistration } from "./database.options"
export { dataSourceToken } from "./database.port"
export { DATABASE_ERROR_KINDS } from "./errors/database.error"
export { returnedRows, rowShape } from "./returned-rows.policy"
export { parseDatabaseConfig } from "./database.config"
