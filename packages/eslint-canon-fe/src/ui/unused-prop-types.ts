/**
 * The law against a dead prop (Sonar S6767).
 *
 * `no-unused-prop-types` refuses a member of a component's props type that the component never reads: every caller keeps handing it over for nothing. A
 * component is a function that holds JSX and annotates its first parameter; its members are read from the type literal, the interface, `Readonly<...>`
 * or an intersection of those, declared in the same file.
 *
 * LET THROUGH: a props type of another file; a parameter that leaves whole (spread, passed on, indexed by a computed name, taken with a rest): every
 * member then counts as read. A spec is not judged.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Recommended, type Rules } from "../lib/rule.ts"

const SPEC = /\.(?:e2e-)?spec\.[cm]?[jt]sx?$/u

type FunctionNode = TSESTree.FunctionDeclaration | TSESTree.FunctionExpression | TSESTree.ArrowFunctionExpression

/** One declared member: its name and the node a finding stands on. */
interface Member {
  readonly name: string
  readonly node: TSESTree.Node
}

/** The name of a key as written; null for a computed one. */
const keyName = (key: TSESTree.Node): string | null => {
  if (key.type === "Identifier") return key.name
  return key.type === "Literal" ? String(key.value) : null
}

const membersOf = (elements: readonly TSESTree.TypeElement[]): Member[] =>
  elements.flatMap((element) => {
    if ((element.type !== "TSPropertySignature" && element.type !== "TSMethodSignature") || element.computed) return []
    const name = keyName(element.key)
    return name === null ? [] : [{ name, node: element.key }]
  })

/** The members a props type declares, as far as this file writes them. */
const declaredMembers = (program: TSESTree.Program, type: TSESTree.TypeNode | undefined, seen: ReadonlySet<string> = new Set()): Member[] => {
  if (type === undefined) return []
  if (type.type === "TSTypeLiteral") return membersOf(type.members)
  if (type.type === "TSIntersectionType") return type.types.flatMap((part) => declaredMembers(program, part, seen))
  if (type.type !== "TSTypeReference" || type.typeName.type !== "Identifier") return []
  const { name } = type.typeName
  if (name === "Readonly") return declaredMembers(program, type.typeArguments?.params[0], seen)
  if (seen.has(name)) return []
  for (const statement of program.body) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement
    if (declaration?.type === "TSInterfaceDeclaration" && declaration.id.name === name) return membersOf(declaration.body.body)
    if (declaration?.type === "TSTypeAliasDeclaration" && declaration.id.name === name) return declaredMembers(program, declaration.typeAnnotation, new Set([...seen, name]))
  }
  return []
}

/** The keys an object pattern takes; null when it takes a rest or a computed one. */
const takenBy = (pattern: TSESTree.ObjectPattern): Set<string> | null => {
  const names = new Set<string>()
  for (const property of pattern.properties) {
    const name = property.type === "Property" && !property.computed ? keyName(property.key) : null
    if (name === null) return null
    names.add(name)
  }
  return names
}

/** The names one use of the parameter reads; null when the parameter leaves whole. */
const readBy = (use: TSESTree.Node): Set<string> | null => {
  const { parent } = use
  if (parent?.type === "MemberExpression" && parent.object === use) {
    const name = !parent.computed || parent.property.type === "Literal" ? keyName(parent.property) : null
    return name === null ? null : new Set([name])
  }
  return parent?.type === "VariableDeclarator" && parent.init === use && parent.id.type === "ObjectPattern" ? takenBy(parent.id) : null
}

/** The names a component reads off its props; null means all of them. */
const readNames = (context: AnyContext, component: FunctionNode, parameter: TSESTree.Parameter): Set<string> | null => {
  if (parameter.type === "ObjectPattern") return takenBy(parameter)
  if (parameter.type !== "Identifier") return null
  const variable = context.sourceCode.getDeclaredVariables?.(component).find((candidate) => candidate.name === parameter.name)
  if (variable === undefined) return null
  const names = new Set<string>()
  for (const reference of variable.references) {
    const read = readBy(reference.identifier)
    if (read === null) return null
    for (const name of read) names.add(name)
  }
  return names
}

/** A member of the props type that the component never reads. */
export const noUnusedPropTypes = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Every member of a component's props type is read by the component." },
    schema: [],
    messages: {
      unused: "The prop `{{name}}` is declared in the props type but the component never reads it; remove it.",
    },
  },
  create(context) {
    if (SPEC.test(context.filename)) return {}
    const frames: { readonly node: FunctionNode; hasJsx: boolean }[] = []
    const enter = (node: FunctionNode): void => { frames.push({ node, hasJsx: false }) }
    const markJsx = (): void => { for (const frame of frames) frame.hasJsx = true }
    const leave = (): void => {
      const frame = frames.pop()
      const parameter = frame?.node.params[0]
      if (frame === undefined || !frame.hasJsx || parameter === undefined || (parameter.type !== "Identifier" && parameter.type !== "ObjectPattern")) return
      const annotation = parameter.typeAnnotation?.typeAnnotation
      if (annotation === undefined) return
      const read = readNames(context, frame.node, parameter)
      if (read === null) return
      for (const member of declaredMembers(context.sourceCode.ast, annotation)) {
        if (!read.has(member.name)) context.report({ node: member.node, messageId: "unused", data: { name: member.name } })
      }
    }
    return {
      FunctionDeclaration: enter,
      FunctionExpression: enter,
      ArrowFunctionExpression: enter,
      "FunctionDeclaration:exit": leave,
      "FunctionExpression:exit": leave,
      "ArrowFunctionExpression:exit": leave,
      JSXElement: markJsx,
      JSXFragment: markJsx,
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-unused-prop-types": noUnusedPropTypes,
} satisfies Rules

/** A dead prop is removed. */
export const recommended: Recommended = {
  "starci-fe/no-unused-prop-types": "error",
}
