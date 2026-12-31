/**
 * `refresh-token-cookie-only`: the refresh token of our own session lives in the cookie that `@starci/auth` sets, rotates and clears. The other right way,
 * a token in the body of an answer that the client keeps, is not ours. So no file of a feature names a field for it, and no app file writes its cookie.
 * The refresh token of a provider an app signs in to is another thing: it is no field of our API, and lies outside the features.
 */
import { keyName, staticText } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
const REFRESH_NAME = /^refresh_?token$/i
const REFRESH_COOKIE = /refresh/i

/** A refresh token lives only in the package's httpOnly cookie. */
export const refreshTokenCookieOnly: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "No field of a feature carries a refresh token, and no app file sets or clears the refresh cookie: `@starci/auth` does." },
        schema: [],
        messages: {
            field: "`{{name}}` carries a refresh token in a body. The refresh token lives only in the httpOnly, Secure cookie that `@starci/auth` sets, rotates and clears.",
            cookie: "`{{call}}` names the refresh cookie in the app. `@starci/auth` sets and clears it through `AuthDoors`; the app never writes it.",
        },
    },
    create(context) {
        const isOfApi = hfsOf(context).tierOf(context.filename) === "feature"
        const field = (node: Node, key: Node, computed: boolean) => {
            const name = computed || !isOfApi ? null : keyName(key)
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
