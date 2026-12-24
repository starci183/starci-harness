// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import type { AccountDirectory, AccountStanding } from "@modules/integrations/passport"
import { InjectEntityManagerOf } from "@modules/platform/database"
import { accountDoors, fullNameOf } from "./persistence/account-doors.port"

@Injectable()
/** The package's account directory over the account doors: whether an account still stands, for a refresh to go on, and the person's full name. */
export class IdentityAccountDirectoryService implements AccountDirectory {
    constructor(@InjectEntityManagerOf("{{identityConnection}}") private readonly entityManager: EntityManager) {}

    /** The standing of one account (disabled is decided by the database clock), or undefined when it does not exist. */
    async find(userId: string): Promise<AccountStanding | undefined> {
        const account = await accountDoors.userById(this.entityManager, userId)
        if (account === undefined) return undefined
        const name = fullNameOf(account.meta)
        return {
            id: account.id,
            email: account.email,
            disabled: account.disabled,
            ...(name === undefined ? {} : { name }),
        }
    }
}
