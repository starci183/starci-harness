import { injector, type TypedParameterDecorator } from "@modules/platform/composition"
import type { EntityManager } from "typeorm"
import type { DatabaseProbeService } from "./database-probe.service"
import type { DatabaseName } from "./database.type"

/** The token the database module provides the shared EntityManager of the database `core` under; a unit spec provides its double under it. */
export const CORE_ENTITY_MANAGER: unique symbol = Symbol("platform.database.entity-manager.core")

/** The token of each database's shared EntityManager: one `<NAME>_ENTITY_MANAGER` constant per declared database, the same one every time. */
export const ENTITY_MANAGER_TOKENS: Readonly<Record<DatabaseName, typeof CORE_ENTITY_MANAGER>> = {
    core: CORE_ENTITY_MANAGER,
}

/** The token the database module provides the shared EntityManager of the named database under. */
export const entityManagerToken = (name: DatabaseName): symbol => ENTITY_MANAGER_TOKENS[name]

/** Injects the shared EntityManager of the named database. Parameter type: EntityManager. */
export const InjectEntityManagerOf = (name: DatabaseName): TypedParameterDecorator<EntityManager> =>
    injector<EntityManager>(entityManagerToken(name))

/** The required database connectivity probe (every connection of the app) provided by the database capability. */
export const DATABASE_PROBE: unique symbol = Symbol("platform.database.probe")

/** Injects the database connectivity probe. Parameter type: DatabaseProbeService. */
export const InjectDatabaseProbe = (): TypedParameterDecorator<DatabaseProbeService> =>
    injector<DatabaseProbeService>(DATABASE_PROBE)
