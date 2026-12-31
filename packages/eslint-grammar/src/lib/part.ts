import type { Rule } from "eslint"

/** One law (a rule file) with the rules it publishes. */
export interface Law {
  readonly law: string
  readonly rules: Readonly<Record<string, Rule.RuleModule>>
}
