/**
 * What a file says beside its code, and in which language.
 *
 *   - `require-export-jsdoc`: an export opens with a sentence that names its role.
 *   - `no-non-ascii-source`: source is English, with no emoji. A sentence for a reader stands in `messages/<locale>.json`, and a spec may quote it in a
 *     string, never in a title (lib/spec-text.ts). A loanword (`naïve`) is no Vietnamese.
 */

import { isContentFile } from "../lib/scope.ts"
import { isRenderedText, TYPED_ARROW } from "@starci/eslint-grammar/lib/typed-marks.mjs"
import { inFragment } from "../lib/fragment.ts"
import { reportedAsCopy } from "../i18n/translation.ts"
import { hasSecondLanguage } from "@starci/hfs/runtime/scripts/lib/language.mjs"
import { jsdocBefore } from "../lib/jsdoc.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Comment, type Listener, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { isQuotedInSpec } from "../lib/spec-text.ts"

/**
 * Extended pictographs, or a regional-indicator pair.
 *
 * Two tests rather than one character class, so the class stays free of joiners and combining marks
 * - a single class covering both trips the misleading-character-class rule, and a rule that has to
 * be silenced to exist is one nobody trusts.
 */
const hasEmoji = (text: unknown): boolean =>
  typeof text === "string" &&
  (/\p{Extended_Pictographic}/u.test(text) || /[\u{1F1E6}-\u{1F1FF}]{2}/u.test(text))

/** A string or a piece of JSX text, as against a comment or a name: what a reader can be shown. */
const isValueNode = (node: Node | Comment): node is Node => node.type === "Literal" || node.type === "TemplateElement" || node.type === "JSXText"

/** Whether the only pictographs of a rendered text are marks `starci-grammar/no-typed-arrow` reports there. */
const isTypedMark = (context: AnyContext, node: Node | Comment, text: string): boolean =>
  isValueNode(node) && isRenderedText(node) && !inFragment(context, node) && !hasEmoji(text.replace(new RegExp(TYPED_ARROW, "gu"), ""))

/** Walk every place prose can hide, and hand each to one check. */
const proseVisitors = (context: AnyContext, report: (node: Node | Comment, text: string | null | undefined) => void): Listener => {
  const source = context.sourceCode
  return {
    Program() {
      for (const comment of source.getAllComments()) report(comment, comment.value)
    },
    Identifier(node: TSESTree.Identifier) {
      report(node, node.name)
    },
    JSXIdentifier(node: TSESTree.JSXIdentifier) {
      report(node, node.name)
    },
    PrivateIdentifier(node: TSESTree.PrivateIdentifier) {
      report(node, node.name)
    },
    Literal(node: TSESTree.Literal) {
      if (typeof node.value === "string") report(node, node.value)
    },
    TemplateElement(node: TSESTree.TemplateElement) {
      report(node, node.value && node.value.cooked)
    },
    JSXText(node: TSESTree.JSXText) {
      report(node, node.value)
    },
  }
}

/** The name an exported declaration introduces: its own `id`, or the first declarator's of a variable declaration. */
const declaredId = (declaration: Node): Node | null | undefined => {
  if ("id" in declaration && declaration.id) return declaration.id
  return declaration.type === "VariableDeclaration" ? declaration.declarations[0]?.id : undefined
}

/** Every export opens with a documentation block. */
export const requireExportJsdoc = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Exported declarations open with a documentation block." },
    schema: [],
    messages: {
      jsdoc:
        "`{{name}}` is exported without an adjacent JSDoc description. An export is read far more often than it is written, and by people who never open the body - name the ROLE it plays, not the signature, which the signature already states.",
    },
  },
  create(context) {
    const source = context.sourceCode
    const hasBlock = (node: Node): boolean => jsdocBefore(source, node) !== null
    const check = (node: TSESTree.ExportNamedDeclaration | TSESTree.ExportDefaultDeclaration): void => {
      const declaration = node.declaration
      if (!declaration) return
      const kinds: readonly string[] = ["VariableDeclaration", "TSInterfaceDeclaration", "FunctionDeclaration", "TSTypeAliasDeclaration"]
      if (!kinds.includes(declaration.type) || hasBlock(node)) return
      const id = declaredId(declaration)
      context.report({ node: id || declaration, messageId: "jsdoc", data: { name: (id && "name" in id && id.name) || "this export" } })
    }
    return { ExportNamedDeclaration: check, ExportDefaultDeclaration: check }
  },
})

/** Source is English and holds no emoji. */
export const noNonAsciiSource = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No emoji and no Vietnamese in source, but for what a spec quotes." },
    schema: [],
    messages: {
      emoji: "A Unicode emoji in source: it is drawn differently on every platform. A mark is an icon of the Grammar; a reaction is the checked-in artwork of its leaf.",
      vietnamese: "A Vietnamese letter in source. Write it in English: a sentence for a reader stands in `messages/<locale>.json` behind `t()`, and a spec may quote it in a string, never in a title.",
    },
  },
  create(context) {
    const isContent = isContentFile(context)
    return proseVisitors(context, (node, text) => {
      if (!isContent && hasEmoji(text) && !isTypedMark(context, node, text ?? "")) return context.report({ node, messageId: "emoji" })
      if ((node.type === "Literal" || node.type === "TemplateElement") && isQuotedInSpec(context.filename, node)) return
      if (hasSecondLanguage(text) && !(isValueNode(node) && reportedAsCopy(context, node))) context.report({ node, messageId: "vietnamese" })
    })
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "require-export-jsdoc": requireExportJsdoc,
  "no-non-ascii-source": noNonAsciiSource,
} satisfies Rules

/** Every rule is an error. */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
