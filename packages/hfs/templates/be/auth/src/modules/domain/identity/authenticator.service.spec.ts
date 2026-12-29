// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import "reflect-metadata"
import { Test } from "@nestjs/testing"
import { FakeClock, fakeIds, fakeTransaction, mock, mockEntityManager } from "@starci/jest-preset"
import type { MockEntityManager } from "@starci/jest-preset"
// {{#signUpDirect}}
import { isTransactionManager } from "@starci/jest-preset/entity-manager"
// {{/signUpDirect}}
import { PassportErrorCode } from "@modules/integrations/passport"
import type { AuthPasswords, GoogleProfile, SignInBudget } from "@modules/integrations/passport"
import { CLOCK } from "@modules/platform/clock"
import { {{identityEntityManagerToken}} } from "@modules/platform/database"
import { IDS } from "@modules/platform/ids"
import { LOGGER } from "@modules/platform/logging"
import type { Logger } from "@modules/platform/logging"
// {{#signUpDirect}}
import { ACCOUNT_CREDENTIALS, type AccountCredentials } from "./account-credentials.port"
// {{/signUpDirect}}
import { IdentityError, IdentityErrorCode } from "./errors/identity.error"
import { IDENTITY_AUTH_PASSWORDS, IDENTITY_SIGN_IN_BUDGET } from "./identity.decorators"
import { IdentitySignInLogEvent } from "./identity-sign-in.log-events"
import { accountByEmailRow, accountByIdRow } from "@tests/fixtures/builders/identity.builder"
import { IdentityAuthenticatorService } from "./authenticator.service"
// {{#signUpDirect}}
import { IdentitySessionEntity } from "./persistence/entities"
// {{/signUpDirect}}

/** The statements callDbFunction sends for the account doors. */
const USER_BY_EMAIL = 'SELECT * FROM "public"."be_auth_user_by_email"($1)'
const USER_BY_ID = 'SELECT * FROM "public"."be_auth_user_by_id"($1)'
const USER_BY_GOOGLE = 'SELECT * FROM "public"."be_auth_user_by_google"($1)'
const CREATE_USER = 'SELECT * FROM "public"."be_auth_create_user"($1, $2, $3, $4, $5, $6)'
const LINK_GOOGLE = 'SELECT * FROM "public"."be_auth_link_google"($1, $2, $3, $4)'
const TOUCH_USER = 'SELECT * FROM "public"."be_auth_touch_user"($1, $2, $3, $4)'
// {{#signUpDirect}}
const SET_PASSWORD = 'SELECT * FROM "public"."be_auth_set_password"($1, $2, $3, $4)'
const CLEAR_PROFILE = 'SELECT * FROM "public"."be_auth_clear_profile"($1, $2)'
// {{/signUpDirect}}
const USER_BY_PROVIDER = 'SELECT * FROM "public"."be_auth_user_by_provider"($1, $2)'
const LINK_PROVIDER = 'SELECT * FROM "public"."be_auth_link_provider"($1, $2, $3, $4, $5)'

const NEW_ID = "00000000-0000-4000-8000-000000000001"
const AT = "2026-02-03T04:05:06.000Z"
const NOW = new Date(AT)

const profile = (patch: Partial<GoogleProfile> = {}): GoogleProfile => ({
    subject: "g-1",
    email: "A@Example.test",
    emailVerified: true,
    name: "A",
    picture: null,
    ...patch,
})

type ProviderProfile = GoogleProfile & { provider: string }

const githubProfile = (patch: Partial<ProviderProfile> = {}) => ({
    ...profile({ subject: "gh-1" }),
    provider: "github",
    ...patch,
})

type Stubs = ReadonlyArray<readonly [string, unknown]>

