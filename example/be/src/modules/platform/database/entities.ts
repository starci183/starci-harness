import { identityEntities } from "@modules/domain/identity"
import { tasksEntities } from "@modules/domain/tasks"
import { httpSecurityEntities } from "@modules/platform/http-security"
import type { EntityClass } from "./database.options"

/**
 * The entity list of each named database: each capability's `<c>Entities` array (its `persistence/entities/index.ts`), by
 * name, no glob (the entity registry, slot be.platform.database.entities). Only app composition and the test world import this
 * file, from the deep path `@modules/platform/database/entities`; DatabaseModule and the database barrel never do, since the
 * capability barrels import the database capability back.
 */

/** The entities of the `core` database (schema `public`): the app, served by api. */
export const CORE_ENTITIES: ReadonlyArray<EntityClass> = [
    ...httpSecurityEntities,
    ...identityEntities,
    ...tasksEntities,
]
