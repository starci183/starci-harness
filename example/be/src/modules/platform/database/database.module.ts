import { Module, type DynamicModule } from "@nestjs/common"
import { TypeOrmModule, getDataSourceToken } from "@nestjs/typeorm"
import type { DataSource, EntityManager } from "typeorm"
import { guardPool } from "./pool-guard.policy"
import { DatabaseProbeService } from "./database-probe.service"
import { DATABASE_OPTIONS } from "./database.port"
import { ConfigurableModuleClass, OPTIONS_TYPE } from "./database.module-definition"
import { DATABASE_PROBE, ENTITY_MANAGER_TOKENS } from "./database.decorators"

/** The `schema` option of a connection, left out when the connection names none. */
const schemaOption = (schema: string | undefined): Partial<Record<"schema", string>> =>
    schema === undefined ? {} : { schema }

/**
 * How long a connection waits for its database at boot: 10 attempts 3 s apart (about 30 s), so an app that starts beside the db
 * service of its stack outlives the database's own start instead of exiting and rolling the release back.
 */
/** The pool: at most 20 connections, and a caller that waits more than 10 s for one fails (retryable) instead of waiting for ever. */
const DEFAULT_POOL_MAX = 20
const DEFAULT_ACQUIRE_TIMEOUT_MS = 10_000

const CONNECT_RETRY = { retryAttempts: 10, retryDelay: 3000 } as const

@Module({})
/** Opens each named PostgreSQL connection with the entities the composition root hands that connection, and exposes its shared EntityManager; no migrations. */
export class DatabaseModule extends ConfigurableModuleClass {
    /** Registers the capability once per app with the connections it opens. */
    static register(options: typeof OPTIONS_TYPE): DynamicModule {
        const base = super.register(options)
        const managers = options.connections.map((connection) => ({
            provide: ENTITY_MANAGER_TOKENS[connection.name],
            inject: [getDataSourceToken(connection.name)],
            useFactory: (source: DataSource) => {
                guardPool(Reflect.get(source.driver, "master"))
                return source.manager
            },
        }))
        const names = options.connections.map((connection) => connection.name)
        const probes = [
            {
                provide: DATABASE_PROBE,
                inject: managers.map((manager) => manager.provide),
                useFactory: (...entityManagers: Array<EntityManager>) =>
                    new DatabaseProbeService(
                        entityManagers.flatMap((entityManager, index) => {
                            const name = names[index]
                            return name === undefined ? [] : [{ name, entityManager }]
                        }),
                    ),
            },
        ]
        return {
            ...base,
            imports: [
                ...(base.imports ?? []),
                ...options.connections.map((connection) =>
                    TypeOrmModule.forRootAsync({
                        name: connection.name,
                        useFactory: () => ({
                            type: "postgres",
                            url: connection.url.reveal(),
                            ...schemaOption(connection.schema),
                            extra: {
                                max: connection.poolMax ?? DEFAULT_POOL_MAX,
                                connectionTimeoutMillis: connection.acquireTimeoutMs ?? DEFAULT_ACQUIRE_TIMEOUT_MS,
                            },
                            entities: [...connection.entities],
                            synchronize: false,
                            ...CONNECT_RETRY,
                        }),
                    }),
                ),
            ],
            providers: [...(base.providers ?? []), ...managers, ...probes],
            exports: [
                DATABASE_OPTIONS,
                ...probes.map((probe) => probe.provide),
                ...managers.map((manager) => manager.provide),
            ],
        }
    }
}