const build = async (answers: Stubs, matches = true) => {
    // {{#signUpMail}}
    const entityManager: MockEntityManager =
        answers.length === 0 ? mockEntityManager() : mockEntityManager({ query: answers })
    // {{/signUpMail}}
    // {{#signUpDirect}}
    const entityManager: MockEntityManager =
        answers.length === 0
            ? mockEntityManager()
            : mockEntityManager({ query: answers, delete: [IdentitySessionEntity, {}] })
    const credentials = mock<AccountCredentials>()
    // {{/signUpDirect}}
    fakeTransaction(entityManager)
    const passwords = mock<AuthPasswords>()
    passwords.verify.mockResolvedValue(matches)
    const budget = mock<SignInBudget>()
    budget.counted.mockImplementation(async (_kind, _address, check) => (await check()).value)
    const logger = mock<Logger>()
    const moduleRef = await Test.createTestingModule({
        providers: [
            IdentityAuthenticatorService,
            { provide: {{identityEntityManagerToken}}, useValue: entityManager },
            { provide: IDENTITY_AUTH_PASSWORDS, useValue: passwords },
            { provide: IDENTITY_SIGN_IN_BUDGET, useValue: budget },
            { provide: CLOCK, useValue: new FakeClock(AT) },
            { provide: IDS, useValue: fakeIds() },
            { provide: LOGGER, useValue: logger },
            // {{#signUpDirect}}
            { provide: ACCOUNT_CREDENTIALS, useValue: credentials },
            // {{/signUpDirect}}
        ],
    }).compile()
    // {{#signUpMail}}
    return { subject: moduleRef.get(IdentityAuthenticatorService), entityManager, passwords, budget, logger }
    // {{/signUpMail}}
    // {{#signUpDirect}}
    return {
        subject: moduleRef.get(IdentityAuthenticatorService),
        entityManager,
        passwords,
        budget,
        logger,
        credentials,
    }
    // {{/signUpDirect}}
}

const refusal = (code: string): unknown => expect.objectContaining({ code })

describe("IdentityAuthenticatorService.verifyPassword", () => {
    it("answers the person of a right pair, normalising the address, and records the sign-in through the door", async () => {
        const { subject, entityManager, passwords, budget } = await build([
            [USER_BY_EMAIL, [accountByEmailRow()]],
            [TOUCH_USER, []],
        ])

        expect(await subject.verifyPassword("  A@Example.test ", "correct horse")).toEqual({
            userId: "u-1",
            email: "a@example.test",
        })

        expect(budget.counted).toHaveBeenCalledWith("login", "a@example.test", expect.any(Function))
        expect(passwords.verify).toHaveBeenCalledWith("correct horse", "hash")
        expect(entityManager.query).toHaveBeenCalledWith(USER_BY_EMAIL, ["a@example.test"])
        expect(entityManager.query).toHaveBeenCalledWith(TOUCH_USER, ["u-1", NOW, false, "{}"])
    })

    it("refuses an unknown address and a wrong password with the same code, and still spends the check on a decoy", async () => {
        const unknown = await build([[USER_BY_EMAIL, []]])
        const wrong = await build([[USER_BY_EMAIL, [accountByEmailRow()]]], false)

        await expect(unknown.subject.verifyPassword("a@example.test", "pw")).rejects.toEqual(
            refusal(IdentityErrorCode.PairRefused),
        )
        await expect(wrong.subject.verifyPassword("a@example.test", "pw")).rejects.toBeInstanceOf(IdentityError)
        expect(unknown.passwords.verify).toHaveBeenCalledWith("pw", "")
        expect(wrong.entityManager.query).not.toHaveBeenCalledWith(TOUCH_USER, expect.anything())
    })

    it("compares an empty password for one bcrypt cannot read, an account without a hash against the decoy", async () => {
        const { subject, passwords } = await build([[USER_BY_EMAIL, [accountByEmailRow("passwordless")]]], false)

        await expect(subject.verifyPassword("a@example.test", "x".repeat(100))).rejects.toBeInstanceOf(IdentityError)

        expect(passwords.verify).toHaveBeenCalledWith("", "")
    })

    // {{#signUpMail}}
    it("refuses a disabled account and an unconfirmed one after the password was right, recording no sign-in", async () => {
        const disabled = await build([[USER_BY_EMAIL, [accountByEmailRow("disabled")]]])
        const unconfirmed = await build([[USER_BY_EMAIL, [accountByEmailRow("unconfirmed")]]])

        await expect(disabled.subject.verifyPassword("a@example.test", "pw")).rejects.toEqual(
            refusal(IdentityErrorCode.AccountDisabled),
        )
        await expect(unconfirmed.subject.verifyPassword("a@example.test", "pw")).rejects.toEqual(
            refusal(IdentityErrorCode.EmailNotConfirmed),
        )
        expect(disabled.entityManager.query).not.toHaveBeenCalledWith(TOUCH_USER, expect.anything())
        expect(unconfirmed.entityManager.query).not.toHaveBeenCalledWith(TOUCH_USER, expect.anything())
    })
    // {{/signUpMail}}
    // {{#signUpDirect}}
    it("refuses a disabled account after the password was right, recording no sign-in", async () => {
        const { subject, entityManager } = await build([[USER_BY_EMAIL, [accountByEmailRow("disabled")]]])

        await expect(subject.verifyPassword("a@example.test", "pw")).rejects.toEqual(
            refusal(IdentityErrorCode.AccountDisabled),
        )
        expect(entityManager.query).not.toHaveBeenCalledWith(TOUCH_USER, expect.anything())
    })

    it("signs in an account whose address nobody proved, and leaves it unproven", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_EMAIL, [accountByEmailRow("unconfirmed")]],
            [TOUCH_USER, []],
        ])

        expect(await subject.verifyPassword("a@example.test", "pw")).toEqual({
            userId: "u-1",
            email: "a@example.test",
        })
        expect(entityManager.query).toHaveBeenCalledWith(TOUCH_USER, ["u-1", NOW, false, "{}"])
    })
    // {{/signUpDirect}}
})

