
import { basename } from "node:path"
import { hfsOf, inTestWorld } from "../lib/hfs.ts"
import { isPackageType, typeOrigins } from "../lib/types.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { TSESTree } from "@typescript-eslint/utils"

/** The file name of a linted path, in forward-slash form. */
const baseOf = (filename: string) => basename(String(filename || "").replace(/\\/g, "/"))

/** Test kind `spec`: a unit spec, `<name>.service.spec.ts` beside its service. */
const isUnitSpec = (filename: string) => /\.spec\.ts$/.test(baseOf(filename))

/** Test kind `e2e-spec`: `*.e2e-spec.ts` under `src/tests/e2e/` (`integration-spec` and `contract-spec` are the other two kinds of the tests slots). */
const isE2eSpec = (filename: string) => /\.e2e-spec\.ts$/.test(baseOf(filename))

/**
 * Matchers that assert a CALL happened rather than what came out of it.
 *
 * Each is legitimate as a second assertion - "the mail went out" is a real observable effect. The
 * rule fires only when a whole file has nothing else.
 */
const CALL_MATCHERS = new Set([
  "toHaveBeenCalled",
  "toHaveBeenCalledWith",
  "toHaveBeenCalledTimes",
  "toHaveBeenLastCalledWith",
  "toHaveBeenNthCalledWith",
  "toBeCalled",
  "toBeCalledWith",
  "toBeCalledTimes",
  "toHaveReturned",
])

/**
 * The matcher a given `expect(...)` call ends in.
 *
 * Climbs the member chain so modifiers pass through: `expect(x).not.toHaveBeenCalled()` answers
 * `toHaveBeenCalled`, and `expect(p).resolves.toBe(1)` answers `toBe`.
 */
const matcherOf = (expectCall: Node) => {
  let cursor: Node = expectCall
  let last: string | null | undefined = null
  while (cursor.parent && cursor.parent.type === "MemberExpression" && cursor.parent.object === cursor) {
    const property = cursor.parent.property
    last = property && ("name" in property ? property.name : undefined)
    cursor = cursor.parent
  }
  return last
}

// -- contexts/code/be/test/assert.yaml -------------------------------------------------------------

/** A spec whose every assertion is about a call restates the source instead of testing it. */
export const noCallOnlySpec: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "A unit spec asserts a result or a state change, not only that a call happened." },
    schema: [],
    messages: {
      callOnly:
        "Every assertion in this spec is `{{matchers}}` - it restates the handler's own source. Rename a collaborator's method and this file goes red; change the business rule to a wrong value and it stays green. Assert what came back, or what changed. A call assertion is legitimate as a SECOND assertion, where the call itself is the observable effect.",
    },
  },
  create(context) {
    if (!isUnitSpec(context.filename)) return {}
    let assertions = 0
    let callAssertions = 0
    const seen = new Set<string>()
    return {
      CallExpression(node) {
        if (!node.callee || node.callee.type !== "Identifier" || node.callee.name !== "expect") return
        const matcher = matcherOf(node)
        if (matcher === null) return
        assertions += 1
        if (matcher === undefined || !CALL_MATCHERS.has(matcher)) return
        callAssertions += 1
        seen.add(matcher)
      },
      "Program:exit"(node) {
        // the file asserts nothing at all, or asserts something other than a call somewhere
        if (assertions === 0 || callAssertions !== assertions) return
        context.report({ node, messageId: "callOnly", data: { matchers: [...seen].join(", ") } })
      },
    }
  },
}

// -- contexts/code/be/test/fake.yaml ---------------------------------------------------------------

/** The typeorm types a flow reads persisted state through. */
const STATE_TYPES = ["EntityManager", "DataSource", "QueryRunner"]

/** Whether an expression is a receiver of persisted state, by the TYPE it has and the package that declares it. */
const isStateReader = (context: Context, node: Node) => STATE_TYPES.some((name) => isPackageType(context, node, name, "typeorm"))

/** The handle `useTestWorld` answers, by where its type is declared: the `@starci/test-world` package or the repository's world slot. */
const isWorldHandle = (context: Context, node: Node) => {
  const hfs = hfsOf(context)
  return typeOrigins(context, node).some((origin) => origin.name === "TestWorld" && (origin.module === "@starci/test-world" || inTestWorld(hfs, origin.file)))
}

/** The name a non-computed member access reads, or null. */
const propertyNameOf = (node: Node) => (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier" ? node.property.name : null)

/**
 * Whether a member expression is the world's own state read: `<world>.db` (its connections are EntityManagers) or
 * `<world>.services.<name>.api` (a sibling service's own API). The receiver is judged by its type, not its name.
 */
const isWorldStateRead = (context: Context, node: TSESTree.MemberExpression) => {
  if (propertyNameOf(node) === "db") return isWorldHandle(context, node.object)
  if (propertyNameOf(node) !== "api") return false
  const service = node.object
  const services = service.type === "MemberExpression" ? service.object : null
  // a non-null `services` that answers `services` is a member expression: the guard below only names that for the types
  return services?.type === "MemberExpression" && propertyNameOf(services) === "services" && isWorldHandle(context, services.object)
}

/** An end-to-end spec that never reads state back proves only that the server replied. */
export const e2eAssertsPersistedState: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "An e2e spec reads state back rather than asserting only on the response." },
    schema: [],
    messages: {
      noState:
        "This e2e never reads any state back - it asserts on responses alone, so the flow can stop persisting and this file stays green. Read the row, the balance or the entitlement out of the database through the `EntityManager` and assert THAT.",
    },
  },
  create(context) {
    if (!isE2eSpec(context.filename)) return {}
    let readsState = false
    return {
      MemberExpression(node) {
        if (!readsState && (isStateReader(context, node.object) || isWorldStateRead(context, node))) readsState = true
      },
      CallExpression(node) {
        if (!readsState && node.arguments.some((argument) => argument.type !== "SpreadElement" && isStateReader(context, argument))) readsState = true
      },
      "Program:exit"(node) {
        if (readsState) return
        context.report({ node, messageId: "noState" })
      },
    }
  },
}

/** The rules this law contributes to the plugin. */

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-call-only-spec": noCallOnlySpec,
  "e2e-asserts-persisted-state": e2eAssertsPersistedState,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
  "starci-be/no-call-only-spec": "error",
  "starci-be/e2e-asserts-persisted-state": "error",
}
