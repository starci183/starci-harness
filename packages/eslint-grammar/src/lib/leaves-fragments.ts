/**
 * The form a law module publishes its rules in: each leaves the code of a `<Fragment>` region alone, and an import whose every use is inside one
 * (`fragmentContext` of `../shared/fragment.ts`). The module does this itself, so a spec that loads one law tests the rules as the plugin publishes them.
 * A law that judges the `<Fragment>` element, the stylesheet a region loads, or Grammar lookalikes inside a region publishes its rules as they are.
 */
import type { Rule } from "eslint"
import { exemptFragmentRules } from "../shared/fragment.ts"
import type { Rule as CanonRule } from "../shared/rule.ts"

/** The rules of a law, each changed in place so that the object the module defines and the one it publishes stay one object. */
export const leavesFragments = <R extends Readonly<Record<string, Rule.RuleModule>>>(rules: R): R => {
  exemptFragmentRules(rules as unknown as Readonly<Record<string, CanonRule<string, readonly unknown[]>>>)
  return rules
}
