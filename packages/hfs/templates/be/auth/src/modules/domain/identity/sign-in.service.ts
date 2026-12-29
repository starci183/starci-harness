// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Injectable } from "@nestjs/common"
// {{#signUpDirect}}
import type { EntityManager } from "typeorm"
// {{/signUpDirect}}
import {
    AuthError,
    PassportError,
    PassportErrorCode,
    type AccessGrant,
    type AuthDoors,
    type AuthSessions,
    type GoogleRedirect,
    type HttpExchange,
    type JwksDocument,
    // {{#signUpDirect}}
    type VerifyAccessToken,
    // {{/signUpDirect}}
} from "@modules/integrations/passport"
import type { Principal } from "@modules/platform/cqrs"
// {{#signUpDirect}}
import { IdentityAuthenticatorService } from "./authenticator.service"
// {{/signUpDirect}}
import { IdentityError, IdentityErrorCode } from "./errors/identity.error"
// {{#signUpMail}}
import { InjectAuthDoors, InjectAuthSessions } from "./identity.decorators"
// {{/signUpMail}}
// {{#signUpDirect}}
import { InjectAccessTokenVerifier, InjectAuthDoors, InjectAuthSessions } from "./identity.decorators"
import { IdentitySessionEntity } from "./persistence/entities"
import { IdentitySessionStoreService } from "./session-store.service"

/** The session no account has: ending every session but this one ends them all. */
const NO_SESSION = "00000000-0000-0000-0000-000000000000"
// {{/signUpDirect}}

/** The wire codes of the package that belong to the passport family (the token, key, Google, sign-in provider and API-key legs). */
const PASSPORT_CODES: ReadonlyArray<PassportErrorCode> = [
    PassportErrorCode.AccessTokenInvalid,
    PassportErrorCode.KeyInvalid,
    PassportErrorCode.MissingCredentials,
    PassportErrorCode.GoogleStateInvalid,
    PassportErrorCode.GoogleRejected,
    PassportErrorCode.GoogleUnavailable,
    PassportErrorCode.ProviderStateInvalid,
    PassportErrorCode.ProviderRejected,
    PassportErrorCode.ProviderUnavailable,
    PassportErrorCode.ProvidersInvalid,
    PassportErrorCode.ApiKeyRejected,
    PassportErrorCode.ApiKeyMalformed,
    PassportErrorCode.ApiKeyRecordInvalid,
]

/** The wire codes of the package that belong to the identity family (the session and the sign-in refusals). */
const IDENTITY_CODES: ReadonlyArray<IdentityErrorCode> = [
    IdentityErrorCode.RefreshInvalid,
    IdentityErrorCode.RefreshReused,
    IdentityErrorCode.AccountDisabled,
    IdentityErrorCode.TooManyAttempts,
    IdentityErrorCode.PairRefused,
    // {{#signUpMail}}
    IdentityErrorCode.EmailNotConfirmed,
    // {{/signUpMail}}
]

/** The error of the family that owns a wire code of the package; a code neither family names reads as unauthenticated. */
const familyOf = (error: AuthError): IdentityError | PassportError => {
    const passport = PASSPORT_CODES.find((each) => each === error.code)
    if (passport !== undefined) return new PassportError({ code: passport, cause: error })
    const identity = IDENTITY_CODES.find((each) => each === error.code) ?? IdentityErrorCode.Unauthenticated
    return new IdentityError({ code: identity, cause: error })
}

@Injectable()
/** The cookie doors of sign-in for the transport: the package's doors with its refusals turned into the passport error family the errors filter maps. */
export class IdentitySignInService {
    constructor(
        @InjectAuthDoors() private readonly doors: AuthDoors,
        @InjectAuthSessions() private readonly sessions: AuthSessions,
        // {{#signUpDirect}}
        private readonly authenticator: IdentityAuthenticatorService,
        private readonly store: IdentitySessionStoreService,
        @InjectAccessTokenVerifier() private readonly verifyAccessToken: VerifyAccessToken,
        // {{/signUpDirect}}
    ) {}

