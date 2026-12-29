// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { IdentityAttemptEntity } from "./identity-attempt.entity"
// {{#signUpMail}}
import { IdentityEmailTokenEntity } from "./identity-email-token.entity"
// {{/signUpMail}}
import { IdentityRefreshTokenEntity } from "./identity-refresh-token.entity"
import { IdentitySessionEntity } from "./identity-session.entity"

// {{#signUpMail}}
export { IdentityAttemptEntity, IdentityEmailTokenEntity, IdentityRefreshTokenEntity, IdentitySessionEntity }
// {{/signUpMail}}
// {{#signUpDirect}}
export { IdentityAttemptEntity, IdentityRefreshTokenEntity, IdentitySessionEntity }
// {{/signUpDirect}}

/** The entities of the identity capability, named in CORE_ENTITIES of platform/database/entities.ts. */
export const identityEntities: ReadonlyArray<new () => object> = [
    IdentityAttemptEntity,
    // {{#signUpMail}}
    IdentityEmailTokenEntity,
    // {{/signUpMail}}
    IdentityRefreshTokenEntity,
    IdentitySessionEntity,
]
