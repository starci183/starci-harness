// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import type { EntityManager } from "typeorm"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"

/** What opens an account besides its password and its sessions, such as an access key: the capability that owns it implements this, and the identity module binds it. */
export interface AccountCredentials {
    /** Ends every such credential of the account, inside the transaction of `scoped`. */
    endAll(scoped: EntityManager, userId: string, now: Date): Promise<void>
}

/** Token of the other credentials of an account. */
export const ACCOUNT_CREDENTIALS: unique symbol = Symbol("domain.identity.account-credentials")

/** Injects the other credentials of an account. Parameter type: AccountCredentials. */
export const InjectAccountCredentials = (): TypedParameterDecorator<AccountCredentials> =>
    injector<AccountCredentials>(ACCOUNT_CREDENTIALS)
