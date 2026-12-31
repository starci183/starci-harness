/**
 * The form a law module publishes its rules in: each leaves the code of a `<Fragment>` region alone, and an import whose every use is inside one
 * (`fragmentContext` of `../shared/fragment.ts`). The module does this itself, so a spec that loads one law tests the rules as the plugin publishes them.
 * A law that judges the `<Fragment>` element, the stylesheet a region loads, or Grammar lookalikes inside a region publishes its rules as they are.
 */
import type { Rule } from "eslint"
import { fragmentContext } from "../shared/fragment.ts"

/** The rules already wrapped: a rule is wrapped once, whichever law gathers it. */
const wrapped = new WeakSet<Rule.RuleModule>()

/** Whether a published rule leaves the code of a `<Fragment>` region alone. */
export const isLeavingFragments = (rule: Rule.RuleModule): boolean => wrapped.has(rule)

/** The rules of a law, each changed in place so that the object the module defines and the one it publishes stay one object. */
export const leavesFragments = <R extends Readonly<Record<string, Rule.RuleModule>>>(rules: R): R => {
  for (const rule of Object.values(rules)) {
    if (wrapped.has(rule)) continue
    wrapped.add(rule)
    const create = rule.create
    rule.create = (context) => create.call(rule, fragmentContext(context))
  }
  return rules
}
