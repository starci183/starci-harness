/**
 * `locale-header-belongs-to-the-link`: a request declares its language in `Accept-Language`, written by the locale link of the API clients
 * (`links/locale.ts`), and the file that builds the link that reaches the network attaches it. The other right way, the header where the request is made,
 * is not ours: one hook then answers in the reader's language and the rest in the server's own.
 *
 * WHAT IT LETS THROUGH: a link that writes a wrong value, and a file below `links/`, which is one link and no chain.
 */

import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { isNode } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { defineRule, type AnyContext, type Node, type Recommended, type Rules, type SourceCode } from "../lib/rule.ts"
import { fileOf, isApiLayer, stem } from "../lib/scope.ts"

/**
 * The name of the file when it sits directly in a `links/` folder of the API layer, else null.
 *
 * NO SLOT NAMES A LINK. The clients slots (`fe.transport.client`, `fe.package.api.client`) own their whole folder, so the API
 * layer decides WHERE a link may be and the folder called `links` is the one fact left to the rule; the manifest would
 * carry it as a role (`locale-link: links/locale.ts`) and this function would ask for that role instead.
 */
const linkFileName = (context: AnyContext): string | null => {
  if (!isApiLayer(context)) return null
  const parts = hfsOf(context).relative(fileOf(context)).split("/")
  return parts.at(-2) === "links" ? parts.at(-1) ?? null : null
}

/** Whether this is the one file that writes the header: the `locale` link. */
const isLocaleLinkFile = (context: AnyContext): boolean => {
  const name = linkFileName(context)
  return name !== null && stem(name) === "locale"
}

/** The header a request declares its language in; HTTP header names are case-insensitive. */
export const LOCALE_HEADER = "Accept-Language"

/** Callee names that construct the terminal link - the one that actually reaches the network. */
const TERMINAL_LINK_CALLEES = new Set(["createHttpLink", "HttpLink", "createUploadLink", "BatchHttpLink"])

/** Callee names that attach the reader's locale to an operation. */
const LOCALE_LINK_CALLEES = new Set(["createAttachLocaleLink", "createLocaleLink"])

/** The callee name of a call or `new` expression, when it has a plain one. */
const calleeName = (node: TSESTree.CallExpression | TSESTree.NewExpression): string | null => {
  const callee = node.callee
  if (!callee) return null
  if (callee.type === "Identifier") return callee.name
  if (callee.type === "MemberExpression" && callee.property && callee.property.type === "Identifier") {
    return callee.property.name
  }
  return null
}

/** Literal and expression-free template spellings identify the same header. */
const stringOf = (node: Node | null | undefined): string | null => {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return firstQuasi(node).value.cooked
  return null
}

/** The first quasi of a template literal: every template has one, so its absence stops the run as reading it always has. */
const firstQuasi = (node: TSESTree.TemplateLiteral): TSESTree.TemplateElement => {
  const [first] = node.quasis
  if (first === undefined) throw new TypeError("a template literal without a quasi")
  return first
}

/** Every static property spelling, without treating a computed variable as its identifier's name. */
const keyOf = (node: TSESTree.MemberExpression): string | null =>
  node.property.type === "Identifier" && !node.computed ? node.property.name : stringOf(node.property)

/** Every string-ish key a property can carry, so `"Accept-Language"` and `["Accept-Language"]` read the same. */
const propertyKeyOf = (property: TSESTree.Property): string | null => {
  if (!property || property.type !== "Property") return null
  const key = property.key
  if (!key) return null
  if (key.type === "Identifier" && !property.computed) return key.name
  return stringOf(key)
}

/** Resolve a receiver's binding, so an unrelated local `Headers` or `set` method stays unrelated. */
const variableOf = (node: TSESTree.Identifier, sourceCode: SourceCode): TSESLint.Scope.Variable | null => {
  for (let scope: TSESLint.Scope.Scope | null = sourceCode.getScope(node); scope; scope = scope.upper) {
    const variable = scope.set.get(node.name)
    if (variable) return variable
  }
  return null
}

/** Global browser constructors and globals may be qualified, but cannot be shadowed. */
const isNativeName = (node: Node | null | undefined, name: string, sourceCode: SourceCode): boolean => {
  if (node?.type === "Identifier") return node.name === name && !variableOf(node, sourceCode)?.defs.length
  return node?.type === "MemberExpression" && keyOf(node) === name &&
    ["globalThis", "window"].some((global) => isNativeName(node.object, global, sourceCode))
}

