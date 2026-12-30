/**
 * The rules that hold `client-boundary.md` (HFS `fe-client-boundary`, `FE_CLIENT_BOUNDARY`): what a client file never imports, what the server
 * never declares, how raw HTML and response cookies are written.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import ts from "typescript"
import type { FunctionNode } from "../lib/bindings.ts"
import { defineRule, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { typed, type Typed } from "../lib/types.ts"
import { signatureDeclarationOf, sourceFileOf, } from "../lib/foreign.ts"

/** True when the program opens with the `"use client"` directive. */
const clientDirective = (program: TSESTree.Program): TSESTree.ProgramStatement | null =>
  program.body.find(
    (statement) => statement.type === "ExpressionStatement" && statement.directive === "use client",
  ) ?? null

// -- contexts/code/fe/boundaries/client-files.yaml -------------------------------------------------

/** Node built-ins a browser bundle cannot carry. */
const NODE_BUILTINS = /^(?:node:.+|fs|fs\/promises|path|os|net|tls|http|https|http2|child_process|cluster|crypto|stream|zlib|dns|worker_threads)$/

/** A server API: the request-scoped Next APIs, the server half of next-intl, a Node built-in; null for anything else. */
const serverApiReason = (source: string): string | null => {
  if (source === "next/headers") return "`next/headers`"
  if (source === "next/server") return "`next/server`"
  if (source === "next-intl/server") return "`next-intl/server`"
  if (NODE_BUILTINS.test(source)) return `\`${source}\``
  return null
}

/** A server-only source: the marker package or a server API. */
const serverOnlyReason = (source: string): string | null => (source === "server-only" ? "`server-only`" : serverApiReason(source))

/** A client component imports nothing that only exists on the server. */
export const clientNoServerImport = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A `\"use client\"` file does not import `server-only`, `next/headers`, `next/server`, `next-intl/server` or a Node built-in." },
    schema: [],
    messages: {
      server:
        "This client component imports {{what}}, which exists only on the server. The build either fails or, worse, pulls server code and its secrets toward the browser bundle. Read the data through an SWR hook of `hooks/swr` over an operation of `modules/api`, and keep request-scoped server APIs in server components.",
    },
  },
  create(context) {
    let client = false
    return {
      Program(program: TSESTree.Program) {
        client = clientDirective(program) !== null
      },
      ImportDeclaration(node: TSESTree.ImportDeclaration) {
        if (!client || node.importKind === "type") return
        const what = serverOnlyReason(String(node.source.value))
        if (what) context.report({ node, messageId: "server", data: { what } })
      },
    }
  },
})

// -- contexts/code/fe/architecture/no-api.yaml (`fe-server-action-forbidden` FE_SERVER_ACTION_FORBIDDEN) -------------------

/**
 * The front end serves no API: no `"use server"` directive, at the top of a module or as the first statement of a function.
 * Reads and writes reach the back end through the operations of `modules/api` and the SWR hooks; a write that must run on a
 * server is a GraphQL mutation of the back end.
 */
export const noServerAction = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No `\"use server\"` directive (module or function level): the front end holds no Server Action." },
    schema: [],
    messages: {
      action:
        "`\"use server\"` makes this a Server Action: an HTTP endpoint the front end serves, with its own input parsing, credential and error mapping beside the back end's. The front end serves no API. Write it as a GraphQL mutation of the back end, call it through its operation in `modules/api/graphql/mutations/` and its SWR hook (`hooks/swr/`), and report the outcome through `modules/toast`.",
    },
  },
  create(context) {
    const check = (statements: readonly Node[] | undefined): void => {
      for (const statement of statements ?? []) {
        if (statement.type !== "ExpressionStatement" || typeof statement.directive !== "string") return
        if (statement.directive === "use server") context.report({ node: statement, messageId: "action" })
      }
    }
    const body = (node: FunctionNode): void => {
      if (node.body?.type === "BlockStatement") check(node.body.body)
    }
    return {
      Program: (program: TSESTree.Program) => check(program.body),
      FunctionDeclaration: body,
      FunctionExpression: body,
      ArrowFunctionExpression: body,
    }
  },
})

// -- contexts/hfs/rule/fe/fe-client-boundary.yaml -----------------------------------------------------------------

/** Raw HTML is set only on a `<script>`, where the framework has no other way to inline JSON-LD or the theme bootstrap. */
export const noDangerousHtml = defineRule({
  meta: {
    type: "problem",
    docs: { description: "`dangerouslySetInnerHTML` only on `<script>`; never on a visible element." },
    schema: [],
    messages: {
      html:
        "`dangerouslySetInnerHTML` on `<{{tag}}>` writes a string into the page as markup, so any text from a user, a provider or a message catalogue becomes script. Render the content as elements. The one legitimate use is a `<script>` carrying JSON-LD or the theme bootstrap, from a constant this app wrote.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "dangerouslySetInnerHTML") return
        const opening = node.parent
        const tag = opening.name.type === "JSXIdentifier" ? opening.name.name : "element"
        if (tag !== "script") context.report({ node, messageId: "html", data: { tag } })
      },
    }
  },
})

