/**
 * The rules of the app identity (catalog `be-auth-jwt-own-jwks` `BE_AUTH_JWT_OWN_JWKS`, `be-auth-refresh-cookie` `BE_AUTH_REFRESH_COOKIE`; contexts/code/be/api-auth/token.yaml
 * and contexts/code/be/api-auth/refresh.yaml). Which owner may import the identity and S3 libraries at all is the infrastructure table of the slot
 * manifest (`ruleParams.be.infraOwners`, judged by `infra-import-owner`: `be-auth-passport-owner` `BE_AUTH_PASSPORT_OWNER`, `be-storage-owner` `BE_STORAGE_OWNER`): the
 * identity libraries belong to `@starci/auth` and to no app file, and `@starci/auth` itself only to `integrations/passport`.
 *
 *   - `refresh-token-cookie-only`: a refresh token never travels in a body. No object literal, class property or type member is
 *     named `refreshToken` or `refresh_token`, and no `.cookie()`/`.clearCookie()` call names a refresh cookie: `@starci/auth` sets,
 *     rotates and clears it. Its attributes and rotation with reuse detection are the package's own specs.
 */
import { keyName, staticText } from "../lib/ast.ts"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
const REFRESH_NAME = /^refresh_?token$/i
const REFRESH_COOKIE = /refresh/i

/** A refresh token lives only in the package's httpOnly cookie. */
export const refreshTokenCookieOnly: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A refresh token never appears as a body field, and no app file sets or clears the refresh cookie: `@starci/auth` does." },
        schema: [],
        messages: {
            field: "`{{name}}` carries a refresh token in a body. The refresh token lives only in the httpOnly, Secure cookie that `@starci/auth` sets, rotates and clears.",
            cookie: "`{{call}}` names the refresh cookie in the app. `@starci/auth` sets and clears it through `AuthDoors`; the app never writes it.",
        },
    },
    create(context) {
        const field = (node: Node, key: Node, computed: boolean) => {
            const name = computed ? null : keyName(key)
            if (name !== null && REFRESH_NAME.test(name)) context.report({ node, messageId: "field", data: { name } })
        }
        return {
            Property(node) {
                field(node, node.key, node.computed)
            },
            PropertyDefinition(node) {
                field(node, node.key, node.computed)
            },
            TSPropertySignature(node) {
                field(node, node.key, node.computed)
            },
            CallExpression(node) {
                if (node.callee.type !== "MemberExpression" || node.callee.computed) return
                const method = keyName(node.callee.property)
                if (method !== "cookie" && method !== "clearCookie") return
                const [first] = node.arguments
                const name = first === undefined ? null : staticText(first)
                if (name !== null && REFRESH_COOKIE.test(name)) context.report({ node, messageId: "cookie", data: { call: `.${method}("${name}")` } })
            },
        }
    },
}

/** The rules of the identity law, by name. */
export const rules = { "refresh-token-cookie-only": refreshTokenCookieOnly } satisfies Rules
/** Both rules on at error. */
export const recommended: Recommended = { "starci-be/refresh-token-cookie-only": "error" }
