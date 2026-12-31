/** Rules for named React props, ordinary children, and local visual ownership. */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Node, type Rules, type Recommended } from "../lib/rule.ts"
import { isComponentFile, isProductSource } from "../lib/scope.ts"

/** Reject anonymous object types on named component parameters. */
export const noInlineParameterType = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "A parameter uses a named props type, not an inline object shape." },
    schema: [],
    messages: { inline: "Name this parameter type in the module so the component API can be reused." },
  },
  create(context) {
    const check = (node: TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | TSESTree.FunctionDeclaration): void => {
      for (const param of node.params || []) {
        const annotation = "typeAnnotation" in param ? param.typeAnnotation : undefined
        const type = annotation?.typeAnnotation
        if (type?.type === "TSTypeLiteral" || type?.type === "TSIntersectionType" && type.types.some((item) => item.type === "TSTypeLiteral")) {
          context.report({ node: annotation || param, messageId: "inline" })
        }
      }
    }
    return { ArrowFunctionExpression: check, FunctionExpression: check, FunctionDeclaration: check }
  },
})

const isExported = (node: Node): boolean => node.parent?.type === "ExportNamedDeclaration" || node.parent?.parent?.type === "ExportNamedDeclaration"
const containsJsx = (node: unknown, seen: Set<unknown> = new Set()): boolean => {
  if (!node || typeof node !== "object" || seen.has(node)) return false
  seen.add(node)
  if ("type" in node && (node.type === "JSXElement" || node.type === "JSXFragment")) return true
  return Object.entries(node).some(([key, value]) => key !== "parent" && (Array.isArray(value) ? value.some((item) => containsJsx(item, seen)) : containsJsx(value, seen)))
}
const componentNameOf = (node: TSESTree.VariableDeclarator): string | null => {
  if (node.type !== "VariableDeclarator" || node.id?.type !== "Identifier" || !/^[A-Z]/.test(node.id.name) || !isExported(node)) return null
  return node.id.name
}

/** Require exported React components to take no parameter, or one named props parameter. */
export const publicComponentSignature = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Exported React components take no parameter, or one parameter named props with a matching XProps type (XBase may also take XBaseProps)." },
    schema: [],
    messages: {
      parameter: "Exported component {{name}} must be an arrow const with no parameter, or exactly one parameter named props.",
      type: "Exported component {{name}} must type props as {{expected}}.",
    },
  },
  create(context) {
    const check = (name: string | null, fn: TSESTree.ArrowFunctionExpression | null | undefined): void => {
      if (!name || !fn) return
      const params = fn.params || []
      if (params.length === 0) return
      const [param] = params
      if (params.length !== 1 || param?.type !== "Identifier" || param.name !== "props") {
        context.report({ node: fn, messageId: "parameter", data: { name } })
        return
      }
      const type = param.typeAnnotation?.typeAnnotation
      // XBase pairs with XBaseProps so the connected X keeps XProps for itself; XProps stays accepted for
      // existing twins.
      const expected = name.endsWith("Base") ? [`${name}Props`, `${name.slice(0, -4)}Props`] : [`${name}Props`]
      const actual = type?.type === "TSTypeReference" && type.typeName?.type === "Identifier" ? type.typeName.name : null
      if (!actual || !expected.includes(actual)) context.report({ node: param, messageId: "type", data: { name, expected: expected.join(" or ") } })
    }
    if (!isComponentFile(context)) return {}
    return {
      VariableDeclarator(node) {
        const name = componentNameOf(node)
        if (name && node.init?.type === "ArrowFunctionExpression" && containsJsx(node.init)) check(name, node.init)
      },
      FunctionDeclaration(node) {
        if (!isExported(node) || !containsJsx(node)) return
        context.report({ node, messageId: "parameter", data: { name: node.id?.name || "component" } })
      },
    }
  },
})

/** A local type declaration: an interface or a type alias. */
type LocalTypeDeclaration = TSESTree.TSInterfaceDeclaration | TSESTree.TSTypeAliasDeclaration

/**
 * A props type as the walker meets it: a type node, or the reference an interface's `extends` clause spells, which reports
 * on that clause.
 */
type PropsType = TSESTree.TypeNode | HeritageReference

/** The reference an interface heritage clause spells. */
interface HeritageReference {
  readonly type: "TSTypeReference"
  readonly typeName: TSESTree.Identifier
  readonly typeArguments: TSESTree.TSTypeParameterInstantiation | undefined
  readonly heritage: TSESTree.TSInterfaceHeritage
}

/** The node a finding on a props type is reported on. */
const reportedNode = (type: PropsType): Node => ("heritage" in type ? type.heritage : type)

const localTypeDeclaration = (program: TSESTree.Program, name: string): LocalTypeDeclaration | null => {
  for (const statement of program.body) {
    const declaration = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement
    if ((declaration?.type === "TSInterfaceDeclaration" || declaration?.type === "TSTypeAliasDeclaration") && declaration.id.name === name) return declaration
  }
  return null
}

/** The type the first parameter of a function declares, or null. */
/** A function that renders: an arrow, an expression or a declaration. */
type Renderer = TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression | TSESTree.FunctionDeclaration

const firstParameterType = (fn: Renderer): TSESTree.TypeNode | null => {
  const param = fn.params[0]
  const annotated = param?.type === "AssignmentPattern" ? param.left : param
  return annotated !== undefined && "typeAnnotation" in annotated ? annotated.typeAnnotation?.typeAnnotation ?? null : null
}