// {{#signUpDirect}}
describe("IdentityAuthenticatorService.passwordStands", () => {
    it("answers whether the account still has a password, once the row of the account is free", async () => {
        const stands = await build([
            [TOUCH_USER, []],
            [USER_BY_EMAIL, [accountByEmailRow("unconfirmed")]],
        ])
        const reclaimed = await build([
            [TOUCH_USER, []],
            [USER_BY_EMAIL, [accountByEmailRow("passwordless")]],
        ])

        expect(await stands.subject.passwordStands("u-1", "a@example.test")).toBe(true)
        expect(await stands.subject.passwordStands("u-2", "a@example.test")).toBe(false)
        expect(await reclaimed.subject.passwordStands("u-1", "a@example.test")).toBe(false)
        expect(reclaimed.entityManager.query.mock.calls.map(([sql]) => sql)).toEqual([TOUCH_USER, USER_BY_EMAIL])
    })
})

describe("IdentityAuthenticatorService (an account whose address nobody proved)", () => {
    const reclaimed: Stubs = [
        [USER_BY_GOOGLE, [{ be_auth_user_by_google: null }]],
        [USER_BY_PROVIDER, [{ be_auth_user_by_provider: null }]],
        [USER_BY_EMAIL, [accountByEmailRow("unconfirmed")]],
        [SET_PASSWORD, []],
        [CLEAR_PROFILE, []],
        [LINK_GOOGLE, []],
        [LINK_PROVIDER, []],
        [TOUCH_USER, []],
        [USER_BY_ID, [accountByIdRow()]],
    ]

    it.each(["google", "github"])(
        "removes the password and the profile and ends the sessions and the other credentials before it links %s, and logs the id alone",
        async (method) => {
            const { subject, entityManager, credentials, logger } = await build(reclaimed)

            const signedIn =
                method === "google" ? subject.signInWithGoogle(profile()) : subject.signInWithProvider(githubProfile())
            expect(await signedIn).toEqual({ userId: "u-1", email: "a@example.test" })

            const link = method === "google" ? LINK_GOOGLE : LINK_PROVIDER
            const linkedAt = entityManager.query.mock.calls.findIndex(([sql]) => sql === link)
            const linkOrder = entityManager.query.mock.invocationCallOrder[linkedAt] ?? 0
            const before = entityManager.query.mock.calls.slice(0, linkedAt)
            expect(before).toContainEqual([SET_PASSWORD, ["u-1", null, false, NOW]])
            expect(before).toContainEqual([CLEAR_PROFILE, ["u-1", NOW]])
            expect(entityManager.delete).toHaveBeenCalledWith(IdentitySessionEntity, { userId: "u-1" })
            expect(entityManager.delete.mock.invocationCallOrder[0]).toBeLessThan(linkOrder)
            expect(credentials.endAll).toHaveBeenCalledWith(expect.anything(), "u-1", NOW)
            expect(isTransactionManager(credentials.endAll.mock.calls[0]?.[0])).toBe(true)
            expect(credentials.endAll.mock.invocationCallOrder[0]).toBeLessThan(linkOrder)
            expect(logger.warn).toHaveBeenCalledWith(IdentitySignInLogEvent.AccountReclaimed, { userId: "u-1" })
        },
    )

    it("links nothing when a credential of the account cannot be ended", async () => {
        const { subject, entityManager, credentials } = await build(reclaimed)
        credentials.endAll.mockRejectedValue(new Error("down"))

        await expect(subject.signInWithGoogle(profile())).rejects.toThrow("down")

        expect(entityManager.query).not.toHaveBeenCalledWith(LINK_GOOGLE, expect.anything())
    })

    it("leaves the password and the sessions of an account whose address was proven", async () => {
        const { subject, entityManager, credentials } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: null }]],
            [USER_BY_EMAIL, [accountByEmailRow()]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow()]],
        ])

        await subject.signInWithGoogle(profile())

        expect(entityManager.query).not.toHaveBeenCalledWith(SET_PASSWORD, expect.anything())
        expect(entityManager.query).not.toHaveBeenCalledWith(CLEAR_PROFILE, expect.anything())
        expect(entityManager.delete).not.toHaveBeenCalled()
        expect(credentials.endAll).not.toHaveBeenCalled()
    })
})

