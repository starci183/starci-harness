// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
// {{#signUpDirect}}
import { InjectAccountCredentials, type AccountCredentials } from "./account-credentials.port"
// {{/signUpDirect}}
import {
    PassportError,
    PassportErrorCode,
    isPresentablePassword,
    normalizeEmail,
    type AuthAuthenticator,
    type AuthPasswords,
    type AuthSubject,
    type GoogleProfile,
    type SignInBudget,
} from "@modules/integrations/passport"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { InjectEntityManagerOf } from "@modules/platform/database"
import { InjectIds, type Ids } from "@modules/platform/ids"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { IdentityError, IdentityErrorCode } from "./errors/identity.error"
import { InjectAuthPasswords, InjectSignInBudget } from "./identity.decorators"
import { IdentitySignInLogEvent } from "./identity-sign-in.log-events"
import { accountDoors, fullNameOf } from "./persistence/account-doors.port"
// {{#signUpDirect}}
import { IdentitySessionEntity } from "./persistence/entities"
// {{/signUpDirect}}

/** A Google profile whose email Google verified, so it has one. */
type VerifiedProfile = GoogleProfile & { readonly email: string }

/** What a sign-in provider other than Google told us (the ProviderProfile of @starci/auth): Google's facts and the provider's id. */
type ProviderProfile = GoogleProfile & { readonly provider: string }

/**
 * The sign-in providers beyond Google this app links accounts for, by the id each provider names itself with. A profile of any other
 * provider is refused, so registering a provider in the passport configuration never signs anyone in until it is named here.
 */
const SIGN_IN_PROVIDERS: ReadonlySet<string> = new Set(["github"])

/** How one sign-in method finds and records the external account: Google's own doors, or the provider doors keyed by the provider id. */
interface ExternalLink {
    /** The account the external subject is linked to, or null. */
    readonly find: (scoped: EntityManager, subject: string) => Promise<string | null>
    /** Links the external subject to the account, or refreshes the link. */
    readonly link: (scoped: EntityManager, userId: string, subject: string, data: string, now: Date) => Promise<void>
    /** The code a profile or an account this method cannot sign in is refused with. */
    readonly rejected: PassportErrorCode
}

/** Google's doors (be_auth_user_by_google, be_auth_link_google). */
const GOOGLE_LINK: ExternalLink = {
    find: (scoped, subject) => accountDoors.userByGoogle(scoped, subject),
    link: (scoped, userId, subject, data, now) => accountDoors.linkGoogle(scoped, userId, subject, data, now),
    rejected: PassportErrorCode.GoogleRejected,
}

/** The provider doors (be_auth_user_by_provider, be_auth_link_provider) for one provider id. */
const providerLink = (provider: string): ExternalLink => ({
    find: (scoped, subject) => accountDoors.userByProvider(scoped, provider, subject),
    link: (scoped, userId, subject, data, now) =>
        accountDoors.linkProvider(scoped, userId, { provider, subject, data, now }),
    rejected: PassportErrorCode.ProviderRejected,
})

/** The profile keys a Google or provider sign-in may fill on the account; they never overwrite what the person already set. */
const profileKeysOf = (profile: VerifiedProfile): Record<string, string | boolean> => ({
    ...(profile.name === null ? {} : { full_name: profile.name, name: profile.name }),
    ...(profile.picture === null ? {} : { avatar_url: profile.picture, picture: profile.picture }),
    email: profile.email,
    email_verified: profile.emailVerified,
})

@Injectable()
/** The sign-in decisions over the account doors: is this email and password right, and which account does this Google or provider profile stand for. */
export class IdentityAuthenticatorService implements AuthAuthenticator {
    constructor(
        @InjectEntityManagerOf("{{identityConnection}}") private readonly entityManager: EntityManager,
        @InjectAuthPasswords() private readonly passwords: AuthPasswords,
        @InjectSignInBudget() private readonly budget: SignInBudget,
        @InjectClock() private readonly clock: Clock,
        @InjectIds() private readonly ids: Ids,
        @InjectLogger() private readonly logger: Logger,
        // {{#signUpDirect}}
        @InjectAccountCredentials() private readonly credentials: AccountCredentials,
        // {{/signUpDirect}}
    ) {}

    /** Verifies the pair. An unknown address and a wrong password answer the same refusal; only wrong passwords count against the budget. */
    async verifyPassword(email: string, password: string): Promise<AuthSubject> {
        const address = normalizeEmail(email)
        const account = await this.budget.counted("login", address, async () => {
            const found = await accountDoors.userByEmail(this.entityManager, address)
            const matches = await this.passwords.verify(
                isPresentablePassword(password) ? password : "",
                found?.encrypted_password ?? "",
            )
            return { passed: found !== undefined && matches, value: found !== undefined && matches ? found : undefined }
        })
        if (account === undefined) throw new IdentityError({ code: IdentityErrorCode.PairRefused })
        if (account.disabled) throw new IdentityError({ code: IdentityErrorCode.AccountDisabled })
        // {{#signUpMail}}
        if (account.email_confirmed_at === null) throw new IdentityError({ code: IdentityErrorCode.EmailNotConfirmed })
        // {{/signUpMail}}
        await accountDoors.touchUser(this.entityManager, account.id, this.clock.now(), false, "{}")
        return { userId: account.id, email: account.email }
    }

