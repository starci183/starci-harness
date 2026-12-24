/**
 * The type-scale law: an app never sets a font size, weight, style or case itself.
 *
 * Grammar owns the console scale (title 18, heading 16, label 16, body 14, meta 12; weights 400 and 500) and exposes it through
 * its components (`Text`, `Heading`, `Section`, row and list parts). A raw `text-[15px]`, `text-lg`, `font-bold`, `italic` or
 * `uppercase` utility, or an inline `fontSize` / `fontWeight` / `fontFamily` / `fontStyle` / `lineHeight` / `letterSpacing` /
 * `textTransform` style, is a typography decision that skipped the scale: it does not move with the grammar, drifts from the
 * other screens and breaks the label / content hierarchy.
 *
 * THE FACE IS THE BRAND'S (contexts/media/brand/typeface-module.yaml, HFS R464). A font family is named in no component or page: not by a style, an SVG
 * `fontFamily` attribute, a style object kept in a const, nor a family utility (`font-serif`, `font-(...)`, `[font-family:...]`). `next/font` is
 * imported by the one brand font module (`brand/font.ts`, `packages/brand/src/font.mts`) or the root layout alone (`next-font-owner`).
 *
 * WHAT IT DELIBERATELY LEAVES ALONE: text colour utilities (`text-foreground`, `text-muted`), alignment (`text-center`),
 * wrapping and truncation (`truncate`, `line-clamp-2`, `whitespace-*`), and monospace (`font-mono`, used by code surfaces).
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { isContentFile } from "./comments.ts"
import { defineRule, type Node, type Recommended, type Rules } from "./lib/rule.ts"

/** A Tailwind utility that sets a size, weight, style, case, leading or tracking (with any variant prefix). */
const RAW_FONT_UTILITY =
  /(?:^|\s)(?:[\w-]+:)*(?:text-(?:xs|sm|base|lg|xl|[2-9]xl|\[[^\]]*\d[^\]]*\])|font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|serif|\[[^\]]+\]|\([^)]+\))|\[font(?:-family)?:[^\]]+\]|italic|not-italic|uppercase|lowercase|capitalize|normal-case|leading-[\w[\]./-]+|tracking-[\w[\]./-]+)(?=\s|$)/

/** Style properties that carry typography. */
const FONT_KEYS = new Set(["fontSize", "fontWeight", "fontFamily", "fontStyle", "lineHeight", "letterSpacing", "textTransform"])

/** A family value that names no face: a token or a keyword. */
const NEUTRAL_FAMILY = /^(?:var\(--[\w-]+\)|inherit|initial|unset|revert)$/

/** The files that may import `next/font`: the brand font module of an app or of a shared brand package, and the root layout. */
const FONT_OWNER = /(?:^|\/)(?:brand\/(?:src\/)?font\.[cm]?[jt]sx?|src\/app\/(?:\[[^/\]]+\]\/)?layout\.[jt]sx?)$/

/** Calls whose string arguments are class lists. */
const CLASS_CALLS = new Set(["cn", "clsx", "cva", "twMerge", "classNames"])

const isClassAttribute = (node: Node): boolean =>
  node.type === "JSXAttribute" && node.name.type === "JSXIdentifier" && (node.name.name === "className" || node.name.name === "class")

/** True for a literal that names a face; a token, a keyword and a computed value name none. */
const namesFace = (node: Node): boolean => node.type === "Literal" && typeof node.value === "string" && !NEUTRAL_FAMILY.test(node.value.trim())

/** No raw font utility or inline font style in app code. */
export const noRawFont = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Typography comes from the grammar's scale; no raw font utility or inline font style." },
    schema: [],
    messages: {
      utility:
        "A raw type utility (`{{value}}`). Size, weight, style and case are the grammar's: use `Text`, `Heading` or a Section, list or row part, which carry the console scale (title 18, heading 16, label 16, body 14, meta 12; weights 400 and 500).",
      style:
        "An inline `{{key}}`. Typography is the grammar's scale, never a style on a component: use `Text`, `Heading` or a Section, list or row part.",
      family:
        "`{{key}}` names a font family. The brand's one font module loads the face and `<body>` carries it (contexts/media/brand/typeface-module.yaml): drop it, and the text inherits the face.",
    },
  },
  create(context) {
    if (isContentFile(context)) return {}
    const source = context.sourceCode
    const inClassList = (node: Node): boolean =>
      source.getAncestors(node).some(
        (ancestor) =>
          isClassAttribute(ancestor) ||
          (ancestor.type === "CallExpression" && ancestor.callee.type === "Identifier" && CLASS_CALLS.has(ancestor.callee.name)),
      )
    const scan = (node: Node, text: unknown): void => {
      if (typeof text !== "string" || !inClassList(node)) return
      const hit = RAW_FONT_UTILITY.exec(text)
      if (hit) context.report({ node, messageId: "utility", data: { value: hit[0].trim() } })
    }
    return {
      Literal(node: TSESTree.Literal) {
        scan(node, node.value)
      },
      TemplateElement(node: TSESTree.TemplateElement) {
        scan(node, node.value && node.value.cooked)
      },
      Property(node: TSESTree.Property) {
        if (node.computed || node.key.type !== "Identifier" || !FONT_KEYS.has(node.key.name)) return
        const inStyle = source
          .getAncestors(node)
          .some((ancestor) => ancestor.type === "JSXAttribute" && ancestor.name.type === "JSXIdentifier" && ancestor.name.name === "style")
        if (inStyle) context.report({ node, messageId: "style", data: { key: node.key.name } })
        else if (node.key.name === "fontFamily" && namesFace(node.value)) context.report({ node, messageId: "family", data: { key: "fontFamily" } })
      },
      JSXAttribute(node: TSESTree.JSXAttribute) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "fontFamily") return
        const value = node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value
        if (value && namesFace(value)) context.report({ node, messageId: "family", data: { key: "fontFamily" } })
      },
    }
  },
})

/** `next/font` is imported by the brand font module or the root layout alone. */
export const nextFontOwner = defineRule({
  meta: {
    type: "problem",
    docs: { description: "R464: `next/font` is imported only by the one brand font module or the root layout." },
    schema: [],
    messages: {
      owner:
        "`{{from}}` is imported outside the brand font module. One module loads the app's face (`modules/brand/font.ts`, or `font` of the shared brand package) and the root layout puts its class on `<body>` (contexts/media/brand/typeface-module.yaml): a second import is a second face and a second download.",
    },
  },
  create(context) {
    if (isContentFile(context) || FONT_OWNER.test(context.filename.replaceAll("\\", "/"))) return {}
    return {
      ImportDeclaration(node: TSESTree.ImportDeclaration) {
        if (node.importKind !== "type" && /^next\/font(?:\/|$)/.test(node.source.value)) context.report({ node, messageId: "owner", data: { from: node.source.value } })
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "next-font-owner": nextFontOwner,
  "no-raw-font": noRawFont,
} satisfies Rules

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-fe/${name}`, "error"]))