    // {{#signUpMail}}
    /** Email and password through the local strategy; the refresh token goes into the cookie. */
    login(exchange: HttpExchange): Promise<AccessGrant> {
        return this.refusing(() => this.doors.login(exchange))
    }
    // {{/signUpMail}}
    // {{#signUpDirect}}
    /**
     * Email and password through the local strategy; the refresh token goes into the cookie. A session that was being opened while the
     * owner of the address took the account over with Google or GitHub ends at once, and the pair is refused; the owner's own session stays.
     */
    async login(exchange: HttpExchange): Promise<AccessGrant> {
        const grant = await this.refusing(() => this.doors.login(exchange))
        if (await this.authenticator.passwordStands(grant.user.id, grant.user.email)) return grant
        await this.endOpened(grant)
        throw new IdentityError({ code: IdentityErrorCode.PairRefused })
    }

    /** Ends the session a grant was given with. A grant that names none cannot be told from the others, so then every session of the account ends. */
    private async endOpened(grant: AccessGrant): Promise<void> {
        const opened = await this.verifyAccessToken(grant.accessToken)
        const sessionId = opened.kind === "ok" ? opened.value.sessionId : undefined
        if (sessionId === undefined) await this.store.closeOtherSessions(grant.user.id, NO_SESSION)
        else await this.store.closeSession(sessionId)
    }

    /**
     * Refuses a caller whose session has ended while its access token still counts, and holds the session until the transaction of `scoped`
     * ends. A capability calls it before it writes something that opens the account later, as an access key does.
     */
    async holdSession(scoped: EntityManager, principal: Principal): Promise<void> {
        const held =
            principal.sessionId === undefined
                ? null
                : await scoped.findOne(IdentitySessionEntity, {
                      select: { id: true },
                      where: { id: principal.sessionId, userId: principal.id },
                      lock: { mode: "pessimistic_read" },
                  })
        if (held === null) throw new IdentityError({ code: IdentityErrorCode.Unauthenticated })
    }
    // {{/signUpDirect}}

    /** Rotates the cookie token and answers a new access token. */
    refresh(exchange: HttpExchange): Promise<AccessGrant> {
        return this.refusing(() => this.doors.refresh(exchange))
    }

    /** Answers a fresh access token for the cookie session without rotating the cookie. */
    session(exchange: HttpExchange): Promise<AccessGrant> {
        return this.refusing(() => this.doors.session(exchange))
    }

    /** Ends the session of the cookie and clears it. */
    logout(exchange: HttpExchange): Promise<void> {
        return this.refusing(() => this.doors.logout(exchange))
    }

    /** Sends the browser to the Google consent screen. */
    beginGoogle(exchange: HttpExchange): Promise<void> {
        return this.refusing(() => this.doors.beginGoogle(exchange))
    }

    /** Finishes the Google round trip; a failure redirects to the sign-in page instead of throwing. */
    completeGoogle(exchange: HttpExchange): Promise<GoogleRedirect> {
        return this.refusing(() => this.doors.completeGoogle(exchange))
    }

    /** Sends the browser to the consent screen of a sign-in provider (`github`); an unregistered one is refused with ProviderUnavailable. */
    beginProvider(provider: string, exchange: HttpExchange): Promise<void> {
        return this.refusing(() => this.doors.beginProvider(provider, exchange))
    }

    /** Finishes a sign-in provider's round trip; a failure redirects to the sign-in page instead of throwing. */
    completeProvider(provider: string, exchange: HttpExchange): Promise<GoogleRedirect> {
        return this.refusing(() => this.doors.completeProvider(provider, exchange))
    }

    /** Signs the person out of every other device; the session of the caller stays. */
    endOthers(principal: Principal): Promise<void> {
        return this.refusing(() => this.sessions.endOthers(principal.id, principal.sessionId))
    }

    /** The public key document access tokens verify against. */
    jwks(): Promise<JwksDocument> {
        return this.refusing(() => this.sessions.jwks())
    }

    private async refusing<T>(work: () => Promise<T>): Promise<T> {
        try {
            return await work()
        } catch (cause) {
            if (cause instanceof AuthError) throw familyOf(cause)
            throw cause
        }
    }
}
