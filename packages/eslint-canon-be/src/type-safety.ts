/**
 * The rules that hold the type-safety law (catalog R72 `BE_TYPE_ESCAPE` and the type-shape rows).
 *
 * WHAT THE FACTORY BORROWS, SO THIS FILE DOES NOT REIMPLEMENT IT. `starciBeConfig` turns on, at `error`, in every file
 * of the repository and with no lane of exemption (a spec, a fixture and an e2e setup file get the same law):
 * `@typescript-eslint/consistent-type-assertions` with `assertionStyle: "never"` (no `x as T`, no `<T>x`, hence no
 * `as never`, no `as unknown as T`, no cast out of an `unknown` value; only `as const` stays),
 * `@typescript-eslint/no-non-null-assertion` (no `x!`) and `@typescript-eslint/no-explicit-any`. One obligation, one
 * rule: this canon writes no second copy of any of them, so the four house rules that once restated them
 * (`no-never-cast`, `no-non-null-assertion`, `no-double-cast`, `no-unguarded-unknown-cast`) are deleted.
 *
 * What is house-written is what the borrowed set does not cover: `Function` as a type and `eval` (R72), the inline
 * parameter type and the inline object type in every other position (TYPE-3), the const enum (TYPE-4) and the
 * handler return type (R75).
 *
 * TYPE-5 (the boolean-flag product) is NOT among them, and that absence was tested rather than assumed: a rule was
 * written, measured against the reference backend and withdrawn because both of its real firings were wrong. It stays
 * a reader's job, exactly as the law's own `Layer held` table says.
 */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "./lib/rule.ts"

/** A parameter property (`private readonly x: T`) wraps the parameter it declares. */
const unwrapParam = (param: TSESTree.Parameter): TSESTree.AssignmentPattern | TSESTree.BindingName | TSESTree.RestElement => (param.type === "TSParameterProperty" ? param.parameter : param)

// -- TYPE-3 ----------------------------------------------------------------------------------------

/** A destructured parameter's type is named, so a second caller can reference it. */
export const noInlineParamType: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "A destructured parameter takes a named type, not an inline literal." },
    schema: [],
    messages: {
      inline:
        "An inline object type on a destructured parameter cannot be referenced, imported or extended - so the second caller writes it again, and when a third field arrives only one of the two copies gets it. Move it to a named interface in the module's `types/`.",
    },
  },
  create(context) {
    const check = (params: TSESTree.Parameter[]): void => {
      for (const raw of params || []) {
        const param = unwrapParam(raw)
        if (param.type !== "ObjectPattern" || !param.typeAnnotation) continue
        const annotation = param.typeAnnotation.typeAnnotation
        if (annotation && annotation.type === "TSTypeLiteral") {
          context.report({ node: param.typeAnnotation, messageId: "inline" })
        }
      }
    }
    return {
      FunctionDeclaration(node) {
        check(node.params)
      },
      FunctionExpression(node) {
        check(node.params)
      },
      ArrowFunctionExpression(node) {
        check(node.params)
      },
    }
  },
}

// -- TYPE-3, extended (law 4) ------------------------------------------------------------------------

/**
 * `no-inline-param-type` holds only the destructured-parameter half of law 4: "a destructured
 * parameter's type has a name and a home a second caller can import from." The same sentence, read
 * without the word "destructured", covers every inline object type -- a positional parameter, a
 * property signature, a function return, a variable -- because the failure is identical in all four:
 * the shape cannot be referenced, imported or extended, so a second site retypes it and the two
 * copies drift apart in silence.
 *
 * Three things are deliberately left alone, and each is a different reason:
 *
 * - An EMPTY `{}` means "no properties", not "an unnamed shape". That is a different smell (the
 *   fix is a stricter type, not a name) and this rule does not touch it.
 * - A type literal inside a `declare module` / module augmentation describes a vendor's own shape.
 *   It cannot be pulled into a named type this repository owns without the two drifting the moment
 *   the vendor changes theirs, so the ambient lane is out of scope.
 * - A type literal that is already the right-hand side of a named type alias (`type Foo = { ... }`)
 *   IS the fix this rule asks for. Flagging it would make the rule unsatisfiable -- there would be no
 *   way to hold an object type by name that this rule accepted. A type literal declared elsewhere is
 *   still checked in the ordinary way; only the exact node a type alias names is exempt.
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
        "A TypeScript object type written inline takes a named type instead, in every position (TYPE-3, law 4).",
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
        if (isTopLevelTypeAliasShape(literal)) return
        context.report({
          node: literal,
          messageId: "inlineObjectType",
          data: { position: positionOfTypeLiteral(literal) },
        })
      },
    }
  },
}

// -- TYPE-4 ----------------------------------------------------------------------------------------

/** An enum keeps its runtime object. */
export const noConstEnum: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Enums are declared plain, never `const enum`." },
    schema: [],
    messages: {
      constEnum:
        "`const enum {{name}}` is inlined at compile time and has no runtime object: it cannot be iterated, cannot be reverse-mapped, and cannot cross the isolated-modules boundary this repository compiles under. It saves a few bytes and costs a family of things that simply do not work. Declare a plain `enum`.",
    },
  },
  create(context) {
    return {
      TSEnumDeclaration(node) {
        if (!node.const) return
        context.report({ node, messageId: "constEnum", data: { name: node.id.name } })
      },
    }
  },
}

// -- R72 -------------------------------------------------------------------------------------------

/** A global name (`Function`, `eval`) that no declaration of this file shadows. */
const isGlobalName = (context: Context, node: Node, name: string): boolean => {
  let scope: TSESLint.Scope.Scope | null = context.sourceCode.getScope(node)
  while (scope) {
    const variable = scope.set.get(name)
    if (variable) return variable.defs.length === 0
    scope = scope.upper
  }
  return true
}

