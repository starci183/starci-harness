import { injector, type TypedParameterDecorator } from "@modules/platform/composition"
import type { EntityManager } from "typeorm"
import type { DatabaseProbeService } from "./database-probe.service"
import type { DatabaseName } from "./database.names"

/** The memoized token of each database's shared EntityManager: one symbol per name, the same one every time. */
const tokens = new Map<DatabaseName, symbol>()

/** The token the database module provides the shared EntityManager of the named database under. */
export const entityManagerToken = (name: DatabaseName): symbol => {
    const known = tokens.get(name)
    if (known !== undefined) return known
    const created = Symbol(`platform.database.entity-manager.${name}`)
    tokens.set(name, created)
    return created
}

/** Injects the shared EntityManager of the named database. Parameter type: EntityManager. */
export const InjectEntityManagerOf = (name: DatabaseName): TypedParameterDecorator<EntityManager> =>
    injector<EntityManager>(entityManagerToken(name))

/** The required database connectivity probe (every connection of the app) provided by the database capability. */
export const DATABASE_PROBE: unique symbol = Symbol("platform.database.probe")

/** Injects the database connectivity probe. Parameter type: DatabaseProbeService. */
export const InjectDatabaseProbe = (): TypedParameterDecorator<DatabaseProbeService> =>
    injector<DatabaseProbeService>(DATABASE_PROBE)
