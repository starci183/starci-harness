/**
 * `no-app-relative-clock`: a label of live time is Grammar's `RelativeTime`, which is handed the instant and shares one ticker. The other right way, a
 * timer of the component's own that reads the clock, is not ours. A timer that reads no clock is left alone.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { walk } from "../lib/ast.ts"
import { functionOf, isFn, unwrap, variableOf, type FunctionNode } from "../lib/bindings.ts"
import { isProductSource } from "../lib/scope.ts"

/** The static property name of an access or destructured property. */
const propertyName = (node: TSESTree.MemberExpression | TSESTree.Property): string | null => {
  const key = node.type === "MemberExpression" ? node.property : node.key
  if (!node.computed && key?.type === "Identifier") return key.name
  return key?.type === "Literal" && typeof key.value === "string" ? key.value : null
}

/** The platform member a local destructured binding selects. */
const destructuredPath = (context: AnyContext, declarator: TSESTree.VariableDeclarator, local: string, seen: Set<Node>): string[] | null => {
  if (declarator.id.type !== "ObjectPattern") return null
  const property = declarator.id.properties.find((entry): entry is TSESTree.ObjectPatternProperty => entry.type === "Property" && entry.value.type === "Identifier" && entry.value.name === local)
  const name = property && propertyName(property)
  const object = platformPath(context, declarator.init, seen)
  return object && name ? [...object, name] : null
}

/** A platform path, following local aliases and destructuring while refusing shadowed globals. */
const platformPath = (context: AnyContext, node: Node | null | undefined, seen = new Set<Node>()): string[] | null => {
  const inner = unwrap(node)
  if (!inner || seen.has(inner)) return null
  seen.add(inner)
  if (inner.type === "MemberExpression") {
    const object = platformPath(context, inner.object, seen)
    const name = propertyName(inner)
    return object && name ? [...object, name] : null
  }
  if (inner.type !== "Identifier") return null
  const variable = variableOf(context, inner)
  if (!variable || variable.defs.length === 0) return [inner.name]
  for (const definition of variable.defs) {
    if (definition.type !== "Variable" || !definition.node.init) continue
    const declarator = definition.node
    if (declarator.id.type === "Identifier") return platformPath(context, declarator.init, seen)
    return destructuredPath(context, declarator, inner.name, seen)
  }
  return null
}

/** A platform API spelling with the optional global-object prefix removed. */
const platformName = (context: AnyContext, node: Node): string | null => {
  const parts = platformPath(context, node)
  if (!parts) return null
  const head = parts[0]
  if (head !== undefined && ["window", "globalThis", "self"].includes(head)) parts.shift()
  return parts.join(".")
}

/** A wall-clock read: Date.now(), Date(), zero-argument new Date(), or performance.now(). */
/** The calls that read the wall clock, by platform name. */
const CLOCK_CALLS = new Set<string | null>(["Date", "Date.now", "performance.now"])

const readsClock = (context: AnyContext, root: Node | null | undefined, seen = new Set<Node>()): boolean => {
  if (!root || seen.has(root)) return false
  seen.add(root)
  let found = false
  walk(context.sourceCode, root, (node) => {
    if (found) return false
    if (node.type === "NewExpression" && node.arguments.length === 0 && platformName(context, node.callee) === "Date") found = true
    if (node.type !== "CallExpression") return undefined
    if (CLOCK_CALLS.has(platformName(context, node.callee))) found = true
    const helper = functionOf(context, node.callee)
    if (helper && readsClock(context, helper.body, seen)) found = true
    return undefined
  })
  return found
}

/** Whether a timer callback runs its enclosing function again, directly or through a same-file helper. */
const callsFunction = (context: AnyContext, root: FunctionNode | null, target: Node, seen = new Set<Node>()): boolean => {
  if (!root || seen.has(root)) return false
  if (root === target) return true
  seen.add(root)
  let found = false
  walk(context.sourceCode, root.body ?? root, (node) => {
    if (found) return false
    if (node.type !== "CallExpression") return undefined
    const called = functionOf(context, node.callee)
    if (called === target || called && callsFunction(context, called, target, seen)) found = true
    return undefined
  })
  return found
}

/** Grammar owns the shared clock for live time labels; product components and hooks only pass instants. */
export const noAppRelativeClock = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Live relative time and countdowns use Grammar's shared clock rather than a product-owned ticker." },
    schema: [],
    messages: {
      clock: "This recurring timer reads the clock. Render RelativeTime with dateTime, locale and mode; digital countdowns support format=\"digital\", expiredLabel and a serializable template containing {time}. Grammar owns its single shared ticker and server-safe first render. Product components and hooks pass the target instant and never start another clock for time labels.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      CallExpression(node) {
        const timer = platformName(context, node.callee)
        if (timer !== "setInterval" && timer !== "setTimeout") return
        const callback = functionOf(context, node.arguments[0])
        if (!callback) return
        let owner: Node | undefined = node.parent
        while (owner && !isFn(owner)) owner = owner.parent
        const ownerFn = owner && isFn(owner) ? owner : undefined
        const repeats = timer === "setInterval" || ownerFn && callsFunction(context, callback, ownerFn)
        if (repeats && (readsClock(context, callback.body) || timer === "setTimeout" && readsClock(context, ownerFn?.body))) {
          context.report({ node, messageId: "clock" })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-app-relative-clock": noAppRelativeClock,
} satisfies Rules

/** On at error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
