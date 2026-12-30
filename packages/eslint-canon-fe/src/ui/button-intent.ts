/**
 * contexts/ui/structure/action/primary-count.yaml: the one primary. A view shows at most one `primary`, and a collection item none.
 * An open modal is its own view. Its trigger still belongs to the view that opens it.
 * One item of a `.map` may hold the view's one primary when its guard provably picks ONE item (contexts/ui/structure/action/primary-in-item.yaml, the lead item): the callback's
 * index compared equal to a value that does not depend on the item (`index === 1`), or the item's React `key` compared equal to such a
 * value (`path.number === lead`), keys being unique among siblings. Every other primary in an item stays refused.
 */
import { attributeValue, stringOf, walk } from "../lib/ast.ts"
import { functionOf, importOf, isFn, patternPath, unwrap, variableOf } from "../lib/bindings.ts"
import { typedPropertyStrings } from "../lib/typed-class-values.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import ts from "typescript"
import type { FunctionNode, PathStep } from "../lib/bindings.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** A same-file variable definition: its declarator holds the binding pattern and the initializer. */
type VariableDefinition = TSESLint.Scope.Definitions.VariableDefinition

/** The nodes a recursive read has already visited. */
type Seen = ReadonlySet<Node>

/** The string literal values a node's type allows, and whether the asked property is optional. */
interface TypedInfo {
  readonly values: string[]
  readonly optional: boolean
}

/** One place a prop is given: an attribute value, a spread property value, or the strings typed for it. */
interface Prop {
  readonly node: TSESTree.JSXAttribute | TSESTree.JSXSpreadAttribute
  readonly value?: Node | null
  readonly text?: string
  readonly texts?: readonly string[]
}

/** The conditions a render path stands under: guard text to its truth, selector to its chosen literal. */
interface Path {
  readonly guards: Map<string, boolean>
  readonly choices: Map<string, string>
}

/** A render path with the return statement it renders through, when one does. */
interface RenderPath extends Path {
  readonly returned: TSESTree.ReturnStatement | null
}

/** A condition read from a test: its key and truth, and for a comparison with a literal the selector and the literal. */
type Guard =
  | { readonly key: string; readonly value: boolean; readonly selector?: undefined; readonly choice?: undefined }
  | { readonly key: string; readonly value: boolean; readonly selector: string; readonly choice: string }

/** The same-file variable definition of an identifier, or undefined. */
const variableDefinition = (context: AnyContext, node: TSESTree.Identifier): VariableDefinition | undefined =>
  variableOf(context, node)?.defs.find((entry): entry is VariableDefinition => entry.type === "Variable")

/** The name a member expression reads: its static computed text or its identifier. */
const memberName = (node: TSESTree.MemberExpression): string | null => (node.computed ? stringOf(node.property) : node.property.name)

const GRAMMAR_ENTRY = /^@starci\/grammar(?:\/(?:common|core|offset-pop))?$/
const BUTTONS = new Set<string | null>(["Button", "IconButton"])
const ITEMS = new Set<string | null>(["ListBox.Item", "GridList.Item", "Table.Row", "ListRow"])

/** The consuming TypeScript program exposes literal variants and spread properties without executing app code. */
const typedInfo = (context: AnyContext, node: Node | null | undefined, key?: string): TypedInfo | null => {
  const services = context.sourceCode.parserServices
  if (!services?.program || !services.esTreeNodeToTSNodeMap || !node) return null
  const checker = services.program.getTypeChecker()
  const source = services.esTreeNodeToTSNodeMap.get(node)
  const owner = checker.getTypeAtLocation(source)
  const symbol = key === undefined ? null : owner.getProperty(key)
  if (key !== undefined && !symbol) return null
  const type = symbol ? checker.getTypeOfSymbolAtLocation(symbol, source) : owner
  const members = type.isUnion() ? type.types : [type]
  return { values: members.filter((member): member is ts.StringLiteralType => member.isStringLiteral()).map((member) => member.value), optional: Boolean(symbol && (symbol.flags & ts.SymbolFlags.Optional) !== 0) }
}