/** Syntax establishes native Headers values and stable aliases; unknown or reassigned receivers are left alone. */
/** The type a node is annotated with (`x: Headers`, `x as Headers`): the inside of a `: T` annotation, else the node's own `typeAnnotation`. */
const annotationOf = (node: Node): Node | undefined => {
  const outer: unknown = Reflect.get(node, "typeAnnotation")
  if (!isNode(outer)) return undefined
  const inner: unknown = Reflect.get(outer, "typeAnnotation")
  return isNode(inner) ? inner : outer
}

const isNativeInstance = (node: Node | null | undefined, name: string, sourceCode: SourceCode, seen = new Set<Node>()): boolean => {
  if (!node || seen.has(node)) return false
  seen.add(node)
  const annotation = annotationOf(node)
  if (annotation?.type === "TSTypeReference" && isNativeName(annotation.typeName, name, sourceCode)) return true
  if (node.type === "TSAsExpression" || node.type === "TSNonNullExpression" || node.type === "ChainExpression") return isNativeInstance(node.expression, name, sourceCode, seen)
  if (node.type === "NewExpression") return isNativeName(node.callee, name, sourceCode)
  if (name === "Headers" && node.type === "MemberExpression" && keyOf(node) === "headers") {
    return ["Request", "Response"].some((owner) => isNativeInstance(node.object, owner, sourceCode, new Set(seen)))
  }
  if (node.type !== "Identifier") return false
  const variable = variableOf(node, sourceCode)
  if (variable?.references.some((reference) => reference.isWrite() && !reference.init)) return false
  return (variable?.identifiers ?? []).some((identifier) => isNativeInstance(identifier, name, sourceCode, seen)) ||
    (variable?.defs ?? []).some((definition) => definition.type === "Variable" && isNativeInstance(definition.node.init, name, sourceCode, seen))
}

/** The header-writing methods of `Headers`. */
const HEADER_WRITES: readonly (string | null)[] = ["set", "append"]

export const rules: Rules = {
  "locale-header-belongs-to-the-link": defineRule({
    meta: {
      type: "problem",
      docs: {
        description:
          "The locale header is written by the locale link and nowhere else, and every chain that reaches the network attaches that link.",
      },
      schema: [],
      messages: {
        elsewhere:
          "Only the locale link may write `Accept-Language`. Setting it here is a second answer to which language this request is in, and the two diverge the first time one of them is updated - usually leaving a single hook correct and the rest of the surface on the server's default. Let the transport attach it.",
        missing:
          "This builds the link that reaches the network and attaches no locale link, so every answer comes in the server's own language. Add `createAttachLocaleLink()` to the chain, for a signed-out reader too.",
      },
    },
    create(context) {
      const ownsLocale = isLocaleLinkFile(context)
      const sourceCode = context.sourceCode
      const checkHeader = (node: Node, key: string | null): void => {
        const header = key?.toLowerCase()
        if (header === LOCALE_HEADER.toLowerCase() && !ownsLocale) context.report({ node, messageId: "elsewhere" })
      }
      const isLink = linkFileName(context) !== null
      let terminal: Node | null = null
      let attachesLocale = false
      const note = (node: TSESTree.CallExpression | TSESTree.NewExpression): void => {
        const name = calleeName(node)
        if (name !== null && TERMINAL_LINK_CALLEES.has(name)) terminal ??= node
        if (name !== null && LOCALE_LINK_CALLEES.has(name)) attachesLocale = true
      }
      return {
        "Program:exit"() {
          if (terminal !== null && !attachesLocale && !isLink) context.report({ node: terminal, messageId: "missing" })
        },
        Property(node: TSESTree.Property) {
          checkHeader(node, propertyKeyOf(node))
        },
        AssignmentExpression(node: TSESTree.AssignmentExpression) {
          if (node.left.type === "MemberExpression") checkHeader(node, keyOf(node.left))
        },
        NewExpression(node: TSESTree.NewExpression) {
          note(node)
          const initial = node.arguments[0]
          if (!isNativeName(node.callee, "Headers", sourceCode) || initial?.type !== "ArrayExpression") return
          for (const entry of initial.elements) {
            if (entry?.type === "ArrayExpression") checkHeader(entry, stringOf(entry.elements[0]))
          }
        },
        CallExpression(node: TSESTree.CallExpression) {
          note(node)
          const callee = node.callee
          if (callee.type === "MemberExpression" && HEADER_WRITES.includes(keyOf(callee)) && isNativeInstance(callee.object, "Headers", sourceCode)) {
            checkHeader(node, stringOf(node.arguments[0]))
          }
        },
      }
    },
  }),
}

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
