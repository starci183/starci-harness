/**
 * Where a canon rule meets ESLint's own types.
 *
 * The canon writes its rules against typescript-eslint's `RuleModule` (lib/rule.ts): its AST carries the JSX and
 * TypeScript nodes the rules read, which ESLint's ESTree types lack. ESLint's `RuleTester`, `Linter` and flat-config types
 * describe the same runtime objects with ESLint's own context and visitor types, and neither declaration is assignable to
 * the other (typescript-eslint's context still declares the scope readers ESLint 9 removed). The objects are identical at
 * run time, so the two views are joined here, in one place, and nowhere else.
 */
import type { TSESLint } from "@typescript-eslint/utils"
import type { SourceCode as EslintSourceCode, ESLint, Rule as EslintRule } from "eslint"
import type { SourceCode, Rule, Rules } from "./rule.ts"

/** A canon rule (or a rule already written at ESLint's type, as the Grammar families write theirs) as ESLint's rule type: the same object. */
export const eslintRule = (rule: Rule<string, readonly unknown[]> | EslintRule.RuleModule): EslintRule.RuleModule =>
  rule as unknown as EslintRule.RuleModule

/** A rule at typescript-eslint's rule type with mutable options, the type the shared back-end fixtures declare their testers with: the same object. */
export const sharedRule = (rule: Rule<string, readonly unknown[]> | EslintRule.RuleModule): TSESLint.RuleModule<string, unknown[]> =>
  rule as unknown as TSESLint.RuleModule<string, unknown[]>

/** The canon's rules as an ESLint plugin: the same objects, under ESLint's plugin type. */
export const eslintPlugin = (plugin: { readonly meta: { readonly name: string }; readonly rules: Rules }): ESLint.Plugin =>
  plugin as unknown as ESLint.Plugin

/** The independently parsed source object at the same ESLint/typescript-eslint boundary. */
export const sourceCodeView = (sourceCode: EslintSourceCode): SourceCode => sourceCode as unknown as SourceCode

/** A law's rules at ESLint's rule type: the same objects. */
export const eslintRules = (rules: Rules): Readonly<Record<string, EslintRule.RuleModule>> => rules as unknown as Readonly<Record<string, EslintRule.RuleModule>>
