/**
 * The rules that hold `type-safety.md`.
 *
 * FOUR RULES, ONE IDEA: the compiler is told the truth or it is not told at all. The double cast, the
 * plain assertion, the non-null assertion and `any` are the four spellings of "trust me". They live
 * here rather than in a repository's own `eslint.config.mjs` because a repository carries no rule of
 * its own: a rule that exists only in one repository's config is a rule the next repository forgets.
 * The array spelling is a formatting question and stays with the formatter.
 *
 * THE EXEMPTION IS A SPEC, and it has to be. Proving a closed API refuses bad input means building
 * bad input, and there is no way to construct a value the types forbid without telling the compiler
 * to forget them. A judgement-based exemption would be argued at every call site; a spec is decided
 * once, by its name.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Node, type Rules, type Recommended } from "./lib/rule.ts"
import { isProductSource } from "./lib/scope.ts"

/** True when a type node is the `unknown` keyword. */
const isUnknown = (node: Node | null | undefined): boolean => Boolean(node) && node?.type === "TSUnknownKeyword"

// -- TYPE-SAFETY-1 ---------------------------------------------------------------------------------

/** A cast through `unknown` erases what the compiler knew, at the seam where it mattered. */
export const noDoubleCast = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No cast through `unknown`; it turns checking off at the boundary." },
    schema: [],
    messages: {
      double:
        "Casting through `unknown` tells the compiler to forget everything it knew about this value, because the two types have nothing in common. That is not a narrowing - a narrowing is a claim the compiler can still partly check - it is an erasure, and the seam it erases is the one worth checking: where a value crosses from outside the program to inside it. Narrow from `unknown` with a check the compiler can follow, or fix the shape.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      TSAsExpression(node) {
        // The outer cast of a `x as unknown as T` pair: its operand is itself a cast to `unknown`.
        const inner = node.expression
        if (!inner || inner.type !== "TSAsExpression") return
        if (!isUnknown(inner.typeAnnotation)) return
        context.report({ node, messageId: "double" })
      },
    }
  },
})

// -- TYPE-SAFETY-2 ---------------------------------------------------------------------------------

/** True for `as const`, the one assertion that narrows without claiming anything. */
const isConstAssertion = (type: TSESTree.TypeNode): boolean => type.type === "TSTypeReference" && type.typeName.type === "Identifier" && type.typeName.name === "const"

/**
 * A type assertion is a claim the compiler cannot check, made at the place it was going to check.
 *
 * WHAT IS LEFT ALLOWED. `as const` (it narrows), `as unknown` (it widens, and everything is assignable
 * to it), and `satisfies` (it checks). The cast through `unknown` to a real type is refused by
 * `no-double-cast`, so this rule leaves the outer half of that pair to it and reports each once.
 */
export const noTypeAssertion = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No `as T` or `<T>x`; narrow with a check, a guard or a parser." },
    schema: [],
    messages: {
      assertion:
        "`as {{type}}` tells the compiler to believe something it could not verify. When the claim is wrong the type system keeps saying it is right and the failure moves to a reader. Narrow with a check the compiler can follow (a type guard, `in`, a discriminant), parse the value where it enters, or use `satisfies` when the goal is only to check a literal.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const source = context.sourceCode
    const report = (node: TSESTree.TSAsExpression | TSESTree.TSTypeAssertion): void =>
      context.report({ node, messageId: "assertion", data: { type: source.getText(node.typeAnnotation) } })
    return {
      TSAsExpression(node) {
        if (isConstAssertion(node.typeAnnotation) || isUnknown(node.typeAnnotation)) return
        const inner = node.expression
        if (inner && inner.type === "TSAsExpression" && isUnknown(inner.typeAnnotation)) return
        report(node)
      },
      TSTypeAssertion(node) {
        if (isConstAssertion(node.typeAnnotation)) return
        report(node)
      },
    }
  },
})

// -- TYPE-SAFETY-3 ---------------------------------------------------------------------------------

/** `x!` says a value is present without proving it. */
export const noNonNullAssertion = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No non-null assertion (`x!`); prove the value is there." },
    schema: [],
    messages: {
      bang:
        "`!` asserts the value is not null or undefined and proves nothing: the day it is one, the failure is a TypeError in a reader's browser rather than a branch in the code. Handle the absent case (`if`, `??`, an early return) or make the type say it cannot be absent.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return { TSNonNullExpression: (node) => context.report({ node, messageId: "bang" }) }
  },
})

// -- TYPE-SAFETY-4 ---------------------------------------------------------------------------------

/** `any` switches checking off for everything it touches. */
export const noExplicitAny = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No `any`; use a real type or `unknown` and narrow." },
    schema: [],
    messages: {
      any:
        "`any` turns type checking off for this value and everything derived from it, silently. Use the real type, a generic, or `unknown` and narrow it where it is used.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return { TSAnyKeyword: (node) => context.report({ node, messageId: "any" }) }
  },
})

// -- TYPE-SAFETY-5 ---------------------------------------------------------------------------------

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
 * walking upward ONLY through unions, intersections, or single-arg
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

/** An inline object type cannot be referenced, imported or extended; give it a name. */
export const noInlineObjectType = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "A TypeScript object type written inline takes a named type instead, in every position.",
    },
    schema: [],
    messages: {
      inlineObjectType:
        "This inline object type ({{position}}) cannot be referenced, imported or extended, so a second site retypes it and the two copies drift apart in silence. Give it a named `interface` or top-level `type` alias and reference that name here instead.",
    },
  },
  create(context) {
    return {
      TSTypeLiteral(literal) {
        if (isEmptyTypeLiteral(literal)) return
        if (isAmbientContext(context.filename, literal)) return
        if (isTopLevelTypeAliasShape(literal)) return
        context.report({
          node: literal,
          messageId: "inlineObjectType",
          data: { position: positionOfTypeLiteral(literal) },
        })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Rules = {
  "no-double-cast": noDoubleCast,
  "no-type-assertion": noTypeAssertion,
  "no-non-null-assertion": noNonNullAssertion,
  "no-explicit-any": noExplicitAny,
  "no-inline-object-type": noInlineObjectType,
}

/**
 * The level this law asks for, as the plugin's own opinion.
 *
 * Exact - it matches one syntactic shape - but a repository adopting it with history should expect
 * each report to be real work: a double cast is usually load-bearing by the time anybody notices,
 * and removing one means giving the value a shape it did not have.
 *
 * `any` and the array spelling are NOT published here. They belong to the TypeScript plugin's own
 * rules, which a consuming repository already has: `@typescript-eslint/no-explicit-any` and
 * `@typescript-eslint/array-type` with the generic default.
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
