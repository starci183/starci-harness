// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { IdentityAttemptEntity } from "./identity-attempt.entity"
import { IdentityEmailTokenEntity } from "./identity-email-token.entity"
import { IdentityRefreshTokenEntity } from "./identity-refresh-token.entity"
import { IdentitySessionEntity } from "./identity-session.entity"

export { IdentityAttemptEntity, IdentityEmailTokenEntity, IdentityRefreshTokenEntity, IdentitySessionEntity }

/** The entities of the identity capability, named in CORE_ENTITIES of platform/database/entities.ts. */
export const identityEntities: ReadonlyArray<new () => object> = [
    IdentityAttemptEntity,
    IdentityEmailTokenEntity,
    IdentityRefreshTokenEntity,
    IdentitySessionEntity,
]
