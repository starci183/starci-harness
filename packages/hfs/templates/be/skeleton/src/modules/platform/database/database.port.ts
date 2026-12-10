import { getDataSourceToken } from "@nestjs/typeorm"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"
import type { DatabaseOptions } from "./database.options"
import type { DatabaseName } from "./database.names"

/** The named pool's override token for infrastructure fixtures; TypeORM tokens stay owned by this capability. */
export const dataSourceToken = (name: DatabaseName): ReturnType<typeof getDataSourceToken> => getDataSourceToken(name)

/** Token of the options of the database capability. */
export const DATABASE_OPTIONS: unique symbol = Symbol("platform.database.options")

/** Injects the options of the database capability. Parameter type: DatabaseOptions. */
export const InjectDatabaseOptions = (): TypedParameterDecorator<DatabaseOptions> =>
    injector<DatabaseOptions>(DATABASE_OPTIONS)
