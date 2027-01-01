import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { classTextVisitors } from "../../shared/class-text.ts"
import { isProductSource } from "../../shared/scope.ts"
import { defineRule } from "../../lib/rule-contract.ts"
import type { ReaderContext } from "../../lib/types.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"
import { READING_TEXT_ROLES, SITE_TEXT_ROLES, TEXT_ROLES } from "../../shared/grammar-scale.generated.ts"
import { inRefusedStyle } from "../../shared/refused-style.ts"
import { underLookalike } from "../boundary/no-hand-built-lookalike.ts"

/**
 * `no-raw-type-size` (TYPE-ROLES): type in an app is a role the Grammar draws, `<Text role="label.item">` or the class of the role
 * (`starci-type-label-item`), and the role carries the size, the weight, the leading and the case; the face is the brand's, loaded once. The other right
 * way, a size or a weight chosen where the text stands, is not ours: it is a second type scale.
 *
 * Read in product source: the text utilities of a class string (`text-sm`, `font-bold`, `leading-6`, `uppercase`, `font-serif`), a `fontSize` key or
 * attribute (a style constant, a chart option, an SVG text), a `font-size` in a CSS string, and a font family by name.
 *
 * WHAT IT LETS THROUGH: a colour, an alignment, a truncation and `font-mono`; the token files of the brand (`modules/brand/`); Fragment regions.
 */

/** A Tailwind text-size utility: the named steps and an arbitrary length, any variant prefix, an optional `/leading` suffix. */
const TEXT_SIZE_UTILITY = /(?<![\w-])(?:[\w[\]&>*:.-]+:)?!?text-(?:xs|sm|base|lg|[2-9]?xl|\[\d*\.?\d+(?:px|rem|em|pt|%|vw|vh)\])(?:\/[\w.[\]-]+)?!?(?![\w-])/

/** A Tailwind utility that sets a weight, a face, a style, a case, a leading or a tracking, with any variant prefix. */
const TYPE_UTILITY =
  /(?<=^|\s)(?:[\w-]+:)*(?:font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|serif|\[[^\]]+\]|\([^)]+\))|\[font(?:-family)?:[^\]]+\]|italic|not-italic|uppercase|lowercase|capitalize|normal-case|leading-[\w[\]./-]+|tracking-[\w[\]./-]+)(?=\s|$)/

/** Calls whose string arguments are class lists. */
const CLASS_CALLS: ReadonlySet<string> = new Set(["cn", "clsx", "cva", "twMerge", "classNames"])

/** Whether a text stands in a class list; `italic` and `uppercase` are words anywhere else. */
const inClassList = (context: ReaderContext, node: TSESTree.Node): boolean => context.sourceCode.getAncestors(node as never).some((ancestor: TSESTree.Node) =>
  (ancestor.type === "JSXAttribute" && (ancestor.name.name === "className" || ancestor.name.name === "class"))
  || (ancestor.type === "CallExpression" && ancestor.callee.type === "Identifier" && CLASS_CALLS.has(ancestor.callee.name)))

/** A family value that names no face: a token or a keyword. */
const NEUTRAL_FAMILY = /^(?:var\(--[\w-]+\)|inherit|initial|unset|revert)$/

const namesFace = (node: TSESTree.Node | null | undefined): boolean => node?.type === "Literal" && typeof node.value === "string" && !NEUTRAL_FAMILY.test(node.value.trim())

/** A CSS `font-size` declaration inside a string. */
const CSS_FONT_SIZE = /(?:^|[\s;{])font-size\s*:/

/** The theme layer of an app: its tokens, never judged here. */
const TOKEN_FILE = /(?:^|\/)modules\/brand\//

const named: readonly string[] = [...SITE_TEXT_ROLES, ...READING_TEXT_ROLES]
const ROLES = `${TEXT_ROLES.filter((role) => !named.includes(role)).join(", ")} (the public site also has ${SITE_TEXT_ROLES.join(", ")}; long reading has ${READING_TEXT_ROLES.join(", ")})`

/** A `font-size` declaration in a CSS text, with its value: what `no-raw-brand-value` leaves to this rule. */
export const CSS_FONT_SIZE_DECLARATION = /font-size\s*:[^;}]*/g

