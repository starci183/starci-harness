import type { DatabaseConnectionOptions } from "@modules/platform/database"
import { EventOutboxEntity } from "./entities/event-outbox.entity"

/** The entities of the event bus, for every connection that publishes events. */
export const eventBusEntities: DatabaseConnectionOptions["entities"] = [EventOutboxEntity]
