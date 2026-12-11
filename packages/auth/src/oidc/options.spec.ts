import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { OIDC_ERROR_CODES } from "../contracts/oidc.ts"
import type { OidcAlgorithm } from "../contracts/oidc.ts"
import { OidcError } from "./errors.ts"
import { isAdmissibleUrl, isInsecureHostAdmitted, resolveOptions } from "./options.ts"
import type { OidcOptions } from "./options.ts"

const base: OidcOptions = { issuer: "https://idp.example.test/realms/app", audience: "api" }

const refusal = (options: OidcOptions, key: string): void => {
    assert.throws(
        () => resolveOptions(options),
        (error: unknown) => error instanceof OidcError && error.code === OIDC_ERROR_CODES.ConfigurationInvalid && error.kind === "invalid" && error.params.key === key,
    )
}

describe("resolveOptions", () => {
    it("applies the defaults: RS256, the realm roles, ten seconds, five seconds of skew", () => {
        const resolved = resolveOptions(base)
        assert.deepEqual(resolved.algorithms, ["RS256"])
        assert.deepEqual(resolved.audience, ["api"])
        assert.equal(resolved.realmRoles, true)
        assert.equal(resolved.timeoutMs, 10_000)
        assert.equal(resolved.clockToleranceSeconds, 5)
        assert.equal(resolved.client, undefined)
    })

    it("refuses an issuer that is not https, carries credentials, a query or a fragment", () => {
        for (const issuer of ["http://idp.example.test/realms/app", "https://user:pw@idp.example.test/realms/app", "https://idp.example.test/realms/app?x=1", "https://idp.example.test/realms/app#f", "not a url"]) {
            refusal({ ...base, issuer }, "issuer")
        }
    })

    it("admits http only when the registration says it is a developer machine or a double", () => {
        assert.equal(resolveOptions({ ...base, issuer: "http://127.0.0.1:8080/realms/app", allowInsecureHttp: true }).allowInsecureHttp, true)
        assert.equal(isAdmissibleUrl("http://127.0.0.1/x", false), false)
        assert.equal(isAdmissibleUrl("ftp://127.0.0.1/x", true), false)
    })

    it("admits http for a cluster-internal service, and for no other name than a developer machine's or a listed one", () => {
        for (const host of ["keycloak.auth.svc", "keycloak.nivo-control-auth.svc:8080", "keycloak.auth.svc.cluster.local", "localhost", "127.0.0.1", "[::1]", "sso.localhost"]) {
            assert.equal(isAdmissibleUrl(`http://${host}/realms/app`, true), true, host)
        }
        for (const host of ["idp.example.test", "keycloak", "keycloak.auth", "10.0.0.5", "evil.svc.example.com", "notsvc"]) {
            assert.equal(isAdmissibleUrl(`http://${host}/realms/app`, true), false, host)
        }
        assert.equal(isAdmissibleUrl("http://keycloak.auth.svc/x", false), false)
        assert.equal(isInsecureHostAdmitted("Keycloak.AUTH.svc."), true)
    })

    it("registers an issuer on a cluster name or on an explicitly listed name, and refuses the same issuer on any other name", () => {
        const cluster = { ...base, issuer: "http://keycloak.auth.svc:8080/realms/app", allowInsecureHttp: true }
        assert.equal(resolveOptions(cluster).issuer, cluster.issuer)
        refusal({ ...cluster, issuer: "http://idp.example.test/realms/app" }, "issuer")
        refusal({ ...cluster, issuer: "http://keycloak.auth.svc:8080/realms/app", allowInsecureHttp: false }, "issuer")
        const short = { ...base, issuer: "http://keycloak:8080/realms/app", allowInsecureHttp: true }
        refusal(short, "issuer")
        assert.deepEqual(resolveOptions({ ...short, insecureHttpHosts: ["Keycloak"] }).insecureHttpHosts, ["keycloak"])
    })

    it("refuses a list of insecure hosts without allowInsecureHttp, and an entry that is not a bare host name", () => {
        refusal({ ...base, insecureHttpHosts: ["keycloak"] }, "insecureHttpHosts")
        for (const entry of ["http://keycloak", "keycloak:8080", "key cloak", "*.svc", ""]) {
            refusal({ ...base, allowInsecureHttp: true, insecureHttpHosts: [entry] }, "insecureHttpHosts")
        }
        assert.deepEqual(resolveOptions({ ...base, insecureHttpHosts: [] }).insecureHttpHosts, [])
    })

    it("refuses an empty audience and an unknown, symmetric or unsigned algorithm", () => {
        refusal({ ...base, audience: [] }, "audience")
        refusal({ ...base, audience: [""] }, "audience")
        refusal({ ...base, algorithms: [] }, "algorithms")
        for (const algorithm of ["none", "HS256", "HS512"]) refusal({ ...base, algorithms: [algorithm as OidcAlgorithm] }, "algorithms")
        assert.deepEqual(resolveOptions({ ...base, audience: ["a", "b"], algorithms: ["ES256", "EdDSA"] }).algorithms, ["ES256", "EdDSA"])
    })

    it("refuses a non-positive deadline or cache time and a negative skew", () => {
        refusal({ ...base, timeoutMs: 0 }, "timeoutMs")
        refusal({ ...base, discoveryTtlMs: -1 }, "discoveryTtlMs")
        refusal({ ...base, jwks: { ttlMs: 0 } }, "jwks.ttlMs")
        refusal({ ...base, jwks: { refreshCooldownMs: Number.NaN } }, "jwks.refreshCooldownMs")
        refusal({ ...base, clockToleranceSeconds: -1 }, "clockToleranceSeconds")
        assert.equal(resolveOptions({ ...base, clockToleranceSeconds: 0 }).clockToleranceSeconds, 0)
    })

    it("validates the client registration: an id, an https callback and post-logout address without a query", () => {
        const client = { clientId: "web", callbackUri: "https://app.example.test/callback", postLogoutUri: "https://app.example.test/signed-out" }
        assert.equal(resolveOptions({ ...base, client }).client?.clientId, "web")
        refusal({ ...base, client: { ...client, clientId: "" } }, "client.clientId")
        refusal({ ...base, client: { ...client, callbackUri: "http://app.example.test/callback" } }, "client.callbackUri")
        refusal({ ...base, client: { ...client, callbackUri: "https://app.example.test/callback?x=1" } }, "client.callbackUri")
        refusal({ ...base, client: { ...client, postLogoutUri: "https://app.example.test/out#frag" } }, "client.postLogoutUri")
    })

    it("needs neither address for a client that only uses the password grant, and still checks one it is given", () => {
        assert.equal(resolveOptions({ ...base, client: { clientId: "web", clientSecret: "s" } }).client?.callbackUri, undefined)
        refusal({ ...base, client: { clientId: "web", postLogoutUri: "http://app.example.test/out" } }, "client.postLogoutUri")
    })

    it("validates the admin registration: a client id", () => {
        assert.equal(resolveOptions({ ...base, admin: { clientId: "svc", clientSecret: "s" } }).admin?.clientId, "svc")
        refusal({ ...base, admin: { clientId: "", clientSecret: "s" } }, "admin.clientId")
    })

    it("maps the roles it reads: the realm by default, the named clients and flat claims", () => {
        const resolved = resolveOptions({ ...base, roles: { realm: false, clients: ["api"], claims: ["groups"] } })
        assert.deepEqual([resolved.realmRoles, resolved.roleClients, resolved.roleClaims], [false, ["api"], ["groups"]])
    })
})
