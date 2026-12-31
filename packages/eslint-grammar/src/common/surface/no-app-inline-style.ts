/**
 * Discipline 5 (A06-02): no inline `style`, no imperative DOM style mutation, and no raw colour
 * literals in application TypeScript/TSX — active EVERYWHERE, including inside `<Fragment>`.
 *
 * Position, colour, and sizing belong to Grammar components or colocated `*.fragment.css` sheets.
 * Dynamic state (such as demo reel steps) passes through Grammar props or `data-*` attributes that
 * `*.fragment.css` reads — never through JSX `style={...}`, `el.style.*`, `el.style.setProperty`,
 * or raw colour literals (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)`, `rgba(...)`, `oklch(...)`,
 * or Tailwind arbitrary hex utilities such as `text-[#0d0d0d]`).
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { isContentFile } from "../../shared/scope.ts"
import { defineRule, type Node } from "../../shared/rule.ts"
import type { Rule as EslintRule } from "eslint"
import { eslintRules } from "../../shared/eslint-boundary.ts"
import { defineFamilyRules } from "../../lib/rule-contract.ts"

/** Tailwind arbitrary hex utility such as `text-[#0d0d0d]` or `bg-[#fff]` (Scenario 8 trap). */
const TAILWIND_ARBITRARY_HEX =
  /\b(?:text|bg|border|border-[xytrblse]|ring|ring-offset|outline|from|to|via|fill|stroke|shadow|decoration|accent|caret|divide|placeholder)-\[[^\]]*#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])[^\]]*\]/