/** The exported functions of a file that render (contain JSX): a component, whatever it is called. */
const exportedRenderers = (program: TSESTree.Program): Renderer[] => program.body.flatMap((statement): Renderer[] => {
  const declaration = statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration" ? statement.declaration : null
  if (!declaration) return []
  const functions = declaration.type === "VariableDeclaration"
    ? declaration.declarations.map((item) => item.init).filter((init): init is TSESTree.ArrowFunctionExpression | TSESTree.FunctionExpression => init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression")
    : declaration.type === "FunctionDeclaration" || declaration.type === "ArrowFunctionExpression" || declaration.type === "FunctionExpression" ? [declaration] : []
  return functions.filter((fn) => fn.params.length === 1 && containsJsx(fn.body))
})

/** Props are readonly all the way down: every field, index signature, nested object and collection (contexts/code/fe.md). */
export const propsFieldsReadonly = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Every field of a component's props type, nested objects and collections included, is readonly." },
    schema: [],
    messages: {
      field: "Props field `{{name}}` is not readonly. A component reads its props and never writes them: mark it `readonly` so a write is a type error.",
      index: "This props index signature is not readonly. Mark it `readonly [key: ...]` so no entry can be written through props.",
      collection: "This props collection is mutable. Write `readonly T[]`, `readonly [A, B]` or `ReadonlyArray<T>` so the component cannot change what it was given.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const sourceCode = context.sourceCode
    return {
      "Program:exit"(program) {
        const seen = new Set<unknown>()
        /** Checks one type: object members, collections and the local declarations it names. */
        const checkType = (type: PropsType | null | undefined): void => {
          if (!type || seen.has(type)) return
          seen.add(type)
          if (type.type === "TSTypeOperator" && type.operator === "readonly") {
            checkElements(type.typeAnnotation)
            return
          }
          if (type.type === "TSArrayType" || type.type === "TSTupleType") {
            context.report({ node: type, messageId: "collection" })
            checkElements(type)
            return
          }
          if (type.type === "TSUnionType" || type.type === "TSIntersectionType") {
            for (const part of type.types) checkType(part)
            return
          }
          if (type.type === "TSTypeLiteral") {
            checkMembers(type.members)
            return
          }
          if (type.type !== "TSTypeReference" || type.typeName.type !== "Identifier") return
          const name = type.typeName.name
          const args = type.typeArguments?.params ?? []
          // `Readonly<T>` makes the top level readonly; what T nests is still judged
          if (name === "Readonly" && args.length === 1 && !isShadowed(type.typeName)) {
            checkNested(args[0])
            return
          }
          if (name === "Array" && !isShadowed(type.typeName)) context.report({ node: reportedNode(type), messageId: "collection" })
          if ((name === "Array" || name === "ReadonlyArray") && !isShadowed(type.typeName)) {
            for (const arg of args) checkType(arg)
            return
          }
          const declaration = localTypeDeclaration(program, name)
          if (!declaration || seen.has(declaration)) return
          seen.add(declaration)
          if (declaration.type === "TSTypeAliasDeclaration") checkType(declaration.typeAnnotation)
          else {
            checkMembers(declaration.body.body)
            for (const heritage of declaration.extends ?? []) {
              if (heritage.expression.type === "Identifier") checkType({ type: "TSTypeReference", typeName: heritage.expression, typeArguments: heritage.typeArguments, heritage })
            }
          }
        }
        /** The element types of a collection, judged like any other props type. */
        const checkElements = (collection: TSESTree.TypeNode | undefined): void => {
          if (collection?.type === "TSArrayType") checkType(collection.elementType)
          else if (collection?.type === "TSTupleType") for (const element of collection.elementTypes) checkType(element.type === "TSNamedTupleMember" ? element.elementType : element)
          else checkType(collection)
        }
        /** A `Readonly<T>` argument: its own fields are readonly, its nested values are judged. */
        const checkNested = (type: TSESTree.TypeNode | undefined): void => {
          if (type?.type === "TSTypeLiteral") for (const member of type.members) checkType("typeAnnotation" in member ? member.typeAnnotation?.typeAnnotation : undefined)
          else checkType(type)
        }
        const checkMembers = (members: readonly TSESTree.TypeElement[]): void => {
          for (const member of members) {
            if (member.type === "TSPropertySignature") {
              if (!member.readonly) context.report({ node: member, messageId: "field", data: { name: sourceCode.getText(member.key) } })
              checkType(member.typeAnnotation?.typeAnnotation)
            } else if (member.type === "TSIndexSignature") {
              if (!member.readonly) context.report({ node: member, messageId: "index" })
              checkType(member.typeAnnotation?.typeAnnotation)
            }
          }
        }
        /** True when a built-in name is redeclared in this file, so it is not the built-in. */
        const isShadowed = (identifier: TSESTree.Identifier): boolean => localTypeDeclaration(program, identifier.name) !== null
        for (const fn of exportedRenderers(program)) checkType(firstParameterType(fn))
      },
    }
  },
})

export const rules: Rules = {
  "no-inline-parameter-type": noInlineParameterType,
  "props-fields-readonly": propsFieldsReadonly,
  "public-component-signature": publicComponentSignature,
}

/** All rules in this law are mechanical errors once adopted. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
