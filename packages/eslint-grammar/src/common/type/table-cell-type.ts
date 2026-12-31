import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import { attributeOf, descendants, elementOf, grammarBindings, isListRow, keyName, literalAttribute, propertyOf } from "../../lib/row-context.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import { SITE_TEXT_ROLES } from "../../shared/grammar-scale.generated.ts"
import { isSiteFile } from "../../lib/site-scope.ts"
import { enclosingBlocks, READING_ROLES } from "./type-nesting.ts"

/**
 * The table and row type law (`FE_TABLE_CELL_TYPE`): the cells of a DataTable and the copy of a ListRow take the row type sizes,
 * the final type scale: 14px text (the primary is 14 / 500 `Text isStrong`, the secondary 14 muted) and 12px for small names
 * (`Text role="caption"`). A Text of a heading role, a `Heading` or a `Label` in a cell or a row is a heading drawn in a list (a raw `h1`-`h6`
 * is `no-raw-structural-element`'s; a site role in a console is `site-type-role`'s; a reading role inside a headed block is `type-nesting`'s).
 *
 * WHAT IT READS.
 *   - the function a `DataTable` takes as `renderCell` (inline, or a function or arrow declared by name in the file), and the
 *     `editor` function of a column object in its `columns` literal;
 *   - the `title` and `description` of a ListRow data object: a row of the `items` of a `Section` written
 *     `kind="list"`, through `.map` callbacks, or the `row` of a `<ListRow>`.
 * In those, a `Text` whose literal `size` is not `xs`, `sm` or `md`, any `Heading`, any `Label` and the tags `h1`-`h6` are findings. A row list declared elsewhere
 * and passed by name is not followed.
 */

/** The type roles above the row sizes (and the site group): a figure or a title in a cell or a row is a heading drawn in a list. */
const HEADING_ROLES: ReadonlySet<string> = new Set(["figure", "title.page", "title.section", ...SITE_TEXT_ROLES])

const isFunction = (node: TSESTree.Node): node is TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | TSESTree.FunctionDeclaration =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression" || node.type === "FunctionDeclaration"

export const tableCellType: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_TABLE_CELL_TYPE: no heading-role Text, Heading or Label in a DataTable cell or a ListRow." },
    schema: [],
    messages: {
      heading:
        "{{what}} in {{where}} is a heading drawn in a list. The primary of a row or a cell is 14 / 500 (`<Text isStrong>`), the secondary 14 muted (`<Text tone=\"muted\">`), a small name (meta, count, timestamp) 12 (`<Text role=\"caption\" tone=\"muted\">`).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    let bound: ReadonlyMap<string, string> = new Map()
    const source = context.sourceCode
    const reported = new Set<TSESTree.Node>()

    /** A site role in a console is `site-type-role`'s, a reading role inside a headed block is `type-nesting`'s: one role, one report. */
    const reportedElsewhere = (node: TSESTree.JSXElement, role: string): boolean =>
      (SITE_TEXT_ROLES.includes(role as (typeof SITE_TEXT_ROLES)[number]) && !isSiteFile(context, context.filename))
      || (READING_ROLES.includes(role) && enclosingBlocks(context, node.openingElement).length > 0)

    /** Report every heading-size element under a node. */
    const scan = (root: TSESTree.Node, where: string): void => {
      for (const node of descendants(root, source)) {
        if (node.type !== "JSXElement" || reported.has(node)) continue
        const { grammar } = elementOf(node.openingElement, bound)
        let what: string | null = null
        const role = grammar === "Text" ? literalAttribute(node.openingElement, "role") : null
        if (role !== null && HEADING_ROLES.has(role) && !reportedElsewhere(node, role)) what = `\`Text role="${role}"\``
        else if (grammar === "Heading" || grammar === "Label") what = `\`${grammar}\``
        if (what === null) continue
        reported.add(node)
        context.report({ node, messageId: "heading", data: { what, where } })
      }
    }

    /** The function a renderCell expression names: itself, or a function declared by that name in this file. */
    const functionOf = (expression: TSESTree.Node): TSESTree.Node | null => {
      if (isFunction(expression)) return expression
      if (expression.type !== "Identifier") return null
      let scope: ReturnType<typeof source.getScope> | null = source.getScope(expression)
      while (scope) {
        const variable = scope.set.get(expression.name)
        if (variable) {
          for (const def of variable.defs) {
            if (def.type === "FunctionName") return def.node as unknown as TSESTree.Node
            if (def.type === "Variable") { const init = def.node.init as unknown as TSESTree.Node | null; if (init && isFunction(init)) return init }
          }
          return null
        }
        scope = scope.upper
      }
      return null
    }

    return {
      Program(program: TSESTree.Program) {
        bound = grammarBindings(program)
      },
      JSXElement(element: TSESTree.JSXElement) {
        if (elementOf(element.openingElement, bound).grammar !== "DataTable") return
        const render = attributeOf(element.openingElement, "renderCell")?.value
        if (render?.type === "JSXExpressionContainer") {
          const fn = functionOf(render.expression)
          if (fn) scan(fn, "a DataTable cell")
        }
        const columns = attributeOf(element.openingElement, "columns")?.value
        if (columns?.type !== "JSXExpressionContainer" || columns.expression.type !== "ArrayExpression") return
        for (const column of columns.expression.elements) {
          if (column?.type !== "ObjectExpression") continue
          const editor = propertyOf(column, "editor")?.value
          if (editor && isFunction(editor)) scan(editor, "a DataTable cell")
        }
      },
      ObjectExpression(object: TSESTree.ObjectExpression) {
        if (!isListRow(object, bound)) return
        for (const property of object.properties) {
          if (property.type !== "Property") continue
          const name = keyName(property)
          if (name === "title" || name === "description") scan(property.value, "a ListRow")
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "table-cell-type": tableCellType,
})