/** Whether a class list holds a size, weight, leading or case of its own. */
export const holdsTypeUtility = (text: string): boolean => TEXT_SIZE_UTILITY.test(text) || TYPE_UTILITY.test(text)

export const isTokenFile = (context: ReaderContext): boolean => TOKEN_FILE.test(context.filename.replaceAll("\\", "/"))

const keyName = (node: TSESTree.Property): string | null => {
  if (node.computed) return null
  if (node.key.type === "Identifier") return node.key.name
  return node.key.type === "Literal" && typeof node.key.value === "string" ? node.key.value : null
}

/** No raw type size in app source: a text role (`<Text role>` or `starci-type-<role>`) carries every size. */
export const noRawTypeSize: Rule.RuleModule = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "TYPE-ROLES: type is a Grammar role (`<Text role>`, `starci-type-<role>`); no size, weight, leading, case or face of its own in app source." },
    schema: [],
    messages: {
      utility: "`{{token}}` sets type the Grammar owns: a role carries its size, weight, leading and case. Use the role: `<Text role=\"…\">` or the class `starci-type-<role>` (dots as dashes, e.g. `starci-type-label-item`). Roles: " + ROLES + ".",
      fontSize: "`fontSize` sets a type size the Grammar owns. Use `<Text role=\"…\">` or the class `starci-type-<role>`. Roles: " + ROLES + ".",
      family: "`fontFamily` names a face. The brand loads its face once and `<body>` carries it (contexts/app/brand.md): drop it, and the text inherits it.",
      css: "A `font-size` declaration sets a type size the Grammar owns. Use the class `starci-type-<role>` on the element. Roles: " + ROLES + ".",
    },
  },
  create(context) {
    if (!isProductSource(context) || isTokenFile(context)) return {}
    const reported = new Set<TSESTree.Node>()
    const report = (node: TSESTree.Node, messageId: "utility" | "fontSize" | "family" | "css", token?: string): void => {
      // a `style` is `no-raw-brand-value`'s one finding, and an element drawn by hand is `no-hand-built-lookalike`'s
      if (reported.has(node) || inRefusedStyle(context, node) || underLookalike(context, node)) return
      reported.add(node)
      context.report({ node: node as never, messageId, data: token === undefined ? {} : { token } })
    }
    const classes = classTextVisitors(context, (node, text) => {
      const found = TEXT_SIZE_UTILITY.exec(text ?? "")
      if (found !== null) report(node, "utility", found[0])
    })
    const strings = (node: TSESTree.Node, text: string): void => {
      if (CSS_FONT_SIZE.test(text)) report(node, "css")
      const utility = TYPE_UTILITY.exec(text)
      if (utility !== null && inClassList(context, node)) report(node, "utility", utility[0])
    }
    return {
      ...classes,
      Property(node: TSESTree.Property) {
        classes.Property?.(node)
        const name = keyName(node)
        if (name === "fontSize" || name === "font-size") report(node, "fontSize")
        if (name === "fontFamily" && namesFace(node.value)) report(node, "family")
      },
      JSXAttribute(node: TSESTree.JSXAttribute) {
        classes.JSXAttribute?.(node)
        if (node.name.type !== "JSXIdentifier") return
        if (node.name.name === "fontSize") report(node, "fontSize")
        if (node.name.name === "fontFamily" && namesFace(node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value)) report(node, "family")
        // A class expression the static reader cannot follow (`cn("flex", big && "text-sm")`) is read as its source text.
        if ((node.name.name === "className" || node.name.name === "class") && node.value !== null) {
          const found = TEXT_SIZE_UTILITY.exec(context.sourceCode.getText(node.value as never))
          if (found !== null) report(node, "utility", found[0])
        }
      },
      Literal(node: TSESTree.Literal) {
        if (typeof node.value === "string") strings(node, node.value)
      },
      TemplateElement(node: TSESTree.TemplateElement) {
        strings(node, node.value.cooked ?? node.value.raw)
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-raw-type-size": noRawTypeSize,
})
