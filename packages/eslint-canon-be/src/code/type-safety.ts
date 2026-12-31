/** How a type is written: an object shape has a name. What a cast, `any` or `x!` hides is oxlint's to say. */
import type { TSESTree } from "@typescript-eslint/utils"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/**
 * `no-inline-object-type`: an object type has a name, in every position (a parameter, a return type, a field, a variable, a type argument), so a
 * second place can take it. The other right way, a type written where it is used, is not ours.
 *
 * It is said once, of the outermost type.
 *
 * WHAT IT LETS THROUGH: an empty `{}`; the filter of `Extract` and `Exclude`; a type of a vendor inside `declare module` or a `.d.ts` file; and the literal that a type alias names, which
 * is the form asked for.
 */

/** A type literal with no members means "no properties" -- a different smell with a different fix. */
const isEmptyTypeLiteral = (typeLiteral: TSESTree.TSTypeLiteral): boolean => !typeLiteral.members || typeLiteral.members.length === 0

/** A vendor's own declaration lives in a `.d.ts` file or inside `declare module` / `declare global` and cannot be named separately. */
const isAmbientContext = (filename: string, node: Node): boolean => {
  if (/\.d\.[cm]?ts$/i.test(filename)) return true
  let current: Node | undefined = node.parent
  while (current) {
    if (current.type === "TSModuleDeclaration" && (current.declare || current.kind === "global")) return true
    current = current.parent
  }
  return false
}

/** Single-argument utility type wrappers that preserve a top-level named alias shape definition. */
const ALIAS_SHAPE_WRAPPERS = new Set(["Readonly", "Partial", "Required"])

/**
 * True when `literal` is a top-level shape definition of a named `TSTypeAliasDeclaration`,
 * walking upward ONLY through parentheses, unions, intersections, or single-arg
 * `Readonly<...>` / `Partial<...>` / `Required<...>` wrappers directly into `TSTypeAliasDeclaration`.
 */
const isTopLevelTypeAliasShape = (literal: TSESTree.TSTypeLiteral): boolean => {
  let current: Node | undefined = literal.parent
  while (current) {
    if (current.type === "TSTypeAliasDeclaration") return true
    if (current.type === "TSUnionType" || current.type === "TSIntersectionType") {
      current = current.parent
      continue
    }
    if (current.type === "TSTypeParameterInstantiation" && current.params.length === 1) {
      const ref: Node | undefined = current.parent
      if (ref?.type === "TSTypeReference" && ref.typeName.type === "Identifier" && ALIAS_SHAPE_WRAPPERS.has(ref.typeName.name)) {
        current = ref.parent
        continue
      }
    }
    return false
  }
  return false
}

/** The `{ kind: "a" }` of `Extract<Union, { kind: "a" }>`: it picks a member of a union and describes no value. */
const isFilterOfUnion = (literal: TSESTree.TSTypeLiteral): boolean => {
  const owner = literal.parent.type === "TSTypeParameterInstantiation" ? literal.parent.parent : null
  return owner?.type === "TSTypeReference" && owner.typeName.type === "Identifier" && ["Extract", "Exclude"].includes(owner.typeName.name) && owner.typeArguments?.params[1] === literal
}

/** Whether a type around this one is reported already: naming the outer one names what is in it. */
const isInsideReported = (literal: TSESTree.TSTypeLiteral): boolean => {
  for (let node: Node | undefined = literal.parent; node; node = node.parent) {
    if (node.type === "TSTypeLiteral" && !isTopLevelTypeAliasShape(node)) return true
  }
  return false
}

/** Nodes whose `returnType` annotation is a function/method return type. */
const RETURN_TYPE_OWNERS = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "TSFunctionType",
  "TSDeclareFunction",
  "TSMethodSignature",
  "TSConstructSignatureDeclaration",
  "TSCallSignatureDeclaration",
])

/** Nodes that represent a parameter pattern carrying a type annotation. */
const PARAM_BINDING_NODES = new Set(["Identifier", "ObjectPattern", "ArrayPattern", "RestElement", "AssignmentPattern"])

/** Derive a clean position label for an inline object type literal. */
const positionOfTypeLiteral = (literal: TSESTree.TSTypeLiteral): string => {
  let sawTypeArg = false
  let current: Node | undefined = literal.parent
  while (current) {
    if (current.type === "TSTypeParameterInstantiation") {
      const owner = current.parent
      if (owner?.type === "CallExpression" || owner?.type === "NewExpression" || owner?.type === "TaggedTemplateExpression") {
        return "type argument"
      }
      sawTypeArg = true
    }
    if (current.type === "TSTypeAnnotation") {
      const owner = current.parent
      if (owner) {
        if (RETURN_TYPE_OWNERS.has(owner.type) && "returnType" in owner && owner.returnType === current) return "return type"
        if (owner.type === "TSPropertySignature") return "property signature"
        if (owner.type === "PropertyDefinition" || owner.type === "AccessorProperty" || owner.type === "TSAbstractPropertyDefinition") return "class property"
        if (PARAM_BINDING_NODES.has(owner.type)) {
          const grand = owner.parent
          if (grand?.type === "VariableDeclarator" && grand.id === owner) return "variable"
          if (grand?.type === "TSParameterProperty" || (grand && RETURN_TYPE_OWNERS.has(grand.type))) return "parameter"
          if (grand?.type === "AssignmentPattern" || grand?.type === "RestElement") {
            const greatGrand = grand.parent
            if (greatGrand?.type === "TSParameterProperty" || (greatGrand && RETURN_TYPE_OWNERS.has(greatGrand.type))) return "parameter"
          }
        }
      }
      return sawTypeArg ? "type argument" : "type annotation"
    }
    current = current.parent
  }
  return sawTypeArg ? "type argument" : "type annotation"
}

export const noInlineObjectType: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A TypeScript object type written inline takes a named type instead, in every position (contexts/code/be.md).",
    },
    schema: [],
    messages: {
      inlineObjectType:
        "This inline object type ({{position}}) cannot be referenced, imported or extended, so a second site retypes it and the two copies drift apart in silence the moment a third field arrives on only one of them. Give it a name in the module's `types/` and reference that name here instead.",
    },
  },
  create(context) {
    return {
      TSTypeLiteral(literal) {
        if (isEmptyTypeLiteral(literal)) return
        if (isAmbientContext(context.filename, literal)) return
        if (isTopLevelTypeAliasShape(literal) || isFilterOfUnion(literal) || isInsideReported(literal)) return
        context.report({
          node: literal,
          messageId: "inlineObjectType",
          data: { position: positionOfTypeLiteral(literal) },
        })
      },
    }
  },
}

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-inline-object-type": noInlineObjectType,
} satisfies Rules

/**
 * The level this law asks for: every rule at `error`, in every file, specs included.
 */
export const recommended: Recommended = {
  "starci-be/no-inline-object-type": "error",
}
