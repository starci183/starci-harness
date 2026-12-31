/** What a value written in this file is, followed through its constants, its object literals and its own small functions. */
import type { TSESTree } from "@typescript-eslint/types"
import { stringOf } from "../shared/ast.ts"
import { functionOf, unwrap, variableOf } from "../shared/bindings.ts"
import type { Node, ReaderContext, Resolved, SyntheticMember } from "./types.ts"
import { isNode } from "./types.ts"

/** The effective value of a prop: `known` is false when an unresolvable spread could still supply it. */
interface PropValue {
  readonly known: boolean
  readonly value: Node | null
}

/** The identifier name of a member property, or undefined for any other kind of key. */
const memberPropertyName = (property: Node): string | undefined => ("name" in property && typeof property.name === "string" ? property.name : undefined)

/** A literal or constant's initializer, without type-only wrappers. */
export const resolveLocal = (context: ReaderContext, expression: Resolved | null | undefined, seen: Set<Resolved> = new Set()): Resolved | null | undefined => {
  const node = expression && isNode(expression) ? unwrap(expression) : expression
  if (node?.type === "MemberExpression") return resolveMember(context, node, seen)
  if (node?.type === "CallExpression") return resolveCall(context, node, seen)
  if (node?.type !== "Identifier" && node?.type !== "JSXIdentifier" || seen.has(node)) return node
  const definition = variableOf(context, node)?.defs.find((entry) => entry.type === "Variable")
  if (!definition || definition.parent?.kind !== "const") return node
  seen.add(node)
  return resolveLocal(context, initializerOf(definition.node, node), seen)
}

const resolveCall = (context: ReaderContext, node: TSESTree.CallExpression, seen: Set<Resolved>): Resolved | null | undefined => {
  if (seen.has(node)) return node
  seen.add(node)
  const fn = functionOf(context, realNode(resolveLocal(context, node.callee, seen)))
  if (!fn) return node
  if (fn.body.type !== "BlockStatement") return resolveLocal(context, fn.body, seen)
  if (fn.body.body.some((statement) => !["VariableDeclaration", "ReturnStatement"].includes(statement.type))) return node
  const returned = fn.body.body.find((statement) => statement.type === "ReturnStatement")
  return returned ? resolveLocal(context, returned.argument, seen) : node
}

/** A resolved value as a parsed node; a synthesized member stands for no function or value of the tree. */
const realNode = (value: Resolved | null | undefined): Node | null | undefined => (value && isNode(value) ? value : null)

const resolveMember = (context: ReaderContext, node: TSESTree.MemberExpression | SyntheticMember, seen: Set<Resolved>): Resolved | null | undefined => {
  const key = node.computed ? stringOf(node.property) : memberPropertyName(node.property)
  if (!key) return node
  const property = objectValue(context, node.object, key, seen)
  return property.known && property.value !== null ? resolveLocal(context, property.value, seen) : node
}

const initializerOf = (declaration: TSESTree.VariableDeclarator, node: TSESTree.Identifier | TSESTree.JSXIdentifier): Resolved | null => {
  if (declaration.id.type === "ObjectPattern") {
    const property = declaration.id.properties.find((entry) => entry.type === "Property" && entry.value.type === "Identifier" && entry.value.name === node.name)
    if (!property || property.type !== "Property") return node
    return { type: "MemberExpression", object: declaration.init, property: property.key, computed: property.computed }
  }
  return declaration.init
}

/** The value of a named property of an object expression: `known` is false when a spread or condition hides it. */
const objectValue = (context: ReaderContext, expression: Resolved | null | undefined, name: string, seen: Set<Resolved> = new Set()): PropValue => {
  const node = resolveLocal(context, expression)
  if (node?.type === "ConditionalExpression") return conditionalObjectValue(context, node, name, seen)
  if (node?.type !== "ObjectExpression" || seen.has(node)) return { known: false, value: null }
  seen.add(node)
  let result: PropValue = { known: true, value: null }
  for (const property of node.properties) {
    if (property.type === "SpreadElement") {
      const spread = objectValue(context, property.argument, name, seen)
      if (!spread.known || spread.value !== null) result = spread
    } else if (!property.computed && propertyKeyText(property.key) === name) {
      result = { known: true, value: property.value }
    }
  }
  return result
}

/** The text a property key spells: an identifier's name or a string literal's value; null for any other key. */
export const propertyKeyText = (key: Node): string | null => {
  if (key.type === "Identifier") return key.name
  if (key.type === "Literal" && typeof key.value === "string") return key.value
  return null
}

const conditionalObjectValue = (context: ReaderContext, node: TSESTree.ConditionalExpression, name: string, seen: Set<Resolved>): PropValue => {
  if (seen.has(node)) return { known: false, value: null }
  const visited = new Set(seen).add(node)
  const values = [node.consequent, node.alternate].map((branch) => objectValue(context, branch, name, new Set(visited)))
  return { known: values.every((value) => value.known && value.value === null), value: null }
}
