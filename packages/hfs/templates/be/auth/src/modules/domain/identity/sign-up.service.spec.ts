// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import "reflect-metadata"
import { Test } from "@nestjs/testing"
import { FakeClock, fakeIds, mock, mockEntityManager } from "@starci/jest-preset"
import { AuthError } from "@modules/integrations/passport"
import type { AccessGrant, AuthPasswords, HttpExchange, SignInBudget } from "@modules/integrations/passport"
import { CLOCK } from "@modules/platform/clock"
import { {{identityEntityManagerToken}} } from "@modules/platform/database"
import { IDS } from "@modules/platform/ids"
import { IdentityErrorCode } from "./errors/identity.error"
import { IDENTITY_AUTH_PASSWORDS, IDENTITY_SIGN_IN_BUDGET } from "./identity.decorators"
import { accountByEmailRow } from "@tests/fixtures/builders/identity.builder"
import { IdentitySignInService } from "./sign-in.service"
import { IdentitySignUpService } from "./sign-up.service"

/** The statements callDbFunction sends for the account doors the sign-up uses. */
const USER_BY_EMAIL = 'SELECT * FROM "public"."be_auth_user_by_email"($1)'
const CREATE_USER = 'SELECT * FROM "public"."be_auth_create_user"($1, $2, $3, $4, $5, $6)'

const NEW_ID = "00000000-0000-4000-8000-000000000001"
const AT = "2026-02-03T04:05:06.000Z"
const NOW = new Date(AT)
const EXCHANGE = mock<HttpExchange>()
const GRANT: AccessGrant = {
    accessToken: "token",
    expiresIn: 900,
    expiresAt: "2026-02-03T04:20:06.000Z",
    user: { id: NEW_ID, email: "new@example.test" },
}
const DETAILS = { email: " New@Example.test ", password: "correct horse", name: undefined }

const refusal = (code: string): unknown => expect.objectContaining({ code })

const build = async (query: ReadonlyArray<readonly [string, unknown]> = []) => {
    const entityManager = query.length === 0 ? mockEntityManager() : mockEntityManager({ query })
    const passwords = mock<AuthPasswords>()
    passwords.hash.mockResolvedValue("new-hash")
    const budget = mock<SignInBudget>()
    budget.admit.mockResolvedValue(undefined)
    budget.clear.mockResolvedValue(undefined)
    const signIn = mock<IdentitySignInService>()
    signIn.login.mockResolvedValue(GRANT)
    const moduleRef = await Test.createTestingModule({
        providers: [
            IdentitySignUpService,
            { provide: {{identityEntityManagerToken}}, useValue: entityManager },
            { provide: IDENTITY_AUTH_PASSWORDS, useValue: passwords },
            { provide: IDENTITY_SIGN_IN_BUDGET, useValue: budget },
            { provide: CLOCK, useValue: new FakeClock(AT) },
            { provide: IDS, useValue: fakeIds() },
            { provide: IdentitySignInService, useValue: signIn },
        ],
    }).compile()
    return { subject: moduleRef.get(IdentitySignUpService), entityManager, passwords, budget, signIn }
}

describe("IdentitySignUpService.signup", () => {
    it("creates an account whose address is not proven and answers the grant of the login door", async () => {
        const { subject, entityManager, budget, signIn } = await build([
            [USER_BY_EMAIL, []],
            [CREATE_USER, [{ be_auth_create_user: NEW_ID }]],
        ])

        expect(await subject.signup(EXCHANGE, DETAILS)).toBe(GRANT)

        expect(budget.admit).toHaveBeenCalledWith("signup", "new@example.test")
        expect(entityManager.query).toHaveBeenCalledWith(CREATE_USER, [
            NEW_ID,
            "new@example.test",
            "new-hash",
            false,
            "{}",
            NOW,
        ])
        expect(budget.clear).toHaveBeenCalledWith("login", "new@example.test")
        expect(signIn.login).toHaveBeenCalledWith(EXCHANGE)
    })

    it("keeps the full name in the profile keys", async () => {
        const { subject, entityManager } = await build([
            [USER_BY_EMAIL, []],
            [CREATE_USER, [{ be_auth_create_user: NEW_ID }]],
        ])

        await subject.signup(EXCHANGE, { ...DETAILS, name: "Ada Lovelace" })

        expect(entityManager.query).toHaveBeenCalledWith(
            CREATE_USER,
            expect.arrayContaining([JSON.stringify({ full_name: "Ada Lovelace", name: "Ada Lovelace" })]),
        )
    })
})

describe("IdentitySignUpService.signup (refusals)", () => {
    it("refuses an address that has an account, counting the attempt, without creating one or signing anyone in", async () => {
        const { subject, entityManager, budget, signIn } = await build([[USER_BY_EMAIL, [accountByEmailRow()]]])

        await expect(subject.signup(EXCHANGE, DETAILS)).rejects.toEqual(refusal(IdentityErrorCode.EmailTaken))

        expect(budget.admit).toHaveBeenCalledWith("signup", "new@example.test")
        expect(entityManager.query).not.toHaveBeenCalledWith(CREATE_USER, expect.anything())
        expect(signIn.login).not.toHaveBeenCalled()
    })

    it("refuses an address over its budget before it reads any account", async () => {
        const { subject, entityManager, budget } = await build()
        budget.admit.mockRejectedValue(new AuthError("IDENTITY_TOO_MANY_ATTEMPTS"))

        await expect(subject.signup(EXCHANGE, DETAILS)).rejects.toEqual(refusal(IdentityErrorCode.TooManyAttempts))

        expect(entityManager.query).not.toHaveBeenCalled()
    })

    it("passes a failure of the budget on as it is", async () => {
        const { subject, budget } = await build()
        const failure = new Error("down")
        budget.admit.mockRejectedValue(failure)

        await expect(subject.signup(EXCHANGE, DETAILS)).rejects.toBe(failure)
    })

    it("refuses a password outside the policy before it reads any account", async () => {
        const { subject, entityManager } = await build()

        await expect(subject.signup(EXCHANGE, { ...DETAILS, password: "short" })).rejects.toEqual(
            refusal(IdentityErrorCode.PasswordInvalid),
        )

        expect(entityManager.query).not.toHaveBeenCalled()
    })
})

describe("IdentitySignUpService.signup (an insert that fails)", () => {
    it("refuses the later of two sign-ups of one address like any taken address", async () => {
        const { subject, entityManager, signIn } = await build([[USER_BY_EMAIL, []]])
        entityManager.query
            .mockResolvedValueOnce([])
            .mockRejectedValueOnce(new Error("duplicate key"))
            .mockResolvedValueOnce([accountByEmailRow()])

        await expect(subject.signup(EXCHANGE, DETAILS)).rejects.toEqual(refusal(IdentityErrorCode.EmailTaken))

        expect(signIn.login).not.toHaveBeenCalled()
    })

    it("passes any other failure on as it is", async () => {
        const { subject, entityManager } = await build([[USER_BY_EMAIL, []]])
        const failure = new Error("connection lost")
        entityManager.query.mockResolvedValueOnce([]).mockRejectedValueOnce(failure).mockResolvedValueOnce([])

        await expect(subject.signup(EXCHANGE, DETAILS)).rejects.toBe(failure)
    })
})
