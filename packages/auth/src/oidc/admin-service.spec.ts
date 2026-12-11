import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { OIDC_ERROR_CODES } from "../contracts/oidc.ts"
import { FakeClock, FakeOidcIssuer } from "../testing/index.ts"
import { OidcError } from "./errors.ts"
import { createOidc } from "./oidc.ts"
import type { OidcOptions } from "./options.ts"

const ROLES = ["quan-tri", "trien-khai", "cap-phep", "xem"]
const SERVICE = { clientId: "staff-admin", clientSecret: "admin-s3cret" }

const thrown = (code: string): ((error: unknown) => boolean) => (error: unknown) => error instanceof OidcError && error.code === code

/** A realm with a sign-in client that holds no admin power (password grant only) and a separate service-account client for the admin API. */
const setup = async (overrides: Partial<OidcOptions> = {}) => {
    const clock = new FakeClock()
    const issuer = await FakeOidcIssuer.create({ clock, clientId: "staff-be", clientSecret: "be-s3cret", adminClient: SERVICE, realmRoles: ROLES })
    // the sign-in client names neither a callback nor a post-logout address: it only uses the password grant
    const oidc = createOidc(issuer.options({ client: { clientId: "staff-be", clientSecret: "be-s3cret" }, ...overrides }))
    return { issuer, clock, oidc, admin: oidc.admin }
}

describe("OidcAdminClient as its own service account", () => {
    it("takes its token with the admin client's credentials, never the sign-in client's", async () => {
        const { issuer, admin } = await setup()
        assert.deepEqual(await admin.listUsers(), [])
        assert.equal(issuer.count("/protocol/openid-connect/token"), 1)
    })

    it("is Rejected for a wrong admin secret and a configuration error for an admin client without one", async () => {
        const { issuer } = await setup()
        const wrong = createOidc(issuer.options({ admin: { clientId: SERVICE.clientId, clientSecret: "nope" } })).admin
        await assert.rejects(wrong.listUsers(), thrown(OIDC_ERROR_CODES.Rejected))
        const bare = createOidc({ ...issuer.options(), admin: { clientId: SERVICE.clientId, clientSecret: undefined as unknown as string } }).admin
        await assert.rejects(bare.listUsers(), thrown(OIDC_ERROR_CODES.ConfigurationInvalid))
    })

    it("refuses an admin registration without a client id", async () => {
        const { issuer } = await setup()
        assert.throws(() => createOidc(issuer.options({ admin: { clientId: "", clientSecret: "x" } })), thrown(OIDC_ERROR_CODES.ConfigurationInvalid))
    })

    it("lets a password-only sign-in client sign staff in without a callback or post-logout address", async () => {
        const { issuer, oidc } = await setup()
        issuer.seedUser({ username: "mai", password: "long enough 1", roles: ["xem"] })
        const grant = await oidc.tokenClient.passwordGrant("mai", "long enough 1")
        assert.deepEqual(grant.roles, ["xem"])
        const flow = oidc.client
        assert.ok(flow !== null)
        await assert.rejects(flow.authorization({ state: "s", nonce: "n", challenge: "c" }), thrown(OIDC_ERROR_CODES.ConfigurationInvalid))
        await assert.rejects(flow.exchange({ code: "c", verifier: "v", nonce: "n" }), thrown(OIDC_ERROR_CODES.ConfigurationInvalid))
        await assert.rejects(flow.logout(), thrown(OIDC_ERROR_CODES.ConfigurationInvalid))
    })
})

describe("OidcAdminClient accounts without an email", () => {
    it("creates an API-only account with a name, attributes and no password, then finds it by username", async () => {
        const { admin } = await setup()
        const created = await admin.createUser({ username: "Mai", name: "Mai Tran", attributes: { team: ["ops"] } })
        const found = await admin.findUserByUsername("mai")
        assert.ok(found !== null)
        assert.equal(found.subject, created.subject)
        assert.equal(found.name, "Mai Tran")
        assert.equal(found.email, undefined)
        assert.equal(found.enabled, true)
        assert.deepEqual(found.attributes, { team: ["ops"] })
        assert.ok(found.createdAt instanceof Date)
        assert.equal(await admin.findUserByUsername("ghost"), null)
    })

    it("answers EmailRegistered for a taken username and can create a locked account", async () => {
        const { issuer, admin } = await setup()
        issuer.seedUser({ username: "taken", password: "long enough 1" })
        await assert.rejects(admin.createUser({ username: "taken" }), thrown(OIDC_ERROR_CODES.EmailRegistered))
        const locked = await admin.createUser({ username: "off", enabled: false })
        assert.equal((await admin.getUser(locked.subject))?.enabled, false)
    })
})

