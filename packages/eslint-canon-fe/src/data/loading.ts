/**
 * `no-placeholder-prop`: a component that waits rests as itself, from a waiting flag. The other right way, a second tree that mirrors the first, is not
 * ours: it is right on the day it is written and drifts the first time the real shape changes. The second tree is told by its four forms: markup in a
 * `skeleton`, `placeholder` or `fallback` prop, an imported `...Skeleton` twin, a waiting flag that picks between two different components, and a
 * `...Placeholder` object that is the ready data with its lists emptied.
 *
 * WHAT IT LETS THROUGH: a flag that draws nothing (`isLoading ? null : <SeeMore />`), the same component on both sides, the
 * fallback of a `Suspense` or an error boundary, a shape built in another file.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { stringOf } from "../lib/ast.ts"
import { unwrap } from "../lib/bindings.ts"
import { inSlot, isComponentFile } from "../lib/scope.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** A flag that means "waiting", in the spellings this codebase uses. */
const WAITING_FLAG = /\bis(?:Loading|Skeleton|Pending)\b/

/** The name of a component whose whole job is to mirror another one's shape. */
const TWIN_NAME = /^[A-Za-z0-9]*Skeleton$/

/** JSX element name, including `Foo.Bar`. */
const jsxElementName = (opening: TSESTree.JSXOpeningElement | null | undefined): string | null => {
  const name = opening && opening.name
  if (!name) return null
  if (name.type === "JSXIdentifier") return name.name
  if (name.type === "JSXMemberExpression" && name.object && name.property) {
    // a deeper member (`a.b.C`) has no name on its object, and reads as `undefined.C`
    return `${name.object.type === "JSXIdentifier" ? name.object.name : undefined}.${name.property.name}`
  }
  return null
}

/** The name of the element one arm of a choice draws, or null when it draws none. */
const armName = (expression: Node): string | null => {
  if (expression.type === "JSXElement") return jsxElementName(expression.openingElement)
  return expression.type === "JSXFragment" ? "<>" : null
}

/** A boundary of React shows its fallback in the place of a part that is not there: `no-null-suspense-fallback` asks for that markup. */
const BOUNDARY = /(?:^|\.)(?:Suspense|\w*Boundary)$/

const PLACEHOLDER = /Placeholder$/

/** Whether a value is an object with an emptied list in it. */
const isEmptied = (node: Node | null | undefined): boolean => {
  const value = unwrap(node)
  return value?.type === "ObjectExpression" && value.properties.some((property) => property.type === "Property" && property.value.type === "ArrayExpression" && property.value.elements.length === 0)
}

/** A ready-made placeholder is the same second tree, passed as a prop. */
export const noPlaceholderProp = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No prop hands a component a ready-made resting shape to render." },
    schema: [],
    messages: {
      prop:
        "A resting shape handed in as markup is a second description of a tree that already has one, and it sits further from the shape it copies than a twin does - the component it describes cannot even see it. Pass the waiting flag down instead, and let each part rest as itself.",
      import:
        "`{{name}}` is a hand-kept resting tree imported from beside its subject. It drifts the first time the real shape changes, and nothing reports it. Thread the waiting flag down instead.",
      branch: "`{{flag}}` picks between two different components: a resting shape written at the call site. Pass the flag down and let the component rest as itself.",
      object: "`{{name}}` is the ready data with its lists emptied: a second description of the shape. Pass a waiting flag and let the component rest as itself.",
    },
  },
  create(context) {
    if (!isComponentFile(context) && !inSlot(context, "fe.feature", "fe.hooks")) return {}
    const checkObject = (node: Node, name: string | null | undefined, value: Node | null): void => {
      if (name && PLACEHOLDER.test(name) && isEmptied(value)) context.report({ node, messageId: "object", data: { name } })
    }
    return {
      Property(node) {
        if (node.parent.type !== "ObjectPattern" && !node.computed) checkObject(node, node.key.type === "Identifier" ? node.key.name : stringOf(node.key), node.value)
      },
      VariableDeclarator(node) {
        checkObject(node, node.id.type === "Identifier" ? node.id.name : null, node.init)
      },
      ConditionalExpression(node) {
        const flag = context.sourceCode.getText(node.test)
        const left = armName(node.consequent), right = armName(node.alternate)
        if (WAITING_FLAG.test(flag) && left && right && left !== right) context.report({ node, messageId: "branch", data: { flag: flag.trim().slice(0, 40) } })
      },
      JSXAttribute(node) {
        const name = node.name && node.name.type === "JSXIdentifier" ? node.name.name : null
        if (name !== "skeleton" && name !== "placeholder" && name !== "fallback") return
        const value = node.value
        if (!value || value.type !== "JSXExpressionContainer" || BOUNDARY.test(jsxElementName(node.parent) ?? "")) return
        const expression = value.expression
        if (expression.type === "JSXElement" || expression.type === "JSXFragment") {
          context.report({ node, messageId: "prop" })
        }
      },
      ImportDeclaration(node) {
        const source = node.source && node.source.value
        if (typeof source !== "string" || !/^\.\.?\//.test(source)) return
        for (const specifier of node.specifiers || []) {
          const local = specifier.local && specifier.local.name
          // A bare `Skeleton` is the leaf a component rests WITH, not a twin of one.
          if (!local || local === "Skeleton" || !TWIN_NAME.test(local)) continue
          context.report({ node: specifier, messageId: "import", data: { name: local } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = exemptFragmentRules({
  "no-placeholder-prop": noPlaceholderProp,
} satisfies Rules)

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