// {{/signUpDirect}}
describe("IdentityAuthenticatorService.signInWithGoogle", () => {
    it("refuses a profile without a verified address, and calls no door", async () => {
        const { subject, entityManager } = await build([])

        await expect(subject.signInWithGoogle(profile({ emailVerified: false }))).rejects.toEqual(
            refusal(PassportErrorCode.GoogleRejected),
        )
        await expect(subject.signInWithGoogle(profile({ email: null }))).rejects.toEqual(
            refusal(PassportErrorCode.GoogleRejected),
        )
        expect(entityManager.query).not.toHaveBeenCalled()
    })

    it("signs in the account a Google subject is already linked to, confirming its mailbox", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: "u-1" }]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow()]],
        ])

        expect(await subject.signInWithGoogle(profile())).toEqual({ userId: "u-1", email: "a@example.test" })

        expect(entityManager.query).not.toHaveBeenCalledWith(USER_BY_EMAIL, expect.anything())
        expect(entityManager.query).not.toHaveBeenCalledWith(CREATE_USER, expect.anything())
        expect(entityManager.query).toHaveBeenCalledWith(TOUCH_USER, [
            "u-1",
            NOW,
            true,
            expect.stringContaining('"full_name":"A"'),
        ])
    })

    it("answers the full name the account's profile keys hold with the person", async () => {
        const { subject } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: "u-1" }]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow("named")]],
        ])

        expect(await subject.signInWithGoogle(profile())).toEqual({
            userId: "u-1",
            email: "a@example.test",
            name: "Ada Lovelace",
        })
    })

    it("links an existing account by its verified address", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: null }]],
            [USER_BY_EMAIL, [accountByEmailRow()]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow()]],
        ])

        expect(await subject.signInWithGoogle(profile())).toEqual({ userId: "u-1", email: "a@example.test" })

        expect(entityManager.query).toHaveBeenCalledWith(USER_BY_EMAIL, ["a@example.test"])
        expect(entityManager.query).toHaveBeenCalledWith(LINK_GOOGLE, [
            "u-1",
            "g-1",
            expect.stringContaining('"sub":"g-1"'),
            NOW,
        ])
        expect(entityManager.query).not.toHaveBeenCalledWith(CREATE_USER, expect.anything())
    })
})