/** Resolve the imported Grammar role without confusing a shadowed local component with its namesake. */
const roleOf = (context: AnyContext, name: TSESTree.JSXTagNameExpression): string | null => {
  const parts: string[] = []
  let root = name
  while (root.type === "JSXMemberExpression") {
    parts.unshift(root.property.name)
    root = root.object
  }
  if (root.type !== "JSXIdentifier") return null
  const imported = importOf(context, root)
  if (!imported || !GRAMMAR_ENTRY.test(imported.source)) return null
  if (imported.imported) parts.unshift(imported.imported)
  else if (!variableOf(context, root)?.defs.some((definition) => definition.node.type === "ImportNamespaceSpecifier")) return null
  return parts.join(".")
}

/** Static object properties, including aliases and spreads, retain their button obligations. */
const objectProperty = (context: AnyContext, input: Node | null | undefined, key: PathStep, seen: Seen = new Set()): Node[] => {
  const node = unwrap(input)
  if (!node || seen.has(node)) return []
  const next = new Set(seen).add(node)
  if (node.type === "ObjectExpression") return node.properties.flatMap((property): Node[] => {
    if (property.type === "SpreadElement") return objectProperty(context, property.argument, key, next)
    const name = property.computed ? stringOf(property.key) : property.key.type === "Identifier" ? property.key.name : property.key.value
    return name === key ? [property.value] : []
  })
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap((branch) => objectProperty(context, branch, key, next))
  if (node.type === "MemberExpression") {
    const member = memberName(node)
    return objectProperty(context, node.object, member, next).flatMap((value) => objectProperty(context, value, key, next))
  }
  if (node.type !== "Identifier") return []
  const definition = variableDefinition(context, node)
  if (!definition) return []
  const path = patternPath(definition.node.id, node.name)
  if (path === null) return []
  const values = path.reduce<(Node | null)[]>((entries, name) => entries.flatMap((entry) => objectProperty(context, entry, name, next)), [definition.node.init])
  return values.flatMap((value) => objectProperty(context, value, key, next))
}

/** Possible statically authored values of a variant; dynamic values remain TypeScript's responsibility. */
const valuesOf = (context: AnyContext, input: Node | null | undefined, seen: Seen = new Set()): string[] => {
  const node = unwrap(input)
  if (!node || seen.has(node)) return []
  const next = new Set(seen).add(node)
  const text = stringOf(node)
  if (text !== null) return [text]
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap((branch) => valuesOf(context, branch, next))
  if (node.type === "LogicalExpression") return valuesOf(context, node.right, next)
  if (node.type === "MemberExpression") {
    const name = memberName(node)
    const values = objectProperty(context, node.object, name, next).flatMap((value) => valuesOf(context, value, next))
    return values.length ? values : typedInfo(context, node)?.values ?? []
  }
  if (node.type !== "Identifier") return typedInfo(context, node)?.values ?? []
  const definition = variableDefinition(context, node)
  if (!definition) return typedInfo(context, node)?.values ?? []
  const path = patternPath(definition.node.id, node.name)
  if (path === null) return []
  const values = path.reduce<(Node | null)[]>((entries, name) => entries.flatMap((entry) => objectProperty(context, entry, name, next)), [definition.node.init])
  return values.flatMap((value) => valuesOf(context, value, next))
}

/** An explicit attribute or statically resolved spread exposing a prop. */
const propsOf = (context: AnyContext, opening: TSESTree.JSXOpeningElement, key: string): Prop[] => opening.attributes.flatMap((entry): Prop[] => {
  if (entry.type === "JSXAttribute") return entry.name.name === key ? [{ node: entry, value: attributeValue(entry) }] : []
  const values = objectProperty(context, entry.argument, key)
  if (values.length) return values.map((value) => ({ node: entry, value }))
  const authored = typedPropertyStrings(context, entry.argument, key, "variant")
  if (authored.length) return authored.map((value) => ({ node: entry, text: value.text }))
  const typed = typedInfo(context, entry.argument, key)
  return typed ? [{ node: entry, texts: typed.values }] : []
})

