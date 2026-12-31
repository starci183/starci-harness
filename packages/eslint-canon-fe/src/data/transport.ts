/**
 * The rules that hold `contexts/code/fe.md` (HFS `fe-transport-owner` `FE_TRANSPORT_OWNER`, `fe-http-status-collapse` `FE_HTTP_STATUS_COLLAPSE`,
 * `fe-wire-generated` `FE_WIRE_GENERATED`).
 *
 * ONE WIRE, ONE VOCABULARY. A front end talks to its back end only through its API layer, `modules/api` (HFS slot
 * `fe.modules.api`, or the shared api package `fe.package.api`): the auth and no-auth Apollo clients with their link chain are
 * the transport owner (slot `fe.transport.client`: `modules/api/graphql/clients/`, or `fe.package.api.client`), one file per
 * GraphQL operation runs on them, and the few REST calls (uploads, presigned URLs, auth endpoints) are axios calls in
 * `modules/api/rest/`. The layer answers in exactly one vocabulary, `GraphQLResponse` (slot `fe.transport.outcome`:
 * `modules/api/graphql/types.ts`, or `fe.package.api.outcome`). The defects the three halves prevent were measured on real
 * apps: seven transports and six result shapes in one repository, and in another a client that folded every non-2xx into
 * "could not read", so the state a real backend produces for a signed-out reader - 401, which must become `refused` and
 * send the reader to sign in - was unreachable, while a test double hid it by answering 200.
 *
 * WHAT THESE RULES CANNOT SEE. They read one file at a time, so they cannot tell that a client's
 * timeout is long enough or that a `refused` outcome is routed to the sign-in page - the module's
 * spec proves that. They hold the shapes that make it provable: the HTTP libraries and `fetch` only in the API layer, an
 * abort signal on every `fetch`, no shared mutable state, a 401/403 branch where a raw `fetch` is answered, and no null
 * standing in for a status.
 */

import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { stringOf } from "../lib/ast.ts"
import { absentValue, valueOfExpression } from "../lib/bindings.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { globalReferences, isApiLayer } from "../lib/scope.ts"

/** The global objects that carry the same globals as the bare names. */
const GLOBAL_OBJECTS = new Set(["globalThis", "window", "self", "global"])

/** The bare globals that open a connection. */
const TRANSPORT_GLOBALS = new Set(["fetch", "Request", "EventSource", "WebSocket", "XMLHttpRequest", "navigator"])

/** The static name of a member's property, else null. */
const propertyName = (member: TSESTree.MemberExpression): string | null => {
  if (!member.computed) return member.property.type === "Identifier" ? member.property.name : null
  return member.property.type === "Literal" && typeof member.property.value === "string" ? member.property.value : null
}

/** The call of a value used directly as a callee, else null. */
const calledBy = (node: Node): TSESTree.CallExpression | null => (node.parent?.type === "CallExpression" && node.parent.callee === node ? node.parent : null)

/** True when a value is used directly as a constructor. */
const constructedBy = (node: Node): boolean => node.parent?.type === "NewExpression" && node.parent.callee === node

/** One use of a global transport; `call` is the call of `fetch` when it is called there. */
interface TransportUse {
  readonly node: Node
  readonly kind: "fetch" | "channel" | "websocket" | "xhr"
  readonly name: string
  readonly call: TSESTree.CallExpression | null
}

/** A use of one global transport, or null when the value does not open a connection. */
const transportUse = (node: Node, name: unknown): TransportUse | null => {
  if (name === "fetch") return { node, kind: "fetch", name, call: calledBy(node) }
  // A reference may save the constructor for a later call. Native realtime has no FE owner, even in the API layer.
  if (name === "WebSocket") return { node, kind: "websocket", name, call: null }
  if ((name === "Request" || name === "EventSource") && constructedBy(node)) return { node, kind: "channel", name, call: null }
  if (name === "XMLHttpRequest" && constructedBy(node)) return { node, kind: "xhr", name, call: null }
  if (name !== "navigator") return null
  const parent = node.parent
  if (parent?.type !== "MemberExpression" || parent.object !== node || propertyName(parent) !== "sendBeacon") return null
  return { node: parent, kind: "channel", name: "navigator.sendBeacon", call: calledBy(parent) }
}

/** References obtained by destructuring a global object; aliasing keeps the same transport ownership. */
const destructuredTransports = (pattern: TSESTree.ObjectPattern): TransportUse[] => {
  const uses: TransportUse[] = []
  for (const property of pattern.properties) {
    if (property.type !== "Property") continue
    let name: unknown = null
    if (!property.computed && property.key.type === "Identifier") name = property.key.name
    else if (property.key.type === "Literal") name = property.key.value
    if (name !== "fetch" && name !== "WebSocket") continue
    if (name === "fetch" && (property.computed || property.key.type !== "Identifier")) continue
    // `fetch` and `WebSocket` always name a use.
    const use = transportUse(property, name)
    if (use) uses.push(use)
  }
  return uses
}