/** `Function` as a type, `eval` and `new Function` run or accept code the compiler cannot see. */
export const noFunctionOrEval: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "No `Function` type, no `eval`, no `new Function` (the type escapes the borrowed assertion rules do not cover)." },
    schema: [],
    messages: {
      functionType:
        "The `Function` type accepts any callable and returns `any`, so the compiler stops checking every call through it. Write the signature: `(input: Input) => Result`.",
      evaluated:
        "`{{name}}` builds code from a string, which the compiler cannot type and a reader cannot follow. Call a real function, or map a key to a function in a typed record.",
    },
  },
  create(context) {
    return {
      TSTypeReference(node) {
        if (node.typeName.type === "Identifier" && node.typeName.name === "Function" && isGlobalName(context, node, "Function")) {
          context.report({ node, messageId: "functionType" })
        }
      },
      CallExpression(node) {
        const callee = node.callee
        if (callee.type !== "Identifier" || (callee.name !== "eval" && callee.name !== "Function")) return
        if (isGlobalName(context, node, callee.name)) context.report({ node, messageId: "evaluated", data: { name: callee.name } })
      },
      NewExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "Function" && isGlobalName(context, node, "Function")) {
          context.report({ node, messageId: "evaluated", data: { name: "new Function" } })
        }
      },
    }
  },
}

// -- R75 -------------------------------------------------------------------------------------------

const HANDLER_DECORATORS = new Set<string | null>(["Query", "Mutation", "Subscription", "ResolveField", "Get", "Post", "Put", "Patch", "Delete", "MessagePattern", "EventPattern", "Cron", "Interval"])
const SURFACE_CLASS_DECORATORS = new Set<string | null>(["Injectable", "Resolver", "Controller"])

/** The decorators a node carries, or none when it carries no such list. */
const decoratorsOf = (node: Node | undefined): TSESTree.Decorator[] => (node && "decorators" in node ? node.decorators ?? [] : [])

const decoratorIdentifier = (decorator: TSESTree.Decorator | undefined): string | null => {
  const expression = decorator?.expression
  if (!expression) return null
  if (expression.type === "Identifier") return expression.name
  if (expression.type === "CallExpression" && expression.callee.type === "Identifier") return expression.callee.name
  return null
}

/** A method that a caller or the framework reaches states what it returns. */
export const explicitHandlerReturnType: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Handlers and public methods of an Injectable, Resolver or Controller declare a return type." },
    schema: [],
    messages: {
      handler:
        "This handler declares no return type, so the transport contract is whatever the body happens to return today and a change of the body silently changes the wire. Declare the return type (`Promise<Type>`).",
      publicMethod:
        "This public method declares no return type, so its callers depend on an inferred shape that changes with the body. Declare the return type.",
    },
  },
  create(context) {
    return {
      MethodDefinition(node) {
        if (node.kind !== "method" || node.static || !node.value.body || node.value.returnType) return
        if (node.computed || node.key.type !== "Identifier") return
        const isHandler = (node.decorators ?? []).some((decorator) => HANDLER_DECORATORS.has(decoratorIdentifier(decorator)))
        if (isHandler) {
          context.report({ node: node.key, messageId: "handler" })
          return
        }
        if (node.accessibility === "private" || node.accessibility === "protected" || node.override) return
        const klass = node.parent?.parent
        if (!klass || klass.type !== "ClassDeclaration") return
        const exported = klass.parent?.type === "ExportNamedDeclaration" || klass.parent?.type === "ExportDefaultDeclaration"
        const decorators = [...(klass.decorators ?? []), ...decoratorsOf(klass.parent)].map(decoratorIdentifier)
        if (!exported || !decorators.some((name) => SURFACE_CLASS_DECORATORS.has(name))) return
        context.report({ node: node.key, messageId: "publicMethod" })
      },
    }
  },
}

// -- TYPE-5 (rule 6) -- ATTEMPTED, NOT SHIPPED ------------------------------------------------------
//
// A rule was written here: two-or-more `is`/`has`-prefixed booleans sharing a type literal with a
// field that is optional and not itself boolean. It was measured against the reference backend
// before shipping, per this canon's own standard -- and both of its two real firings were wrong.
// They were a search-result item and a seed item, each with independent `is*` flags beside an
// unrelated optional field: both genuinely independent facts about one entity, not a product of states -- the
// exact "transport type" and "independent booleans" exceptions `type-safety.md` already names. A
// rule reporting a defect on 2 of its 2 real firings is not a rule with debt to burn down; it is
// wrong, and shipping it at any level would teach a reader to distrust the machine rather than the
// code. TYPE-5 stays `documented`, exactly as the law's own `Layer held` table already says: seeing
// past a transport DTO to whether its flags are truly one situation needs the meaning of the code,
// which is a reader's job, not a decidable question of syntax.

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-function-or-eval": noFunctionOrEval,
  "no-inline-param-type": noInlineParamType,
  "no-inline-object-type": noInlineObjectType,
  "no-const-enum": noConstEnum,
  "explicit-handler-return-type": explicitHandlerReturnType,
} satisfies Rules

/**
 * The level this law asks for: every rule at `error`, in every file, specs included.
 *
 * The borrowed type-escape rules (`consistent-type-assertions` never, `no-non-null-assertion`, `no-explicit-any`)
 * are added by the factory (`lib/config.mjs`), not listed here. The array spelling rule stays with this law.
 */
export const recommended: Recommended = {
  "starci-be/no-function-or-eval": "error",
  "starci-be/no-inline-param-type": "error",
  "starci-be/no-inline-object-type": "error",
  "starci-be/no-const-enum": "error",
  "starci-be/explicit-handler-return-type": "error",
}