const hasValue = (context: AnyContext, opening: TSESTree.JSXOpeningElement, key: string, value: string): boolean => propsOf(context, opening, key).some((prop) => prop.text === value || prop.texts?.includes(value) || valuesOf(context, prop.value).includes(value))
const isButton = (context: AnyContext, opening: TSESTree.JSXOpeningElement): boolean => BUTTONS.has(roleOf(context, opening.name))

/** JSX child render callbacks contribute content to their enclosing component render. */
const inlineRenderCallback = (node: Node): boolean => node.parent?.type === "JSXExpressionContainer" && node.parent.parent?.type !== "JSXAttribute"

const lexicalFunction = (node: Node): Node | null => {
  for (let current: Node | undefined = node.parent; current; current = current.parent) if (isFn(current)) return current
  return null
}

const MODALS = new Set<string | null>(["Dialog", "AlertDialog", "Drawer"])

/** Each open modal owns its primary. Its trigger belongs to the enclosing modal or component. */
const viewOwner = (context: AnyContext, node: Node): Node => {
  let child = node
  for (let current: Node | undefined = node.parent; current; current = current.parent) {
    if (isFn(current) && !inlineRenderCallback(current)) return current
    if (current.type === "JSXElement" && child !== current.openingElement && MODALS.has(roleOf(context, current.openingElement.name))) return current
    if (current.type === "JSXOpeningElement" && MODALS.has(roleOf(context, current.name)) &&
      !(child.type === "JSXAttribute" && child.name.name === "trigger")) return current.parent
    child = current
  }
  return context.sourceCode.ast
}

/** Normalize a condition so `ready` and `!ready` select opposite render paths. */
const guardOf = (context: AnyContext, input: Node, positive: boolean): Guard => {
  const node = unwrap(input)
  if (node.type === "UnaryExpression" && node.operator === "!") return guardOf(context, node.argument, !positive)
  if (node.type === "BinaryExpression" && ["===", "==", "!==", "!="].includes(node.operator)) {
    const literal = node.right.type === "Literal" ? node.right : node.left.type === "Literal" ? node.left : null
    if (literal) {
      const selector = context.sourceCode.getText(literal === node.right ? node.left : node.right).replace(/\s+/g, "")
      const choice = JSON.stringify(literal.value)
      const value = node.operator.startsWith("!") ? !positive : positive
      return { key: `${selector}===${choice}`, value, selector, choice }
    }
  }
  return { key: context.sourceCode.getText(node).replace(/\s+/g, ""), value: positive }
}

const constrainPath = <P extends Path>(context: AnyContext, path: P, test: Node, positive: boolean): P => {
  const guard = guardOf(context, test, positive)
  path.guards.set(guard.key, guard.value)
  if (guard.selector && guard.value) path.choices.set(guard.selector, guard.choice)
  return path
}

/** Conditional variant values retain the guards selecting primary instead of flattening both alternatives. */
const valuePaths = (context: AnyContext, input: Node | null | undefined, seen: Seen = new Set()): Path[] => {
  const node = unwrap(input)
  if (!node || seen.has(node)) return []
  const next = new Set(seen).add(node)
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap((branch, index) => valuePaths(context, branch, next).map((path) => constrainPath(context, path, node.test, index === 0)))
  if (node.type === "Identifier") {
    const definition = variableDefinition(context, node)
    if (definition?.node.id.type === "Identifier") return valuePaths(context, definition.node.init, next)
  }
  return valuesOf(context, node).includes("primary") ? [{ guards: new Map(), choices: new Map() }] : []
}