/** A hex colour literal: 3, 4, 6 or 8 hex digits, not part of a word, entity, or URL path. */
const HEX_COLOR = /(?<![\w&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/

/** Functional CSS colour notation (`rgb(`, `rgba(`, `oklch(`, `hsl(`, etc.), including template prefixes. */
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i

/** JSX attributes whose string values are URL fragments, element IDs, or ARIA references — never colours. */
const NON_COLOR_ATTRS = new Set([
  "href",
  "id",
  "htmlFor",
  "to",
  "name",
  "aria-controls",
  "aria-labelledby",
  "aria-describedby",
])

/** Unwrap TypeScript type assertions, non-null assertions, and optional chain wrappers. */
const unwrap = (node: TSESTree.Node): TSESTree.Node => {
  let current: TSESTree.Node = node
  for (;;) {
    if (
      current.type === "TSNonNullExpression" ||
      current.type === "TSAsExpression" ||
      current.type === "TSTypeAssertion" ||
      current.type === "TSSatisfiesExpression" ||
      current.type === "ChainExpression"
    ) {
      current = current.expression
      continue
    }
    return current
  }
}

/** Static property name of a member expression (`a.b` or `a["b"]`), else null. */
const staticMemberName = (member: TSESTree.MemberExpression): string | null => {
  if (!member.computed && member.property.type === "Identifier") return member.property.name
  if (member.computed && member.property.type === "Literal" && typeof member.property.value === "string") {
    return member.property.value
  }
  return null
}

/** Static string of a literal or an expression-free template literal, else null. */
const staticString = (node: TSESTree.Node | null | undefined): string | null => {
  if (!node) return null
  const inner = unwrap(node)
  if (inner.type === "Literal" && typeof inner.value === "string") return inner.value
  if (inner.type === "TemplateLiteral" && inner.expressions.length === 0) {
    return inner.quasis[0]?.value.cooked ?? inner.quasis[0]?.value.raw ?? ""
  }
  return null
}

/** True when `node` evaluates to `<target>.style` (or `<target>["style"]`). */
const isStyleMember = (node: TSESTree.Node): boolean => {
  const inner = unwrap(node)
  return inner.type === "MemberExpression" && staticMemberName(inner) === "style"
}

/** True when `node` sits directly inside a JSX attribute whose value is an ID, fragment, or link. */
const isNonColorAttributeValue = (node: Node): boolean => {
  const parent = node.parent
  if (!parent) return false
  if (parent.type === "JSXAttribute" && parent.name.type === "JSXIdentifier" && NON_COLOR_ATTRS.has(parent.name.name)) {
    return true
  }
  if (
    parent.type === "JSXExpressionContainer" &&
    parent.parent?.type === "JSXAttribute" &&
    parent.parent.name.type === "JSXIdentifier" &&
    NON_COLOR_ATTRS.has(parent.parent.name.name)
  ) {
    return true
  }
  if (
    parent.type === "TemplateLiteral" &&
    parent.parent?.type === "JSXExpressionContainer" &&
    parent.parent.parent?.type === "JSXAttribute" &&
    parent.parent.parent.name.type === "JSXIdentifier" &&
    NON_COLOR_ATTRS.has(parent.parent.parent.name.name)
  ) {
    return true
  }
  return false
}

/** True when `node` is a module specifier in an import/export declaration. */
const isModuleSpecifier = (node: Node): boolean => {
  const parent = node.parent
  return (
    parent !== undefined &&
    (parent.type === "ImportDeclaration" ||
      parent.type === "ExportAllDeclaration" ||
      parent.type === "ExportNamedDeclaration")
  )
}

/** True when `text` is an HTTP(S) URL whose only `#...` is a URL fragment. */
const isHttpUrl = (text: string): boolean => /^https?:\/\//i.test(text)

/**
 * Ban JSX `style={...}`, imperative DOM style mutations (`el.style.* = ...`, `el.style.setProperty(...)`,
 * `el.style.removeProperty(...)`, `el.setAttribute("style", ...)`, `Object.assign(el.style, ...)`),
 * and raw colour literals (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb(...)`, `rgba(...)`, `oklch(...)`,
 * and Tailwind arbitrary hex utilities) everywhere in app TS/TSX — including inside `<Fragment>`.
 */
export const noAppInlineStyle = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "No inline JSX style, imperative DOM style mutation, or raw colour literals in app TS/TSX (including inside <Fragment>).",
    },
    schema: [],
    messages: {
      jsxStyle:
        "Inline `style` attribute is forbidden in app TSX (including inside `<Fragment>`). Move layout, colour, and sizing into Grammar props or a colocated `*.fragment.css` sheet driven by `data-*` attributes.",
      domStyleMutation:
        "Imperative DOM style mutation (`*.style.{{prop}} = ...`) is forbidden in app code. Drive visual state through Grammar props or `data-*` attributes read by `*.fragment.css`.",
      domStyleMethod:
        "Imperative DOM style call (`{{method}}`) is forbidden in app code. Drive visual state through Grammar props or `data-*` attributes read by `*.fragment.css`.",
      arbitraryColor:
        "Tailwind arbitrary hex colour (`{{value}}`) is forbidden in app TS/TSX (including inside `<Fragment>`). Use Grammar semantic tokens or move external mockup colours into `*.fragment.css`.",
      rawColor:
        "Raw colour literal (`{{value}}`) is forbidden in app TS/TSX (including inside `<Fragment>`). Use Grammar semantic tokens or move external mockup colours into `*.fragment.css`.",
    },
  },
  create(context) {
    if (isContentFile(context)) return {}

    const scanColor = (node: Node, text: string | null | undefined): void => {
      if (!text || text.startsWith("data:") || isHttpUrl(text)) return
      if (isModuleSpecifier(node) || isNonColorAttributeValue(node)) return

      const arbitrary = TAILWIND_ARBITRARY_HEX.exec(text)
      if (arbitrary) {
        context.report({ node, messageId: "arbitraryColor", data: { value: arbitrary[0] } })
        return
      }

      const fn = COLOR_FUNCTION.exec(text)
      if (fn) {
        context.report({ node, messageId: "rawColor", data: { value: `${fn[0]}...)` } })
        return
      }

      const hex = HEX_COLOR.exec(text)
      if (hex) {
        context.report({ node, messageId: "rawColor", data: { value: hex[0] } })
      }
    }

    return {
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type === "JSXIdentifier" && node.name.name === "style") {
          context.report({ node, messageId: "jsxStyle" })
        }
      },

      JSXSpreadAttribute(node: TSESTree.JSXSpreadAttribute) {
        const arg = unwrap(node.argument)
        if (arg.type !== "ObjectExpression") return
        for (const prop of arg.properties) {
          if (prop.type !== "Property") continue
          const key = !prop.computed && prop.key.type === "Identifier" ? prop.key.name : staticString(prop.key)
          if (key === "style") {
            context.report({ node: prop, messageId: "jsxStyle" })
          }
        }
      },

      AssignmentExpression(node: TSESTree.AssignmentExpression) {
        const left = unwrap(node.left)
        if (left.type === "MemberExpression" && isStyleMember(left.object)) {
          const prop = staticMemberName(left) ?? "[computed]"
          context.report({ node, messageId: "domStyleMutation", data: { prop } })
        }
      },

      CallExpression(node: TSESTree.CallExpression) {
        const callee = unwrap(node.callee)
        if (callee.type !== "MemberExpression") return
        const method = staticMemberName(callee)
        if (method === null) return

        if ((method === "setProperty" || method === "removeProperty") && isStyleMember(callee.object)) {
          context.report({ node, messageId: "domStyleMethod", data: { method: `style.${method}(...)` } })
          return
        }

        if (method === "setAttribute" && node.arguments.length >= 1) {
          const attr = staticString(node.arguments[0])
          if (attr !== null && attr.toLowerCase() === "style") {
            context.report({ node, messageId: "domStyleMethod", data: { method: 'setAttribute("style", ...)' } })
          }
          return
        }

        if (
          method === "assign" &&
          callee.object.type === "Identifier" &&
          callee.object.name === "Object" &&
          node.arguments.length >= 1 &&
          node.arguments[0] !== undefined &&
          node.arguments[0].type !== "SpreadElement" &&
          isStyleMember(node.arguments[0])
        ) {
          context.report({ node, messageId: "domStyleMethod", data: { method: "Object.assign(el.style, ...)" } })
        }
      },

      Literal(node: TSESTree.Literal) {
        if (typeof node.value === "string") scanColor(node, node.value)
      },

      TemplateElement(node: TSESTree.TemplateElement) {
        scanColor(node, node.value.cooked ?? node.value.raw)
      },
    }
  },
})

/** Rules of the no-app-inline-style law (active everywhere, including inside `<Fragment>`). */
export const rules: Readonly<Record<string, EslintRule.RuleModule>> = defineFamilyRules(eslintRules({
  "no-app-inline-style": noAppInlineStyle,
}), "contexts/code/fe.md")