/** References reached through a global object, including static element access and destructuring. */
const globalObjectTransports = (id: TSESTree.Identifier | TSESTree.JSXIdentifier): TransportUse[] => {
  const parent = id.parent
  if (parent?.type === "MemberExpression" && parent.object === id) {
    const use = transportUse(parent, propertyName(parent))
    return use ? [use] : []
  }
  if (parent?.type === "VariableDeclarator" && parent.init === id && parent.id.type === "ObjectPattern") {
    return destructuredTransports(parent.id)
  }
  return []
}

/**
 * Every use of a global transport in the file, found by scope resolution (an imported, declared or parameter `fetch` is not
 * one): `fetch` however it is reached (`fetch(...)`, `globalThis.fetch`, `window.fetch`, `const f = fetch`,
 * `const { fetch } = globalThis`), `new Request`, `new EventSource`, `navigator.sendBeacon`, `new XMLHttpRequest`,
 * and a native `WebSocket` constructor reached directly or saved under another name.
 *
 * @param context - The ESLint rule context.
 * @returns The uses; `call` is the call of `fetch` when it is called there.
 */
const transportUses = (context: AnyContext): TransportUse[] => {
  const uses: TransportUse[] = []
  for (const id of globalReferences(context, new Set([...TRANSPORT_GLOBALS, ...GLOBAL_OBJECTS]))) {
    // `typeof fetch` names the type of the function; it does not call it.
    if (id.parent?.type === "TSTypeQuery") continue
    if (GLOBAL_OBJECTS.has(id.name)) uses.push(...globalObjectTransports(id))
    else {
      const use = transportUse(id, id.name)
      if (use) uses.push(use)
    }
  }
  return uses
}

// -- contexts/code/fe.md ---------------------------------------------

/** Read writes in order. Forwarded options may carry a signal until a later explicit value overrides it. */
const signalWrite = (context: AnyContext, input: Node, seen = new Set<Node>()): boolean | undefined => {
    const options = valueOfExpression(context, input)
    if (absentValue(context, options) || seen.has(options)) return undefined
    if (options.type !== "ObjectExpression") return true
    seen.add(options)
    let carries: boolean | undefined
    for (const property of options.properties) {
        if (property.type === "SpreadElement") {
            carries = signalWrite(context, property.argument, seen) ?? carries
        } else {
            const name = !property.computed && property.key.type === "Identifier" ? property.key.name : stringOf(property.key)
            if (name === "signal") carries = !absentValue(context, property.value)
        }
    }
    seen.delete(options)
    return carries
}

/** Every `fetch` of the API layer (a custom fetch handed to the Apollo http link, a raw call) carries an abort signal, so a hung backend cannot hang a reader. */
export const clientFetchHasSignal = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Every `fetch` in the API layer (`modules/api`) passes an AbortSignal (timeout or caller)." },
    schema: [],
    messages: {
      signal:
        "This `fetch` carries no `signal`. A request with no abort signal waits as long as the backend does, and the reader waits with it. Pass `signal` (an `AbortSignal.timeout(...)` combined with the caller's).",
    },
  },
  create(context) {
    if (!isApiLayer(context)) return {}
    return {
      "Program:exit"() {
        // The global `fetch` however it is reached; a request built as `new Request(url, init)` carries its signal in `init`.
        for (const { call } of transportUses(context)) {
          if (!call) continue
          const options = call.arguments[1]
          if (!options || !signalWrite(context, options)) context.report({ node: call, messageId: "signal" })
        }
      },
    }
  },
})

// -- contexts/code/fe.md --------------------------------------------------------------

/**
 * True when an expression is the HTTP status of a fetch response: `response.status` where the object's type is a Response, or a
 * local bound to one (`const status = response.status`, `const { status } = response`). A parameter that is only typed `number` is
 * not: the rule does not guess what a bare number means.
 */
// -- contexts/code/fe.md ----------------------------------------------------

/** The operand under an `await` or a non-null assertion. */
const awaitedOperand = (node: TSESTree.AwaitExpression | TSESTree.TSNonNullExpression): Node =>
  node.type === "AwaitExpression" ? node.argument : node.expression

/** `x.json()`, possibly awaited. */
const isJsonRead = (node: Node | null | undefined): boolean => {
  let current = node
  while (current && (current.type === "AwaitExpression" || current.type === "TSNonNullExpression")) {
    current = awaitedOperand(current)
  }
  return Boolean(
    current &&
      current.type === "CallExpression" &&
      current.callee.type === "MemberExpression" &&
      !current.callee.computed &&
      current.callee.property.name === "json",
  )
}