/** Branch guards and return ownership identify mutually exclusive render paths. */
const renderPath = (context: AnyContext, opening: TSESTree.JSXOpeningElement, owner: Node): RenderPath => {
  const guards = new Map<string, boolean>()
  const choices = new Map<string, string>()
  const path: Path = { guards, choices }
  let returned: TSESTree.ReturnStatement | null = null
  let child: Node = opening
  for (let current: Node | undefined = opening.parent; current && current !== owner; current = current.parent) {
    if (current.type === "ReturnStatement" && lexicalFunction(current) === owner) returned = current
    if (current.type === "ConditionalExpression" && child !== current.test) constrainPath(context, path, current.test, child === current.consequent)
    if (current.type === "IfStatement" && child !== current.test) constrainPath(context, path, current.test, child === current.consequent)
    if (current.type === "LogicalExpression" && child === current.right && current.operator !== "??") constrainPath(context, path, current.left, current.operator === "&&")
    child = current
  }
  return { guards, choices, returned }
}

const canCoexist = (left: RenderPath, right: RenderPath): boolean => {
  if (left.returned && right.returned && left.returned !== right.returned) return false
  if ([...left.choices].some(([selector, choice]) => right.choices.has(selector) && right.choices.get(selector) !== choice)) return false
  return [...left.guards].every(([condition, value]) => !right.guards.has(condition) || right.guards.get(condition) === value)
}

/** An active view exposes one primary, with exclusive branches counted separately. */
const singleCommitPerRender = defineRule({
  meta: { type: "problem", docs: { description: "contexts/ui/structure/action/primary-count.yaml: at most one variant=\"primary\" is visible in one active view." }, schema: [], messages: {
    FE_SINGLE_COMMIT_PER_RENDER: "FE_SINGLE_COMMIT_PER_RENDER: this view contains another variant=\"primary\" Button. Keep the one main action primary; every other command is border (the default), a destruction danger.",
  } },
  create(context) {
    const owners = new Map<Node, RenderPath[]>()
    return { JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
      if (!isButton(context, opening) || !hasValue(context, opening, "variant", "primary")) return
      const owner = viewOwner(context, opening)
      const base = renderPath(context, opening, owner)
      const paths = propsOf(context, opening, "variant").flatMap((prop): Path[] => prop.value ? valuePaths(context, prop.value) : prop.text === "primary" || prop.texts?.includes("primary") ? [{ guards: new Map(), choices: new Map() }] : [])
        .map((path): RenderPath => ({ returned: base.returned, guards: new Map([...base.guards, ...path.guards]), choices: new Map([...base.choices, ...path.choices]) }))
      const prior = owners.get(owner) ?? []
      if (paths.some((path) => prior.some((entry) => canCoexist(entry, path)))) context.report({ node: opening, messageId: "FE_SINGLE_COMMIT_PER_RENDER" })
      prior.push(...paths)
      owners.set(owner, prior)
    } }
  },
})

/** A test held true (`positive`) or false on the way to a primary. */
interface Held {
  readonly test: Node
  readonly positive: boolean
}

/** The tests an element stands under between it and the callback that renders it: each conditional, `if` and `&&` arm. */
const heldOnPath = (opening: Node, callback: Node): Held[] => {
  const held: Held[] = []
  let child: Node = opening
  for (let current: Node | undefined = opening.parent; current && current !== callback; current = current.parent) {
    if ((current.type === "ConditionalExpression" || current.type === "IfStatement") && child !== current.test) held.push({ test: current.test, positive: child === current.consequent })
    if (current.type === "LogicalExpression" && child === current.right && current.operator !== "??") held.push({ test: current.left, positive: current.operator === "&&" })
    child = current
  }
  return held
}

