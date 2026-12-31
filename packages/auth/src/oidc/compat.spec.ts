import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { AuthPrincipal, PrincipalVerifier as ServerPrincipalVerifier } from "../server/index.ts"
import type { OidcPrincipal, PrincipalVerifier } from "../contracts/oidc.ts"
import { createOidc } from "./oidc.ts"
import { FakeOidcIssuer } from "../testing/index.ts"

describe("one interface for both verifiers", () => {
    it("the OIDC verifier is a PrincipalVerifier of @starci/auth, so a guard typed against it does not change", async () => {
        const issuer = await FakeOidcIssuer.create()
        const oidc = createOidc(issuer.options())
        const server: ServerPrincipalVerifier = oidc.verifier
        const own: PrincipalVerifier = oidc.verifier
        const outcome = await server.verify(await issuer.mintAccessToken({ sub: "u" }))
        assert.equal(outcome.kind, "ok")
        assert.equal((await own.verify("junk")).kind, "refused")
        const principal: AuthPrincipal = outcome.value
        assert.equal(principal.role, "authenticated")
    })

    it("the principal is an AuthPrincipal with roles added, and the refusal carries the code @starci/auth refuses with", async () => {
        const issuer = await FakeOidcIssuer.create()
        const verifier = createOidc(issuer.options()).verifier
        const outcome = await verifier.verify(await issuer.mintAccessToken({ roles: ["x"] }))
        const principal: OidcPrincipal | undefined = outcome.kind === "ok" ? outcome.value : undefined
        assert.deepEqual(principal?.roles, ["x"])
        const refusal = await verifier.verify("junk")
        assert.equal(refusal.kind === "refused" && refusal.code, "PASSPORT_ACCESS_TOKEN_INVALID")
    })
})