describe("OidcAdminClient list and find", () => {
    it("lists a window of accounts and searches them", async () => {
        const { issuer, admin } = await setup()
        for (const username of ["ann", "bob", "cy"]) issuer.seedUser({ username, password: "long enough 1", name: `Name ${username}` })
        assert.deepEqual((await admin.listUsers()).map((user) => user.username), ["ann", "bob", "cy"])
        assert.deepEqual((await admin.listUsers({ first: 1, max: 1 })).map((user) => user.username), ["bob"])
        assert.deepEqual((await admin.listUsers({ search: "NAME C" })).map((user) => user.username), ["cy"])
    })

    it("reads one account by subject and answers null for a stranger", async () => {
        const { issuer, admin } = await setup()
        const seeded = issuer.seedUser({ username: "mai", password: "long enough 1" })
        assert.equal((await admin.getUser(seeded.id))?.username, "mai")
        assert.equal(await admin.getUser("ghost"), null)
    })

    it("finds the accounts that hold a realm role and refuses a role the realm lacks", async () => {
        const { issuer, admin } = await setup()
        issuer.seedUser({ username: "boss", password: "long enough 1", roles: ["quan-tri"] })
        issuer.seedUser({ username: "viewer", password: "long enough 1", roles: ["xem"] })
        assert.deepEqual((await admin.findUsersByRealmRole("quan-tri")).map((user) => user.username), ["boss"])
        assert.deepEqual(await admin.findUsersByRealmRole("cap-phep"), [])
        await assert.rejects(admin.findUsersByRealmRole("nope"), thrown(OIDC_ERROR_CODES.NotFound))
    })

    it("is Rejected for an answer that is not a user", async () => {
        const { issuer } = await setup()
        const odd = createOidc(issuer.options({ http: { request: (request) => (request.url.includes("/admin/") && request.method === "GET" ? Promise.resolve({ status: 200, body: { id: 7 } }) : issuer.http.request(request)) } })).admin
        await assert.rejects(odd.getUser("u"), thrown(OIDC_ERROR_CODES.Rejected))
    })
})

