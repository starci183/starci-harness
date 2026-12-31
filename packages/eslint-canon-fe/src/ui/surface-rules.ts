/** Grammar owns the paint and the typography of a surface; app classes carry layout. */
import { attributeValue, stringOf } from "../lib/ast.ts"
import { importOf, patternPath, unwrap, variableOf } from "../lib/bindings.ts"
import { typedClassStrings, typedPropertyStrings } from "../lib/typed-class-values.ts"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { PathStep } from "../lib/bindings.ts"
import { defineRule, type AnyContext, type Node, type Recommended } from "../lib/rule.ts"
import type { TypedString } from "../lib/typed-class-values.ts"
import { exemptFragmentRules } from "../lib/fragment.ts"

/** A same-file variable definition: its declarator holds the binding pattern and the initializer. */
type VariableDefinition = TSESLint.Scope.Definitions.VariableDefinition

/** True when `text` is a string among `values`; any other value never is. */
const isOneOf = (values: readonly string[], text: unknown): boolean => typeof text === "string" && values.includes(text)

/** The name a member expression reads: its static computed text or its identifier. */
const memberName = (node: TSESTree.MemberExpression): string | null => (node.computed ? stringOf(node.property) : node.property.name)

/** True for a present node, as `.filter(Boolean)` keeps it. */
const present = (value: Node | null | undefined): value is Node => Boolean(value)

const GRAMMAR_ENTRY = /^@starci\/grammar(?:\/(?:common|core|offset-pop))?$/
const CLASS_BUILDERS = new Set(["cn", "clsx", "classNames", "cva", "tv"])

/** Resolve a JSX name to its Grammar export and optional compound parts, preserving lexical import identity. */
const grammarName = (context: AnyContext, name: TSESTree.JSXTagNameExpression): string[] | null => {
  if (name.type === "JSXMemberExpression") {
    const owner = grammarName(context, name.object)
    return owner === null ? null : [...owner, name.property.name]
  }
  if (name.type !== "JSXIdentifier") return null
  const imported = importOf(context, name)
  if (!imported || !GRAMMAR_ENTRY.test(imported.source)) return null
  if (imported.imported !== null) return [imported.imported]
  const binding = variableOf(context, name)?.defs.find((definition) => definition.type === "ImportBinding")
  return binding?.node.type === "ImportNamespaceSpecifier" ? [] : null
}

/** Class and variant expressions expose their statically authored strings, including const aliases and cn branches. */
const authoredStrings = (context: AnyContext, input: Node | null | undefined, seen = new Set<Node>(), mode = "classes"): TypedString[] => {
  const node = unwrap(input?.type === "JSXExpressionContainer" ? input.expression : input)
  if (!node || seen.has(node)) return []
  seen.add(node)
  const text = stringOf(node)
  if (text !== null) return [{ node, text }]
  if (node.type === "TemplateElement") return [{ node, text: node.value.cooked ?? node.value.raw }]
  if (node.type === "Identifier") {
    const values = bindingValues(context, node)
    return values.length ? values.flatMap((value) => authoredStrings(context, value, seen, mode)) : typedClassStrings(context, node, mode)
  }
  if (node.type === "MemberExpression") {
    const propertyName = memberName(node)
    const values = propertyValues(context, node.object, propertyName)
    return values.length ? values.flatMap((value) => authoredStrings(context, value, seen, mode)) : typedClassStrings(context, node, mode)
  }
  const children = stringChildren(node, mode)
  return children.flatMap((child) => authoredStrings(context, child, seen, mode))
}

/** Only value-bearing positions contribute classes; object keys support cn's conditional class dictionary. */
const stringChildren = (node: Node, mode: string): readonly (Node | null)[] => {
  if (node.type === "TemplateLiteral") return mode === "classes" ? [...node.quasis, ...node.expressions] : []
  if (node.type === "ArrayExpression") return node.elements
  if (node.type === "CallExpression") return mode === "classes" ? node.arguments : []
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate]
  if (node.type === "LogicalExpression") return node.operator === "&&" ? [node.right] : [node.left, node.right]
  if (node.type === "ObjectExpression") return node.properties.flatMap((property): Node[] => property.type === "Property" ? [property.key, property.value] : [property.argument])
  return []
}