describe("IdentityAuthenticatorService.signInWithGoogle (new accounts and refusals)", () => {
    it("creates the account of a new person, links their Google identity and logs the id alone", async () => {
        const { subject, entityManager, logger } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: null }]],
            [USER_BY_EMAIL, []],
            [CREATE_USER, [{ be_auth_create_user: NEW_ID }]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow("live", NEW_ID)]],
        ])

        expect(await subject.signInWithGoogle(profile())).toEqual({ userId: NEW_ID, email: "a@example.test" })

        expect(entityManager.query).toHaveBeenCalledWith(CREATE_USER, [
            NEW_ID,
            "a@example.test",
            null,
            true,
            expect.stringContaining('"full_name":"A"'),
            NOW,
        ])
        expect(entityManager.query).toHaveBeenCalledWith(LINK_GOOGLE, [
            NEW_ID,
            "g-1",
            expect.stringContaining("g-1"),
            NOW,
        ])
        expect(logger.info).toHaveBeenCalledWith(IdentitySignInLogEvent.AccountCreated, { userId: NEW_ID })
    })

    it("fills only the profile keys the Google profile has", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: "u-1" }]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow()]],
        ])

        await subject.signInWithGoogle(profile({ name: null, picture: "https://img.example.test/a.png" }))

        const keys = {
            avatar_url: "https://img.example.test/a.png",
            picture: "https://img.example.test/a.png",
            email: "A@Example.test",
            email_verified: true,
        }
        expect(entityManager.query).toHaveBeenCalledWith(TOUCH_USER, ["u-1", NOW, true, JSON.stringify(keys)])
    })
})

describe("IdentityAuthenticatorService.signInWithGoogle (refusals of a new account)", () => {
    it("refuses when the create door answers no account", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: null }]],
            [USER_BY_EMAIL, []],
            [CREATE_USER, []],
        ])

        await expect(subject.signInWithGoogle(profile())).rejects.toEqual(refusal(PassportErrorCode.GoogleRejected))
        expect(entityManager.query).not.toHaveBeenCalledWith(LINK_GOOGLE, expect.anything())
    })

    it("refuses a disabled account and an account that cannot be read back", async () => {
        const linked: Stubs = [
            [USER_BY_GOOGLE, [{ be_auth_user_by_google: "u-1" }]],
            [LINK_GOOGLE, []],
            [TOUCH_USER, []],
        ]
        const disabled = await build([...linked, [USER_BY_ID, [accountByIdRow("disabled")]]])
        const gone = await build([...linked, [USER_BY_ID, []]])
        const addressless = await build([...linked, [USER_BY_ID, [accountByIdRow("addressless")]]])

        await expect(disabled.subject.signInWithGoogle(profile())).rejects.toEqual(
            refusal(IdentityErrorCode.AccountDisabled),
        )
        await expect(gone.subject.signInWithGoogle(profile())).rejects.toEqual(
            refusal(PassportErrorCode.GoogleRejected),
        )
        await expect(addressless.subject.signInWithGoogle(profile())).rejects.toEqual(
            refusal(PassportErrorCode.GoogleRejected),
        )
    })
})

