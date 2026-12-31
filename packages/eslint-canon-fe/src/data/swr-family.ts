/**
 * `fe-swr-outside-family`: API operations are wrapped by the SWR family before product code calls them. One other place may read an operation, on the server and
 * as a guest: `hooks/<domain>/<name>.server.ts`, whose answer only makes the document head and the preview image of a page.
 */
import { hfsOf } from "../lib/hfs.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { walk } from "../lib/ast.ts"
import { functionOf, type FunctionNode, type Variable } from "../lib/bindings.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules, type SourceCode } from "../lib/rule.ts"
import { classOf, fileOf, isProductSource, resolveImport } from "../lib/scope.ts"
import { why } from "../lib/why.ts"

/** The SWR family names its wrapper files; entries and side-effect components are not wrappers. */
const isSwrHook = (context: AnyContext): boolean => {
  const found = classOf(context)
  return found.slot === "fe.hooks.swr" && !found.role && hfsOf(context).allows(fileOf(context))?.allowed === true
}
const propertyName = (node: TSESTree.MemberExpression): unknown =>
  node.computed ? (node.property.type === "Literal" ? node.property.value : undefined) : node.property.name

/** True for a specifier written `type x` inside a value import or export. */
const isTypeSpecifier = (specifier: TSESTree.ImportClause | TSESTree.ExportSpecifier): boolean =>
  (specifier.type === "ImportSpecifier" && specifier.importKind === "type") || (specifier.type === "ExportSpecifier" && specifier.exportKind === "type")

const unwrap = (start: Node | null | undefined): Node | null | undefined => {
  let node = start
  while (node && (node.type === "ChainExpression" || node.type === "TSAsExpression" || node.type === "TSNonNullExpression" || node.type === "TSInstantiationExpression")) node = node.expression
  return node
}

/** Resolve lexical bindings so renamed imports and constant aliases keep their provenance. */
const bindingOf = (source: SourceCode, node: TSESTree.Identifier): Variable | null => {
  for (let scope: TSESLint.Scope.Scope | null = source.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name)
    if (variable !== undefined) return variable
  }
  return null
}

/** A stream operation: `modules/api/sse/<area>/stream-<channel>` or `modules/api/graphql/subscriptions/subscription-<name>`. */
const STREAM_OPERATION = /modules\/api\/(?:sse\/[^/]+\/stream-[^/]+|graphql\/subscriptions\/subscription-[^/]+)(?:\.tsx?)?$/

/** A subscription hook file of the SWR family: `useSubscribe<X>Swr.ts`. */
const isSubscriptionHook = (context: AnyContext): boolean => isSwrHook(context) && /^useSubscribe[A-Z0-9]\w*Swr\.ts$/.test(fileOf(context).replaceAll("\\", "/").split("/").at(-1) ?? "")

/** The `onOpen` property of an object literal, else undefined. */
const onOpenOf = (options: Node | undefined): TSESTree.Property | undefined =>
  options?.type === "ObjectExpression"
    ? options.properties.find((property): property is TSESTree.ObjectExpressionProperty => property.type === "Property" && !property.computed && property.key.type === "Identifier" && property.key.name === "onOpen")
    : undefined

/** True when a function calls `mutate` (the bound mutate of a hook or the one of `useSWRConfig`): the revalidation of the snapshot query. */
const callsMutate = (source: SourceCode, handler: FunctionNode): boolean => {
  let found = false
  walk(source, handler.body, (node) => {
    if (found) return false
    if (node.type !== "CallExpression") return undefined
    const callee = unwrap(node.callee)
    if ((callee?.type === "Identifier" && callee.name === "mutate") || (callee?.type === "MemberExpression" && propertyName(callee) === "mutate")) found = true
    return undefined
  })
  return found
}