describe("OidcAdminClient realm roles", () => {
    it("adds roles an account lacks, leaves the ones it holds and reads them back", async () => {
        const { issuer, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1", roles: ["xem"] })
        await admin.addRealmRoles(user.id, ["xem", "cap-phep", "cap-phep"])
        assert.deepEqual([...(await admin.realmRolesOf(user.id))].sort(), ["cap-phep", "xem"])
        const before = issuer.requests.length
        await admin.addRealmRoles(user.id, ["xem"])
        assert.equal(issuer.requests.slice(before).some((request) => request.method === "POST" && request.path.endsWith("/role-mappings/realm")), false)
    })

    it("removes roles an account holds and ignores the ones it does not", async () => {
        const { issuer, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1", roles: ["xem", "cap-phep"] })
        await admin.removeRealmRoles(user.id, ["cap-phep", "quan-tri"])
        assert.deepEqual(await admin.realmRolesOf(user.id), ["xem"])
        await admin.removeRealmRoles(user.id, ["quan-tri"])
        assert.deepEqual(issuer.findUser(user.id)?.roles, ["xem"])
    })

    it("answers NotFound for an unknown account or role", async () => {
        const { issuer, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1" })
        await assert.rejects(admin.realmRolesOf("ghost"), thrown(OIDC_ERROR_CODES.NotFound))
        await assert.rejects(admin.addRealmRoles("ghost", ["xem"]), thrown(OIDC_ERROR_CODES.NotFound))
        await assert.rejects(admin.removeRealmRoles("ghost", ["xem"]), thrown(OIDC_ERROR_CODES.NotFound))
        await assert.rejects(admin.addRealmRoles(user.id, ["nope"]), thrown(OIDC_ERROR_CODES.NotFound))
    })

    it("is Rejected when the provider refuses the mapping", async () => {
        const { issuer } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1", roles: ["xem"] })
        const refusing = createOidc(issuer.options({ http: { request: (request) => (request.url.includes("/role-mappings/") && request.method !== "GET" ? Promise.resolve({ status: 403, body: undefined }) : issuer.http.request(request)) } })).admin
        await assert.rejects(refusing.addRealmRoles(user.id, ["cap-phep"]), thrown(OIDC_ERROR_CODES.Rejected))
        await assert.rejects(refusing.removeRealmRoles(user.id, ["xem"]), thrown(OIDC_ERROR_CODES.Rejected))
    })
})

describe("OidcAdminClient lock, attributes and temporary password", () => {
    it("locks and unlocks an account, and a locked one cannot sign in", async () => {
        const { issuer, oidc, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1", attributes: { team: ["ops"] } })
        await admin.setEnabled(user.id, false)
        assert.equal(issuer.findUser(user.id)?.enabled, false)
        await assert.rejects(oidc.tokenClient.passwordGrant("mai", "long enough 1"), thrown(OIDC_ERROR_CODES.CredentialsRejected))
        await admin.setEnabled(user.id, true)
        assert.ok(await oidc.tokenClient.passwordGrant("mai", "long enough 1"))
        assert.deepEqual((await admin.getUser(user.id))?.attributes, { team: ["ops"] })
        await assert.rejects(admin.setEnabled("ghost", true), thrown(OIDC_ERROR_CODES.NotFound))
    })

    it("sets attributes by name, keeps the others and removes one with null", async () => {
        const { issuer, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "long enough 1", attributes: { team: ["ops"], badge: ["7"] } })
        await admin.setAttributes(user.id, { first_sign_in: "true", team: ["ops", "ci"], badge: null })
        assert.deepEqual((await admin.getUser(user.id))?.attributes, { team: ["ops", "ci"], first_sign_in: ["true"] })
        await assert.rejects(admin.setAttributes("ghost", { a: "b" }), thrown(OIDC_ERROR_CODES.NotFound))
    })

    it("sets a temporary password that the provider makes the account replace, so the password grant waits for it", async () => {
        const { issuer, oidc, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "old password" })
        await admin.setTemporaryPassword(user.id, "temporary one 1")
        assert.ok(issuer.passwordMatches("mai", "temporary one 1"))
        assert.deepEqual((await admin.getUser(user.id))?.requiredActions, ["UPDATE_PASSWORD"])
        await assert.rejects(oidc.tokenClient.passwordGrant("mai", "temporary one 1"), thrown(OIDC_ERROR_CODES.CredentialsRejected))
        await admin.resetPassword(user.id, "permanent one 1")
        assert.ok(await oidc.tokenClient.passwordGrant("mai", "permanent one 1"))
    })

    it("answers PasswordInvalid for a refused temporary password and NotFound for an unknown account", async () => {
        const { issuer, admin } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "old password" })
        await assert.rejects(admin.setTemporaryPassword(user.id, "short"), thrown(OIDC_ERROR_CODES.PasswordInvalid))
        await assert.rejects(admin.setTemporaryPassword("ghost", "long enough 1"), thrown(OIDC_ERROR_CODES.NotFound))
    })

    it("is Rejected when the provider will not take the update", async () => {
        const { issuer } = await setup()
        const user = issuer.seedUser({ username: "mai", password: "old password" })
        const refusing = createOidc(issuer.options({ http: { request: (request) => (request.method === "PUT" ? Promise.resolve({ status: 403, body: undefined }) : issuer.http.request(request)) } })).admin
        await assert.rejects(refusing.setEnabled(user.id, false), thrown(OIDC_ERROR_CODES.Rejected))
        const odd = createOidc(issuer.options({ http: { request: (request) => (request.method === "GET" && /\/users\/[^/?]+$/u.test(request.url) ? Promise.resolve({ status: 200, body: [] }) : issuer.http.request(request)) } })).admin
        await assert.rejects(odd.setEnabled(user.id, false), thrown(OIDC_ERROR_CODES.Rejected))
    })
})