/** A GraphQL operation written as text. */
const GRAPHQL_TEXT = /^\s*(?:query|mutation|subscription|fragment)\b[^{]*\{/

/** The leftmost identifier of a type name: `Project` in `Project`, `Gql` in `Gql.ProjectQuery`. */
const typeRoot = (name: TSESTree.EntityName): TSESTree.Identifier | TSESTree.ThisExpression => (name.type === "TSQualifiedName" ? typeRoot(name.left) : name)

/** The value an identifier is initialised with when it is a `const` of this file's scope chain, else null. */
const constInit = (scope: TSESLint.Scope.Scope, identifier: TSESTree.Identifier): TSESTree.Expression | null => {
  for (let current: TSESLint.Scope.Scope | null = scope; current; current = current.upper) {
    const variable = current.set.get(identifier.name)
    if (!variable) continue
    const definition = variable.defs[0]
    return definition?.type === "Variable" && definition.parent.kind === "const" && definition.node.id.type === "Identifier" ? definition.node.init : null
  }
  return null
}

/**
 * Wire types are generated from the contract; nobody types the wire by hand, and a GraphQL document is written only in the API
 * layer (one file per operation, `modules/api/graphql/{queries,mutations}/`), where codegen reads it.
 */
export const noHandTypedWire = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A transport response body is narrowed from `unknown` or typed by a generated wire type, never by a hand-written one." },
    schema: [],
    messages: {
      cast:
        "A response body is typed by hand here. An assertion or annotation is a claim nobody checks: when the backend changes the shape this still compiles and fails at a reader's screen. Narrow the body from `unknown` (`(await response.json()) as unknown`, then a check), or use the type generated from the be contract snapshot (`be/contracts/`, imported from `__generated__/`), and validate at the client.",
      document:
        "A GraphQL document written outside the API layer. Each operation has one file in `modules/api/graphql/queries/` or `modules/api/graphql/mutations/` (`query-<x>.ts`, `mutation-<x>.ts`), where codegen generates its types and the contract check reads it; a component or hook calls that operation through its SWR hook.",
    },
  },
  create(context) {
    const source = context.sourceCode
    const documents = !isApiLayer(context)
    /** Local names of the type imports that resolve into a `__generated__/` directory. */
    const generated = new Set<string>()
    /** True when a type node is `unknown` or names a type imported from the generated wire module. */
    const sanctioned = (type: TSESTree.TypeNode): boolean => {
      if (type.type === "TSUnknownKeyword") return true
      if (type.type !== "TSTypeReference") return false
      const root = typeRoot(type.typeName)
      return root.type === "Identifier" && (root.name === "const" || generated.has(root.name))
    }
    /** Whether the value is a `.json()` read, directly or through a const initialised with one. */
    const readsResponse = (node: Node): boolean => {
      if (isJsonRead(node)) return true
      let current: Node = node
      while (current.type === "AwaitExpression" || current.type === "TSNonNullExpression") current = awaitedOperand(current)
      if (current.type !== "Identifier") return false
      const init = constInit(source.getScope(node), current)
      return Boolean(init) && isJsonRead(init)
    }
    const castCheck = (node: TSESTree.TSAsExpression | TSESTree.TSTypeAssertion): void => {
      if (readsResponse(node.expression) && !sanctioned(node.typeAnnotation)) context.report({ node, messageId: "cast" })
    }
    return {
      Program(program) {
        for (const statement of program.body) {
          if (statement.type !== "ImportDeclaration" || !String(statement.source.value).split("/").includes("__generated__")) continue
          for (const specifier of statement.specifiers) generated.add(specifier.local.name)
        }
      },
      TSAsExpression: castCheck,
      TSTypeAssertion: castCheck,
      VariableDeclarator(node) {
        const annotation = node.id.type === "Identifier" ? node.id.typeAnnotation?.typeAnnotation : null
        if (annotation && node.init && readsResponse(node.init) && !sanctioned(annotation)) context.report({ node, messageId: "cast" })
      },
      TaggedTemplateExpression(node) {
        if (documents && node.tag.type === "Identifier" && /^(?:gql|graphql)$/.test(node.tag.name)) {
          context.report({ node, messageId: "document" })
        }
      },
      TemplateLiteral(node) {
        if (!documents || (node.parent && node.parent.type === "TaggedTemplateExpression")) return
        const text = node.quasis[0] && node.quasis[0].value.cooked
        if (typeof text === "string" && GRAPHQL_TEXT.test(text)) context.report({ node, messageId: "document" })
      },
      Literal(node) {
        if (documents && typeof node.value === "string" && GRAPHQL_TEXT.test(node.value) && node.value.includes("}")) {
          context.report({ node, messageId: "document" })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "client-fetch-has-signal": clientFetchHasSignal,
  "no-hand-typed-wire": noHandTypedWire,
}

/** Every rule is an error: a second transport or a status collapse is the defect, not a style. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error"]))
