import type { DatabaseConnectionOptions } from "@modules/platform/database"
import { @@Name@@ProjectionEntity } from "../@@name@@.projection-entity"

/** The entities of the @@name@@ read model, for the connection that holds them. */
export const @@nameCamel@@Entities: DatabaseConnectionOptions["entities"] = [@@Name@@ProjectionEntity]