const classTokens = (text: string): string[] => text.split(/\s+/).map((token) => {
  let depth = 0
  let start = 0
  for (let index = 0; index < token.length; index++) {
    if (token[index] === "[") depth++
    else if (token[index] === "]") depth--
    else if (token[index] === ":" && depth === 0) start = index + 1
  }
  return token.slice(start).replace(/^!|!$/g, "")
})
/** Paint and typography belong to Grammar even when the app uses a token rather than a raw colour. */
const paintProperty = (name: unknown): boolean => {
  const property = String(name).replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^-(?:webkit|moz|ms)-/, "")
  if (/^text-(?:align|overflow|wrap)(?:-|$)/.test(property)) return false
  return /^(?:background|border|outline|font|text|fill|stroke|mask|color|accent-color|caret-color)(?:-|$)/.test(property)
    || /^(?:opacity|box-shadow|filter|backdrop-filter|mix-blend-mode|appearance|letter-spacing|line-height|clip-path)$/.test(property)
}

const rawSurface = (token: string): boolean => {
  const arbitrary = /^\[([^:]+):/.exec(token)
  if (arbitrary) return paintProperty(arbitrary[1])
  if (/^text-(?:left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$/.test(token)) return false
  return /^-?(?:bg|from|via|to|shadow|inset-shadow|text-shadow|ring|inset-ring|outline|border|divide|rounded|text|font|leading|tracking|fill|stroke|mask|accent|caret|decoration|opacity|mix-blend|bg-blend|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|saturate|sepia|backdrop|filter|appearance)(?:-|$)/.test(token)
    || /^(?:underline|overline|line-through|no-underline|italic|not-italic|antialiased|subpixel-antialiased)$/.test(token)
}

/** Computed keys select their evaluated static name, rather than the identifier's spelling. */
const propertyName = (context: AnyContext, property: TSESTree.Property): PathStep => {
  if (!property.computed) return property.key.type === "Identifier" ? property.key.name : property.key.value
  const values = authoredStrings(context, property.key, new Set(), "variant")
  const [only] = values
  return values.length === 1 && only ? only.text : null
}

/** A binding selects its own object property; sibling declarations do not become its value. */
const bindingValues = (context: AnyContext, node: TSESTree.Identifier, seen = new Set<Node>()): Node[] => {
  const definition = variableOf(context, node)?.defs.find((entry): entry is VariableDefinition => entry.type === "Variable")
  if (!definition) return []
  const path = patternPath(definition.node.id, node.name)
  if (path === null) return []
  return path.reduce<(Node | null)[]>((values, key) => values.flatMap((value) => propertyValues(context, value, key, seen)), [definition.node.init]).filter(present)
}

/** Static object spreads retain the same published-prop obligations as ordinary JSX attributes. */
const propertyValues = (context: AnyContext, input: Node | null | undefined, key: PathStep, seen = new Set<Node>()): Node[] => {
  const node = unwrap(input)
  if (!node || seen.has(node)) return []
  seen.add(node)
  if (node.type === "Identifier") {
    return bindingValues(context, node, seen).flatMap((value) => propertyValues(context, value, key, seen))
  }
  if (node.type === "MemberExpression") {
    const member = memberName(node)
    return propertyValues(context, node.object, member, seen).flatMap((value) => propertyValues(context, value, key, seen))
  }
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap((branch) => propertyValues(context, branch, key, seen))
  if (node.type !== "ObjectExpression") return []
  return node.properties.flatMap((property): Node[] => {
    if (property.type === "SpreadElement") return propertyValues(context, property.argument, key, seen)
    return propertyName(context, property) === key ? [property.value] : []
  })
}

const propStrings = (context: AnyContext, entry: TSESTree.JSXAttribute | TSESTree.JSXSpreadAttribute, name: string, mode = "classes"): TypedString[] => {
  if (entry.type === "JSXSpreadAttribute") {
    const values = propertyValues(context, entry.argument, name)
    return values.length ? values.flatMap((value) => authoredStrings(context, value, new Set(), mode)) : typedPropertyStrings(context, entry.argument, name, mode)
  }
  return entry.name.name === name ? authoredStrings(context, attributeValue(entry), new Set(), mode) : []
}

/** Resolve authored style objects without treating unrelated object siblings or conditions as CSS. */
const stylePaint = (context: AnyContext, input: Node | null | undefined, seen = new Set<Node>()): Node[] => {
  const node = unwrap(input?.type === "JSXExpressionContainer" ? input.expression : input)
  if (!node || seen.has(node)) return []
  seen.add(node)
  if (node.type === "Identifier") {
    const values = bindingValues(context, node)
    return values.length ? values.flatMap((value) => stylePaint(context, value, seen))
      : typedClassStrings(context, node, "style-keys").filter((entry) => paintProperty(entry.text)).map((entry) => entry.node)
  }
  if (node.type === "MemberExpression") {
    const member = memberName(node)
    const values = propertyValues(context, node.object, member)
    return values.length ? values.flatMap((value) => stylePaint(context, value, seen))
      : typedClassStrings(context, node, "style-keys").filter((entry) => paintProperty(entry.text)).map((entry) => entry.node)
  }
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].flatMap((branch) => stylePaint(context, branch, seen))
  if (node.type === "LogicalExpression") return (node.operator === "&&" ? [node.right] : [node.left, node.right]).flatMap((branch) => stylePaint(context, branch, seen))
  if (node.type !== "ObjectExpression") return []
  return node.properties.flatMap((property): Node[] => {
    if (property.type === "SpreadElement") return stylePaint(context, property.argument, seen)
    return paintProperty(propertyName(context, property)) ? [property] : []
  })
}

/** App classes carry layout; Grammar owns surface paint. */
export const noAppSurfacePaint = defineRule({
  meta: {
    type: "problem",
    docs: { description: "App composition CSS is layout-only; Grammar paints surfaces." },
    schema: [],
    messages: { surface: "FE_GRAMMAR_LAYOUT_ONLY: app CSS paints or styles Grammar content. Keep composition CSS layout-only and use Grammar's published surfaces, typography and tone props." },
  },
  create(context) {
    const reported = new Set<Node>()
    const checkClassEntries = (entries: readonly TypedString[]): void => {
      for (const entry of entries) {
        if (!classTokens(entry.text).some(rawSurface) || reported.has(entry.node)) continue
        reported.add(entry.node)
        context.report({ node: entry.node, messageId: "surface" })
      }
    }
    const checkClasses = (value: Node | null | undefined): void => checkClassEntries(authoredStrings(context, value))
    const reportStyle = (nodes: readonly Node[]): void => {
      for (const node of nodes) {
        if (reported.has(node)) continue
        reported.add(node)
        context.report({ node, messageId: "surface" })
      }
    }
    const checkStyle = (value: Node | null | undefined): void => {
      reportStyle(stylePaint(context, value))
    }
    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (isOneOf(["className", "class", "classNames"], node.name.name)) checkClasses(node.value)
        if (node.name.name === "style") checkStyle(node.value)
      },
      JSXSpreadAttribute(node: TSESTree.JSXSpreadAttribute) {
        for (const name of ["className", "class", "classNames"]) checkClassEntries(propStrings(context, node, name))
        const values = propertyValues(context, node.argument, "style")
        if (values.length) values.forEach((value) => checkStyle(value))
        else reportStyle(typedPropertyStrings(context, node.argument, "style", "style-keys").filter((entry) => paintProperty(entry.text)).map((entry) => entry.node))
      },
      CallExpression(node: TSESTree.CallExpression) {
        if (node.callee.type === "Identifier" && CLASS_BUILDERS.has(node.callee.name)) checkClasses(node)
      },
      VariableDeclarator(node: TSESTree.VariableDeclarator) {
        if (/[Cc]lass/.test(node.id.type === "Identifier" ? node.id.name : "") || /(?:^|[/\\])classNames\.[cm]?[jt]sx?$/.test(context.filename)) checkClasses(node.init)
      },
      Property(node: TSESTree.Property) {
        if (isOneOf(["className", "class", "classNames"], propertyName(context, node))) checkClasses(node.value)
        if (propertyName(context, node) === "style") checkStyle(node.value)
      },
    }
  },
})

/** The surface laws ship at error in every composing source tree. */
export const rules = exemptFragmentRules({ "no-app-surface-paint": noAppSurfacePaint })

/** No app can lower or omit a surface law. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
