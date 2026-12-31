import { basename } from "node:path"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The file name of a linted path, in forward-slash form. */
const baseOf = (filename: string) => basename(String(filename || "").replace(/\\/g, "/"))

/** Test kind `spec`: a unit spec, `<name>.service.spec.ts` beside its service. */
const isUnitSpec = (filename: string) => /\.spec\.ts$/.test(baseOf(filename))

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

// -- contexts/code/test.md -------------------------------------------------------------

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

/** The rules this law contributes to the plugin. */

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-call-only-spec": noCallOnlySpec,
} satisfies Rules

/** Every rule of this law ships at `error`. */
export const recommended: Recommended = {
  "starci-be/no-call-only-spec": "error",
}