    // {{#signUpDirect}}
    /**
     * Whether an account still has a password after a sign-in by password opened its session. A reclaim that ran meanwhile read the sessions
     * before this one stood; recording the sign-in waits for the row the reclaim holds, so the answer read after it is the settled one.
     */
    async passwordStands(userId: string, email: string): Promise<boolean> {
        await accountDoors.touchUser(this.entityManager, userId, this.clock.now(), false, "{}")
        const account = await accountDoors.userByEmail(this.entityManager, normalizeEmail(email))
        return account?.id === userId && account.encrypted_password !== null
    }

    // {{/signUpDirect}}
    /** Finds the account a Google subject is linked to, else links by a verified email, else creates the account. */
    signInWithGoogle(profile: GoogleProfile): Promise<AuthSubject> {
        return this.signInExternal(profile, GOOGLE_LINK)
    }

    /**
     * Finds the account a provider subject (GitHub) is linked to, else links by a verified email, else creates the account, as Google
     * does. A provider this app does not name in SIGN_IN_PROVIDERS, and a profile without a verified address, are refused.
     */
    async signInWithProvider(profile: ProviderProfile): Promise<AuthSubject> {
        if (!SIGN_IN_PROVIDERS.has(profile.provider))
            throw new PassportError({ code: PassportErrorCode.ProviderRejected })
        return this.signInExternal(profile, providerLink(profile.provider))
    }

    /** One external sign-in in one transaction: by the linked subject, else the verified address, else a new account; then link and record. */
    private async signInExternal(profile: GoogleProfile, method: ExternalLink): Promise<AuthSubject> {
        if (profile.email === null || !profile.emailVerified) throw new PassportError({ code: method.rejected })
        const address = normalizeEmail(profile.email)
        const verified: VerifiedProfile = { ...profile, email: profile.email }
        const now = this.clock.now()
        const userId = await this.entityManager.transaction(async (scoped) => {
            const linked = await method.find(scoped, profile.subject)
            const byEmail = linked === null ? await accountDoors.userByEmail(scoped, address) : undefined
            // {{#signUpDirect}}
            if (byEmail?.email_confirmed_at === null) await this.reclaim(scoped, byEmail.id, now)
            // {{/signUpDirect}}
            const id = linked ?? byEmail?.id ?? (await this.createFor(scoped, address, verified, now, method.rejected))
            const identityData = {
                sub: profile.subject,
                email: address,
                name: profile.name,
                picture: profile.picture,
                email_verified: true,
            }
            await method.link(scoped, id, profile.subject, JSON.stringify(identityData), now)
            await accountDoors.touchUser(scoped, id, now, true, JSON.stringify(profileKeysOf(verified)))
            return id
        })
        const account = await accountDoors.userById(this.entityManager, userId)
        if (account?.email === undefined || account.email === null) throw new PassportError({ code: method.rejected })
        if (account.disabled) throw new IdentityError({ code: IdentityErrorCode.AccountDisabled })
        const name = fullNameOf(account.meta)
        return { userId: account.id, email: account.email, ...(name === undefined ? {} : { name }) }
    }

    // {{#signUpDirect}}
    /**
     * Ends everything that opened an account whose address nobody proved, for the person who just proved it: whoever signed up with the
     * address chose the password, and the name the account shows. The password goes first, which locks the account's row until the
     * transaction ends (`passwordStands`).
     */
    private async reclaim(scoped: EntityManager, userId: string, now: Date): Promise<void> {
        await accountDoors.setPassword(scoped, userId, null, false, now)
        await accountDoors.clearProfile(scoped, userId, now)
        await scoped.delete(IdentitySessionEntity, { userId })
        await this.credentials.endAll(scoped, userId, now)
        this.logger.warn(IdentitySignInLogEvent.AccountReclaimed, { userId })
    }

    // {{/signUpDirect}}
    private async createFor(
        scoped: EntityManager,
        address: string,
        profile: VerifiedProfile,
        now: Date,
        rejected: PassportErrorCode,
    ): Promise<string> {
        const id = this.ids.next()
        const created = await accountDoors.createUser(scoped, {
            id,
            email: address,
            hash: null,
            confirmed: true,
            meta: JSON.stringify(profileKeysOf(profile)),
            now,
        })
        if (created === undefined) throw new PassportError({ code: rejected })
        this.logger.info(IdentitySignInLogEvent.AccountCreated, { userId: created })
        return created
    }
}
