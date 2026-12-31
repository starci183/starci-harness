/**
 * The classNames law: component markup consumes named styling declarations, while colocated
 * classNames files own the utility-token composition. A value that holds a class another rule says has to go is not asked to move first: that rule's
 * finding is the one.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Node } from "../../shared/rule.ts"
import { isComponentFile, roleOfFile } from "../../shared/scope.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { exemptFragmentRules } from "../../shared/fragment.ts"
import { SIZE_UTILITY } from "../art/icon.ts"
import { underLookalike } from "../boundary/no-hand-built-lookalike.ts"
import { RAW_SCROLL } from "../layout/no-raw-scroll.ts"
import { spacingUtilities } from "../layout/spacing.ts"
import { holdsTypeUtility } from "../type/no-raw-type-size.ts"
import { OFF_THE_SCALE } from "./arbitrary-value.ts"
import { holdsRawBrandValue } from "./brand-values.ts"

/** The owner a cn call may sit in, and the exports that publish one. */
const FUNCTION_OWNERS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"])
const EXPORTS = new Set<string | undefined>(["ExportNamedDeclaration", "ExportDefaultDeclaration"])

/** The styling declarations of a component owner: the file its slot gives the role `styles`. */
const isClassNamesFile = (context: AnyContext): boolean => isComponentFile(context) && roleOfFile(context) === "styles"
const isClassAttribute = (node: TSESTree.JSXAttribute): boolean => {
  const name = node.name.name
  return typeof name === "string" && ["className", "class"].includes(name)
}
const isCn = (node: Node | null | undefined): boolean => node?.type === "Identifier" && node.name === "cn"

const importedClassNames = (context: AnyContext): Set<string> => {
  const imports = new Set<string>()
  const sourceCode = context.sourceCode
  for (const statement of sourceCode.ast.body) {
    if (statement.type !== "ImportDeclaration" || statement.source.value !== "./classNames") continue
    for (const specifier of statement.specifiers) imports.add(specifier.local.name)
  }
  return imports
}

const isExportedOwner = (node: Node): boolean => {
  let current: Node | undefined = node
  while (current) {
    if (FUNCTION_OWNERS.has(current.type)) {
      current = current.parent
      if (current?.type === "VariableDeclarator") current = current.parent
      if (current?.type === "VariableDeclaration") current = current.parent
      return EXPORTS.has(current?.type)
    }
    if (current.type === "VariableDeclarator") {
      current = current.parent?.parent
      return EXPORTS.has(current?.type)
    }
    current = current.parent
  }
  return false
}

const isEmptyClassName = (node: Node | null | undefined): boolean => node?.type === "Literal" && node.value === null || node?.type === "Identifier" && node.name === "undefined"

const usesImportedClassName = (node: Node | null | undefined, imported: ReadonlySet<string>): boolean => {
  if (!node) return false
  if (node.type === "Identifier") return imported.has(node.name) || node.name === "undefined"
  if (isEmptyClassName(node)) return true
  if (node.type === "CallExpression") {
    if (node.callee.type === "Identifier") return imported.has(node.callee.name)
    return node.callee.type === "MemberExpression" && node.callee.object.type === "Identifier" && imported.has(node.callee.object.name)
  }
  if (node.type === "MemberExpression") return node.object.type === "Identifier" && imported.has(node.object.name)
  if (node.type === "ConditionalExpression") return usesImportedClassName(node.consequent, imported) && usesImportedClassName(node.alternate, imported)
  if (node.type === "LogicalExpression") {
    if (node.operator === "&&") return usesImportedClassName(node.right, imported)
    return usesImportedClassName(node.left, imported) && usesImportedClassName(node.right, imported)
  }
  return false
}

/** The strings written in a class value. */
const writtenStrings = (context: AnyContext, node: Node): string[] => {
  if (node.type === "Literal") return typeof node.value === "string" ? [node.value] : []
  if (node.type === "TemplateElement") return [node.value.cooked ?? ""]
  return (context.sourceCode.visitorKeys[node.type] ?? []).flatMap((key) => {
    const child: unknown = Reflect.get(node, key)
    return (Array.isArray(child) ? child : [child]).flatMap((entry: unknown) => (entry !== null && typeof entry === "object" && "type" in entry ? writtenStrings(context, entry as Node) : []))
  })
}

/** Whether a written class list holds something that has to go wherever it stands: a token rule reports it. */
const hasToGo = (text: string, glyph: boolean): boolean =>
  spacingUtilities(text).length > 0 || OFF_THE_SCALE.test(text) || RAW_SCROLL.test(text) || holdsTypeUtility(text) || holdsRawBrandValue(text) || (glyph && SIZE_UTILITY.test(text))

/** Report className values written directly in component JSX. */
export const noInlineClassName = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Component JSX must import a named className declaration." },
    schema: [],
    messages: { inline: "Move this className value to an imported colocated classNames.ts export." },
  },
  create(context) {
    if (!isComponentFile(context)) return {}
    const imported = importedClassNames(context)
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (!isClassAttribute(node) || !node.value) return
        const expression = node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value
        if (usesImportedClassName(expression, imported) || underLookalike(context, node)) return
        const glyph = node.parent.name.type === "JSXIdentifier" && /Icon$/.test(node.parent.name.name)
        if (!hasToGo(writtenStrings(context, expression).join(" "), glyph)) context.report({ node, messageId: "inline" })
      },
    }
  },
})

/** Every declaration or function of a `classNames.ts` that produces a `cn` value is exported. */
export const cnArgumentsAreSingleTokens = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A `cn` value of a classNames file is exported." },
    schema: [],
    messages: { unexported: "Export every className declaration or function that produces a cn value." },
  },
  create(context) {
    if (!isClassNamesFile(context)) return {}
    return {
      CallExpression(node: TSESTree.CallExpression) {
        if (isCn(node.callee) && !isExportedOwner(node)) context.report({ node, messageId: "unexported" })
      },
    }
  },
})

/** Every rule this law publishes. */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = eslintRules(exemptFragmentRules({
  "no-inline-class-name": noInlineClassName,
  "cn-arguments-are-single-tokens": cnArgumentsAreSingleTokens,
}))