/** True when a callee is a stream operation: a named import, a member of a namespace import, or a const alias of either. */
const isStreamCallee = (source: SourceCode, input: Node | null | undefined, locals: ReadonlyMap<string, "named" | "namespace">, seen = new Set<Variable>()): boolean => {
  const node = unwrap(input)
  if (node?.type === "MemberExpression") {
    const object = unwrap(node.object)
    return object?.type === "Identifier" && locals.get(object.name) === "namespace" && bindingOf(source, object)?.defs[0]?.type === "ImportBinding"
  }
  if (node?.type !== "Identifier") return false
  const variable = bindingOf(source, node)
  if (!variable || seen.has(variable) || variable.defs.length !== 1) return false
  const [definition] = variable.defs
  if (definition === undefined) return false
  if (definition.type === "ImportBinding") return locals.get(variable.name) === "named"
  if (definition.type !== "Variable" || definition.parent.kind !== "const") return false
  return isStreamCallee(source, definition.node.init, locals, new Set([...seen, variable]))
}

/**
 * A stream or subscription has no replay of what it missed (graphql-ws has none, an SSE reconnect replays a bounded buffer), so the
 * subscription hook revalidates the snapshot query each time the stream opens: its call of the stream operation (named, through a
 * namespace or an alias) passes an `onOpen` handler that calls `mutate`, and a subscription hook that calls no stream operation at
 * all is not one (contexts/code/fe.md).
 */
export const subscriptionRefetchesSnapshot = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_SUBSCRIPTION_NO_SNAPSHOT: a subscription hook passes the stream operation an onOpen handler that revalidates the snapshot query." },
    schema: [],
    messages: {
      missing:
        "FE_SUBSCRIPTION_NO_SNAPSHOT: this call of a stream operation has no `onOpen` handler that calls `mutate`. A stream carries changes, not the state: pass `onOpen: () => void mutate(<snapshot query key>)` so the screen reads its snapshot with the query each time the stream (re)opens.",
      noStream:
        "FE_SUBSCRIPTION_NO_SNAPSHOT: a `useSubscribe<X>Swr` hook calls one stream operation (`modules/api/sse/<area>/stream-*.ts` or `modules/api/graphql/subscriptions/subscription-*.ts`) and revalidates its snapshot query in `onOpen`; this file calls none.",
    },
  },
  create(context) {
    if (!isProductSource(context) || !isSubscriptionHook(context)) return {}
    const source = context.sourceCode
    const locals = new Map<string, "named" | "namespace">()
    let calls = 0
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type" || typeof node.source.value !== "string") return
        const target = resolveImport(context, node.source.value)
        if (target === null || !STREAM_OPERATION.test(target.replaceAll("\\", "/"))) return
        for (const specifier of node.specifiers) {
          if (isTypeSpecifier(specifier)) continue
          if (specifier.type === "ImportSpecifier") locals.set(specifier.local.name, "named")
          if (specifier.type === "ImportNamespaceSpecifier") locals.set(specifier.local.name, "namespace")
        }
      },
      CallExpression(node) {
        if (!isStreamCallee(source, node.callee, locals)) return
        calls += 1
        const handler = functionOf(context, onOpenOf(node.arguments[0])?.value)
        if (!handler || !callsMutate(source, handler)) context.report({ node, messageId: "missing" })
      },
      "Program:exit"(program) {
        if (calls === 0) context.report({ node: program, messageId: "noStream" })
      },
    }
  },
})

/** Code metadata is registered on the shared object without changing the shared catalog module. */
Object.assign(why, {
  "subscription-refetches-snapshot": { code: "FE_SUBSCRIPTION_NO_SNAPSHOT", en: "A subscription hook does not revalidate its snapshot query when the stream opens.", fix: "Pass the stream operation an onOpen handler that revalidates the snapshot query key." },
})

/** `fe-swr-outside-family`'s published lint enforcers. */
export const rules: Rules = { "subscription-refetches-snapshot": subscriptionRefetchesSnapshot }
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error"]))