/** Each way a variant value becomes `primary`, as the tests held on that way; an unconditional primary is one empty way. */
const primaryArms = (context: AnyContext, input: Node | null | undefined, seen: Seen = new Set()): Held[][] => {
  const node = unwrap(input)
  if (!node || seen.has(node)) return []
  const next = new Set(seen).add(node)
  if (node.type === "ConditionalExpression") {
    const { test } = node
    return [
      ...primaryArms(context, node.consequent, next).map((arm) => [{ test, positive: true }, ...arm]),
      ...primaryArms(context, node.alternate, next).map((arm) => [{ test, positive: false }, ...arm]),
    ]
  }
  if (node.type === "LogicalExpression" && node.operator === "&&") return primaryArms(context, node.right, next).map((arm) => [{ test: node.left, positive: true }, ...arm])
  if (node.type === "Identifier") {
    const definition = variableDefinition(context, node)
    if (definition?.node.id.type === "Identifier" && definition.node.init) return primaryArms(context, definition.node.init, next)
  }
  return valuesOf(context, node).includes("primary") ? [[]] : []
}

/** The two sides of an equality a held test proves, or null when it proves none (`a === b` true, `a !== b` false, either side of a true `&&`). */
const equalitiesOf = (input: Node, positive: boolean): [Node, Node][] => {
  const node = unwrap(input)
  if (node.type === "UnaryExpression" && node.operator === "!") return equalitiesOf(node.argument, !positive)
  if (node.type === "LogicalExpression" && node.operator === "&&" && positive) return [...equalitiesOf(node.left, true), ...equalitiesOf(node.right, true)]
  if (node.type !== "BinaryExpression" || node.left.type === "PrivateIdentifier") return []
  const equal = node.operator === "===" || node.operator === "=="
  const unequal = node.operator === "!==" || node.operator === "!="
  return (equal && positive) || (unequal && !positive) ? [[node.left, node.right]] : []
}

/** True when the node is inside the callback (its parameters included). */
const within = (node: Node, callback: Node): boolean => node.range[0] >= callback.range[0] && node.range[1] <= callback.range[1]

/** True when an expression reads a binding the callback declares: the item, the index or a name derived from them inside the callback. */
const itemBound = (context: AnyContext, root: Node, callback: Node): boolean => {
  let bound = false
  walk(context.sourceCode, root, (node) => {
    if (bound) return false
    if (isFn(node)) return false
    if (node.type !== "Identifier") return undefined
    const parent = node.parent
    if (parent?.type === "MemberExpression" && parent.property === node && !parent.computed) return undefined
    if (parent?.type === "Property" && parent.key === node && !parent.computed) return undefined
    if (variableOf(context, node)?.defs.some((definition) => within(definition.name, callback))) bound = true
    return undefined
  })
  return bound
}

/** Normalized source text, so `path.number` and `path . number` compare alike. */
const textOf = (context: AnyContext, node: Node): string => context.sourceCode.getText(node).replace(/\s+/g, "")

/** The `key` expressions of the elements between an opening and its callback that read the callback's item: unique among siblings. */
const itemKeys = (context: AnyContext, opening: TSESTree.JSXOpeningElement, callback: FunctionNode): Set<string> => {
  const keys = new Set<string>()
  const item = callback.params[0]
  if (!item) return keys
  for (let current: Node | undefined = opening.parent; current && current !== callback; current = current.parent) {
    if (current.type !== "JSXElement") continue
    const element = current.openingElement
    const key = attributeValue(element.attributes.find((entry): entry is TSESTree.JSXAttribute => entry.type === "JSXAttribute" && entry.name.name === "key"))
    if (key && itemBound(context, key, callback)) keys.add(textOf(context, key))
  }
  return keys
}

/** True when the node is the callback's index parameter (its second). */
const isIndex = (context: AnyContext, input: Node, callback: FunctionNode): boolean => {
  const node = unwrap(input)
  const index = callback.params[1]
  return node.type === "Identifier" && index?.type === "Identifier" && Boolean(variableOf(context, node)?.defs.some((definition) => definition.name === index))
}