// -- contexts/code/fe/boundaries/cookie.yaml (`fe-cookie-attributes` FE_COOKIE_ATTRIBUTES) ---------------------------

/** Forward-slash file name of a declaration, and the package a `node_modules/<pkg>/` (or `@scope/<pkg>`) file belongs to. */
const packageOfDeclaration = (declaration: ts.Node): string | null => {
  const match = /\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(String(sourceFileOf(declaration).fileName).split("\\").join("/"))
  return match ? match[1] ?? null : null
}

/** Whether a call is `set` of Next's `ResponseCookies` (a `Set-Cookie` write), whatever the receiver is called: `response.cookies.set`, `(await cookies()).set`. */
const isResponseCookieWrite = (checker: ts.TypeChecker, toTs: Typed["toTs"], call: TSESTree.CallExpression): boolean => {
  const tsCall = toTs(call)
  const declaration = tsCall && ts.isCallLikeExpression(tsCall) ? signatureDeclarationOf(checker.getResolvedSignature(tsCall)) : undefined
  if (!declaration || !ts.isMethodDeclaration(declaration) || declaration.name.getText() !== "set") return false
  const owner = declaration.parent
  return ts.isClassDeclaration(owner) && owner.name?.text === "ResponseCookies" && packageOfDeclaration(declaration) === "next"
}

/** The present (non-nullish) members of a property's type on an options type, or [] when the property is absent or only nullish. */
const presentPropertyParts = (checker: ts.TypeChecker, type: ts.Type, name: string, at: ts.Node): ts.Type[] => {
  const symbol = type.getProperty(name)
  if (!symbol) return []
  const propertyType = checker.getTypeOfSymbolAtLocation(symbol, at)
  const parts = propertyType.isUnion() ? propertyType.types : [propertyType]
  return parts.filter((part) => !(part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)))
}

/** True for the boolean literal type `value`, read from the checker's intrinsic name. */
const isBooleanLiteral = (part: ts.Type, value: boolean): boolean =>
  Boolean(part.flags & ts.TypeFlags.BooleanLiteral) && "intrinsicName" in part && part.intrinsicName === String(value)
const SAME_SITE = new Set(["lax", "strict"])

/** The attributes a written cookie is missing, judged on the TYPE of its options (a spread `as const` constant keeps its literals). */
const missingAttributes = (checker: ts.TypeChecker, type: ts.Type, at: ts.Node): string[] => {
  const missing: string[] = []
  // httpOnly is a stated decision: `true` for a session, `false` only for a preference page script reads; a bare `boolean` decides nothing
  const httpOnly = presentPropertyParts(checker, type, "httpOnly", at)
  const stated = httpOnly.length > 0 && (httpOnly.every((part) => isBooleanLiteral(part, true)) || httpOnly.every((part) => isBooleanLiteral(part, false)))
  if (!stated) missing.push("`httpOnly` stated as `true` or `false`")
  const secure = presentPropertyParts(checker, type, "secure", at)
  if (secure.length === 0 || secure.every((part) => isBooleanLiteral(part, false))) missing.push("`secure`")
  const sameSite = presentPropertyParts(checker, type, "sameSite", at)
  if (sameSite.length === 0 || !sameSite.every((part) => part.isStringLiteral() && SAME_SITE.has(part.value))) missing.push('`sameSite: "lax"` or `"strict"`')
  return missing
}

/** A cookie the app writes states its script reach, is sent only over TLS and is kept off cross-site requests. */
export const responseCookieAttributes = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A cookie written through Next's response cookies states `httpOnly` as a literal, carries `secure` and `sameSite` `lax` or `strict`." },
    schema: [],
    messages: {
      attributes:
        "This cookie is written without {{missing}}. A cookie left to the defaults is readable by page script and sent on cross-site requests: state `httpOnly: true` for a session (`false` only for a preference page script must read), `secure` (from `modules/config`) to keep it off plain HTTP, and `sameSite` `lax` or `strict`. Pass one options constant that states all three, declared `as const` by the module that owns the cookie.",
    },
  },
  create(context) {
    const { checker, toTs } = typed(context)
    return {
      CallExpression(node: TSESTree.CallExpression) {
        if (node.callee.type !== "MemberExpression" || !isResponseCookieWrite(checker, toTs, node)) return
        // `set(name, value, options)` or `set({ name, value, ...options })`; `set(name, value)` states nothing
        const options = node.arguments.length === 1 ? node.arguments[0] : node.arguments[2]
        const tsOptions = options ? toTs(options) : undefined
        const missing = tsOptions ? missingAttributes(checker, checker.getTypeAtLocation(tsOptions), tsOptions) : ["`httpOnly` stated as `true` or `false`", "`secure`", '`sameSite: "lax"` or `"strict"`']
        if (missing.length > 0) context.report({ node, messageId: "attributes", data: { missing: missing.join(", ") } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "client-no-server-import": clientNoServerImport,
  "no-server-action": noServerAction,
  "no-dangerous-html": noDangerousHtml,
  "response-cookie-attributes": responseCookieAttributes,
}

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
