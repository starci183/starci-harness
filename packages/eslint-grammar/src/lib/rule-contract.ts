import type { Rule } from "eslint"
import type { Context, RuleDefinition } from "./types.ts"

/**
 * A rule written against the typescript-eslint tree, as the ESLint rule module that publishes it. Every rule of this
 * package is linted by `@typescript-eslint/parser` (`grammarConfig` sets it), so the context it receives and the
 * visitor it returns carry that parser's node types; this is the one place that states so to ESLint's declarations.
 */
export const defineRule = (definition: RuleDefinition): Rule.RuleModule => ({
  meta: definition.meta,
  create: (context) => definition.create(context as unknown as Context) as Rule.RuleListener,
})
