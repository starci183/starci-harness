import type { DatabaseConnectionOptions } from "@modules/platform/database"
import { InboxClaimEntity } from "./entities/inbox-claim.entity"

/** The entities of the inbox capability, for the connection that holds them. */
export const inboxEntities: DatabaseConnectionOptions["entities"] = [InboxClaimEntity]