describe("IdentityAuthenticatorService.signInWithProvider", () => {
    it("signs in the account a provider subject is already linked to, through the provider doors", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_PROVIDER, [{ be_auth_user_by_provider: "u-1" }]],
            [LINK_PROVIDER, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow("named")]],
        ])

        expect(await subject.signInWithProvider(githubProfile())).toEqual({
            userId: "u-1",
            email: "a@example.test",
            name: "Ada Lovelace",
        })

        expect(entityManager.query).toHaveBeenCalledWith(USER_BY_PROVIDER, ["github", "gh-1"])
        expect(entityManager.query).not.toHaveBeenCalledWith(USER_BY_GOOGLE, expect.anything())
        expect(entityManager.query).not.toHaveBeenCalledWith(USER_BY_EMAIL, expect.anything())
        expect(entityManager.query).toHaveBeenCalledWith(TOUCH_USER, [
            "u-1",
            NOW,
            true,
            expect.stringContaining('"full_name":"A"'),
        ])
    })

    it("links an existing account by its verified address", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_PROVIDER, [{ be_auth_user_by_provider: null }]],
            [USER_BY_EMAIL, [accountByEmailRow()]],
            [LINK_PROVIDER, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow()]],
        ])

        expect(await subject.signInWithProvider(githubProfile())).toEqual({ userId: "u-1", email: "a@example.test" })

        expect(entityManager.query).toHaveBeenCalledWith(USER_BY_EMAIL, ["a@example.test"])
        expect(entityManager.query).toHaveBeenCalledWith(LINK_PROVIDER, [
            "u-1",
            "github",
            "gh-1",
            expect.stringContaining('"sub":"gh-1"'),
            NOW,
        ])
        expect(entityManager.query).not.toHaveBeenCalledWith(CREATE_USER, expect.anything())
        expect(entityManager.query).not.toHaveBeenCalledWith(LINK_GOOGLE, expect.anything())
    })

    it("creates the account of a new person, with their full name, and links the provider identity", async () => {
        const { subject, entityManager, logger } = await build([
            [USER_BY_PROVIDER, [{ be_auth_user_by_provider: null }]],
            [USER_BY_EMAIL, []],
            [CREATE_USER, [{ be_auth_create_user: NEW_ID }]],
            [LINK_PROVIDER, []],
            [TOUCH_USER, []],
            [USER_BY_ID, [accountByIdRow("live", NEW_ID)]],
        ])

        expect(await subject.signInWithProvider(githubProfile())).toEqual({ userId: NEW_ID, email: "a@example.test" })

        expect(entityManager.query).toHaveBeenCalledWith(CREATE_USER, [
            NEW_ID,
            "a@example.test",
            null,
            true,
            expect.stringContaining('"full_name":"A"'),
            NOW,
        ])
        expect(entityManager.query).toHaveBeenCalledWith(LINK_PROVIDER, [
            NEW_ID,
            "github",
            "gh-1",
            expect.stringContaining('"email_verified":true'),
            NOW,
        ])
        expect(logger.info).toHaveBeenCalledWith(IdentitySignInLogEvent.AccountCreated, { userId: NEW_ID })
    })
})

describe("IdentityAuthenticatorService.signInWithProvider (refusals)", () => {
    it("refuses a profile without a verified address with ProviderRejected, and calls no door", async () => {
        const { subject, entityManager } = await build([])

        await expect(subject.signInWithProvider(githubProfile({ emailVerified: false }))).rejects.toEqual(
            refusal(PassportErrorCode.ProviderRejected),
        )
        await expect(subject.signInWithProvider(githubProfile({ email: null }))).rejects.toEqual(
            refusal(PassportErrorCode.ProviderRejected),
        )
        expect(entityManager.query).not.toHaveBeenCalled()
    })

    it("refuses a provider the app does not name with ProviderRejected, and calls no door", async () => {
        const { subject, entityManager } = await build([])

        await expect(subject.signInWithProvider(githubProfile({ provider: "gitlab" }))).rejects.toEqual(
            refusal(PassportErrorCode.ProviderRejected),
        )
        await expect(subject.signInWithProvider(githubProfile({ provider: "google" }))).rejects.toEqual(
            refusal(PassportErrorCode.ProviderRejected),
        )
        expect(entityManager.query).not.toHaveBeenCalled()
    })
})