/** True when a held test proves the item is the ONE item picked: its index or its key equals a value that does not depend on the item. */
const picksOne = (context: AnyContext, held: Held, opening: TSESTree.JSXOpeningElement, callback: FunctionNode): boolean => {
  const keys = itemKeys(context, opening, callback)
  return equalitiesOf(held.test, held.positive).some(([left, right]) => [[left, right], [right, left]].some(([selector, value]) => {
    if (!selector || !value || itemBound(context, value, callback)) return false
    return isIndex(context, selector, callback) || (keys.has(textOf(context, selector)) && itemBound(context, selector, callback))
  }))
}

/** True when every way the opening shows a primary inside the callback is guarded so that only one item takes it (contexts/ui/structure/action/primary-in-item.yaml). */
const leadOnly = (context: AnyContext, opening: TSESTree.JSXOpeningElement, callback: FunctionNode): boolean => {
  const path = heldOnPath(opening, callback)
  const arms = propsOf(context, opening, "variant").flatMap((prop): Held[][] => prop.value ? primaryArms(context, prop.value) : prop.text === "primary" || prop.texts?.includes("primary") ? [[]] : [])
  return arms.length > 0 && arms.every((arm) => [...path, ...arm].some((held) => picksOne(context, held, opening, callback)))
}

/** A repeated row's command is border; the enclosing view keeps the primary, which one lead item of a `.map` may hold (contexts/ui/structure/action/primary-in-item.yaml). */
const noCommitInCollectionItem = defineRule({
  meta: { type: "problem", docs: { description: "contexts/ui/structure/action/primary-in-item.yaml: collection item renders cannot expose a variant=\"primary\" Button." }, schema: [], messages: {
    FE_NO_COMMIT_IN_COLLECTION_ITEM: "FE_NO_COMMIT_IN_COLLECTION_ITEM: collection items cannot use variant=\"primary\". An item's command is border (the default); the view keeps its one primary. One lead item of a .map may hold it when the guard picks one item: its key or the index equal to a value chosen outside the items (`path.number === lead`, `index === 1`).",
  } },
  create(context) {
    const reported = new Set<Node>()
    const report = (opening: TSESTree.JSXOpeningElement, mapped?: FunctionNode): void => {
      if (!reported.has(opening) && isButton(context, opening) && hasValue(context, opening, "variant", "primary") && !(mapped && leadOnly(context, opening, mapped))) {
        reported.add(opening)
        context.report({ node: opening, messageId: "FE_NO_COMMIT_IN_COLLECTION_ITEM" })
      }
    }
    const scanCallback = (callback: FunctionNode | null, isMap = false): void => {
      if (!callback) return
      walk(context.sourceCode, callback.body, (node) => {
        if (isFn(node) && !inlineRenderCallback(node)) return false
        if (node.type === "JSXOpeningElement") report(node, isMap ? callback : undefined)
        return undefined
      })
    }
    return {
      JSXAttribute(attribute: TSESTree.JSXAttribute) {
        if (attribute.name.name === "renderCell" && roleOf(context, attribute.parent.name) === "DataTable") scanCallback(functionOf(context, attributeValue(attribute)))
      },
      JSXOpeningElement(opening: TSESTree.JSXOpeningElement) {
        for (let current: Node | undefined = opening.parent; current; current = current.parent) {
          if (isFn(current) && !inlineRenderCallback(current)) return
          if (current.type === "JSXElement" && ITEMS.has(roleOf(context, current.openingElement.name))) return report(opening)
        }
      },
      CallExpression(call: TSESTree.CallExpression) {
        const callee = unwrap(call.callee)
        if (callee.type !== "MemberExpression") return
        const name = memberName(callee)
        if (name !== "map") return
        scanCallback(functionOf(context, call.arguments[0]), true)
      },
    }
  },
})

/** Every primary law is universal across Grammar families and apps. */
export const rules = exemptFragmentRules({
  "single-commit-per-render": singleCommitPerRender,
  "no-commit-in-collection-item": noCommitInCollectionItem,
} satisfies Rules)

/** Both laws reach consumers at error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
