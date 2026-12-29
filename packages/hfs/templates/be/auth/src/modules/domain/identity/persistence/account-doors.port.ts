// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import type { EntityManager } from "typeorm"
import { callDbFunction, returnedRows, rowShape } from "@modules/platform/database"
import { isRecord } from "@modules/platform/primitives"

/** The account an address stands for, with the stored hash the password is checked against. */
export interface AccountByEmail {
    /** The account id. */
    readonly id: string
    /** The sign-in address. */
    readonly email: string
    /** The stored bcrypt hash, or null for an account that signs in with Google or another provider only. */
    readonly encrypted_password: string | null
    /** When the mailbox was confirmed, or null. */
    readonly email_confirmed_at: Date | null
    /** True when the account is deleted or banned at the database's now(). */
    readonly disabled: boolean
}

/** The standing of an account found by id. */
export interface AccountById {
    /** The account id. */
    readonly id: string
    /** The sign-in address, or null. */
    readonly email: string | null
    /** The profile keys of the account (raw_user_meta_data), as the door returns them. */
    readonly meta: unknown
    /** True when the account is deleted or banned at the database's now(). */
    readonly disabled: boolean
}

/** The full name the profile keys of an account hold (`full_name`, written by the sign-up and the Google sign-in), or undefined. */
export const fullNameOf = (meta: unknown): string | undefined =>
    isRecord(meta) && typeof meta.full_name === "string" && meta.full_name !== "" ? meta.full_name : undefined

/** An account to create: the id, the address, the profile keys as JSON text and the instant. */
export interface NewAccount {
    /** The account id. */
    readonly id: string
    /** The sign-in address, lower-cased. */
    readonly email: string
    /** The bcrypt hash, or null for an account that signs in with Google only. */
    readonly hash: string | null
    /** Whether the mailbox counts as confirmed. */
    readonly confirmed: boolean
    /** The profile keys as JSON text. */
    readonly meta: string
    /** The instant of creation. */
    readonly now: Date
}

const isAccountByEmail: (value: unknown) => value is AccountByEmail = rowShape({
    id: "string",
    email: "string",
    encrypted_password: "string?",
    email_confirmed_at: "date?",
    disabled: "boolean",
})
const isAccountById: (value: unknown) => value is AccountById = rowShape({
    id: "string",
    email: "string?",
    meta: "json",
    disabled: "boolean",
})
const isLinkedAccount = rowShape({ be_auth_user_by_google: "string?" })
const isCreatedAccount = rowShape({ be_auth_create_user: "string" })
const isProviderAccount = rowShape({ be_auth_user_by_provider: "string?" })

/** A provider account to link: the provider id (`github`), its subject, the identity data as JSON text and the instant. */
export interface ProviderLink {
    /** The provider id, as the sign-in provider names itself. */
    readonly provider: string
    /** The provider's stable account id. */
    readonly subject: string
    /** The identity data as JSON text. */
    readonly data: string
    /** The instant of the sign-in. */
    readonly now: Date
}

/**
 * The account doors: the SECURITY DEFINER functions of the baseline migration (the provider doors: of auth-provider-doors.sql, which an
 * older app adds as a forward migration) through which the application role reads and writes auth.users and auth.identities. It holds
 * no grant on schema auth, so no other path reaches an account.
 */
export const accountDoors = {
    /** The account of an exact address, or undefined. */
    async userByEmail(manager: EntityManager, email: string): Promise<AccountByEmail | undefined> {
        const [row] = returnedRows(
            await callDbFunction(manager, "public.be_auth_user_by_email", [email]),
            isAccountByEmail,
        )
        return row
    },
    /** The standing of an account by id, or undefined. */
    async userById(manager: EntityManager, userId: string): Promise<AccountById | undefined> {
        const [row] = returnedRows(await callDbFunction(manager, "public.be_auth_user_by_id", [userId]), isAccountById)
        return row
    },
    /** The account a Google subject is linked to, or null. */
    async userByGoogle(manager: EntityManager, subject: string): Promise<string | null> {
        const [row] = returnedRows(
            await callDbFunction(manager, "public.be_auth_user_by_google", [subject]),
            isLinkedAccount,
        )
        return row?.be_auth_user_by_google ?? null
    },
    /** The account a sign-in provider's subject is linked to (auth.identities keyed by provider and subject), or null. */
    async userByProvider(manager: EntityManager, provider: string, subject: string): Promise<string | null> {
        const [row] = returnedRows(
            await callDbFunction(manager, "public.be_auth_user_by_provider", [provider, subject]),
            isProviderAccount,
        )
        return row?.be_auth_user_by_provider ?? null
    },
    /** Links a sign-in provider's subject to an account, or refreshes the link. */
    async linkProvider(manager: EntityManager, userId: string, link: ProviderLink): Promise<void> {
        await callDbFunction(manager, "public.be_auth_link_provider", [
            userId,
            link.provider,
            link.subject,
            link.data,
            link.now,
        ])
    },
    /** Creates an account and answers its id. */
    async createUser(manager: EntityManager, account: NewAccount): Promise<string | undefined> {
        const args = [account.id, account.email, account.hash, account.confirmed, account.meta, account.now]
        const [row] = returnedRows(await callDbFunction(manager, "public.be_auth_create_user", args), isCreatedAccount)
        return row?.be_auth_create_user
    },
    /** Links a Google subject to an account, or refreshes the link. */
    async linkGoogle(manager: EntityManager, userId: string, subject: string, data: string, now: Date): Promise<void> {
        await callDbFunction(manager, "public.be_auth_link_google", [userId, subject, data, now])
    },
    // {{#signUpMail}}
    /** Stamps the confirmation of a mailbox (a spent confirmation link) without recording a sign-in. */
    async confirmUser(manager: EntityManager, userId: string, now: Date): Promise<void> {
        await callDbFunction(manager, "public.be_auth_confirm_user", [userId, now])
    },
    // {{/signUpMail}}
    // {{#signUpMail}}
    /** Sets the password hash of an account; `confirm` also confirms the mailbox, as a spent reset link proves it. */
    // {{/signUpMail}}
    // {{#signUpDirect}}
    /** Sets the password hash of an account, or removes it with null; `confirm` also confirms the mailbox. */
    // {{/signUpDirect}}
    async setPassword(
        manager: EntityManager,
        userId: string,
        // {{#signUpMail}}
        hash: string,
        // {{/signUpMail}}
        // {{#signUpDirect}}
        hash: string | null,
        // {{/signUpDirect}}
        confirm: boolean,
        now: Date,
    ): Promise<void> {
        await callDbFunction(manager, "public.be_auth_set_password", [userId, hash, confirm, now])
    },
    // {{#signUpDirect}}
    /** Empties the profile keys of an account (the door of auth-reclaim-door.sql). */
    async clearProfile(manager: EntityManager, userId: string, now: Date): Promise<void> {
        await callDbFunction(manager, "public.be_auth_clear_profile", [userId, now])
    },
    // {{/signUpDirect}}
    /** Records a sign-in, confirms the mailbox when asked, and fills the profile keys the person has not set. */
    async touchUser(manager: EntityManager, userId: string, now: Date, confirm: boolean, meta: string): Promise<void> {
        await callDbFunction(manager, "public.be_auth_touch_user", [userId, now, confirm, meta])
    },
}
