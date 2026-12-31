/**
 * The rules that hold `contexts/code/be.md`.
 *
 * Both reach further than their names suggest, and deliberately. An emoji rule that read only JSX
 * would miss the one in a log message, so it walks comments, identifiers, string literals, template
 * chunks and JSX text alike - everywhere prose can hide in a source file.
 *
 * `no-vietnamese-in-source` holds the English-only law: identifiers, string literals, template text, JSX text,
 * comments and test titles carry no Vietnamese letter. In a spec the string literals, templates and regular expressions may, the
 * titles of `describe` and `it` excepted: a spec proves the very sentence a customer reads, and a constant in its place hides what is
 * proven, while a title is written for the reader of the repository (lib/spec-text.ts). There is no exemption marker. Detection is
 * structural on characters (`scripts/lib/language.mjs`, folded to NFC), never a word list.
 *
 * The exceptions that remain are placements, not judgements, and that is on purpose: a locale dictionary
 * IS the other language, and a fixture reproducing a real string has to reproduce it exactly. A
 * judgement-based exception would be argued per file forever. An emoji is refused in a spec's strings as anywhere else.
 */

import { hasSecondLanguage } from "@starci/hfs/runtime/scripts/lib/language.mjs"
import { jsdocBefore } from "#runtime/scripts/lib/jsdoc.mjs"
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type AnyContext, type Comment, type Listener, type Node, type Recommended, type Rules } from "../lib/rule.ts"
import { fileOf, inSlot } from "../lib/scope.ts"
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

/**
 * Files whose second-language text or emoji is CONTENT rather than authoring, decided by what the file IS.
 *
 * One kind only: the locale dictionaries (a `.json` file of an i18n slot, `fe.modules.i18n` or `fe.package.i18n`),
 * which are the product's other language. There is no "copy module": a `resources/` folder of strings is copy that
 * skipped the catalogue.
 *
 * @param context - The ESLint rule context.
 * @returns True when the linted file holds content rather than authoring.
 */
export const isContentFile = (context: AnyContext): boolean => {
  const file = fileOf(context)
  return inSlot(context, "fe.modules.i18n", "fe.package.i18n") && file.endsWith(".json")
}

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

// -- contexts/code/be.md ---------------------------------------------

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

// -- contexts/code/be.md ----------------------------------------------

/** No Unicode emoji in source: stable product reactions use attributed checked-in SVG artwork. */
export const noEmojiInSource = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No emoji in source authoring." },
    schema: [],
    messages: {
      emoji:
        "Unicode emoji in source authoring. It renders differently on every platform, sorts unpredictably, breaks a terminal that is not expecting it, and does not mean the same thing in two countries. Generic marks belong to the icon vocabulary; product reactions use the attributed checked-in SVG artwork through the reaction leaf.",
    },
  },
  create(context) {
    if (isContentFile(context)) return {}
    return proseVisitors(context, (node, text) => {
      if (hasEmoji(text)) context.report({ node, messageId: "emoji" })
    })
  },
})

// -- contexts/code/be.md ----------------------------------------------

/** Source prose is English: no Vietnamese letter in an identifier, string, comment, JSX text or test title; a spec may quote what a customer reads. */
export const noVietnameseInSource = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No Vietnamese in source authoring, but for what a spec quotes." },
    schema: [],
    messages: {
      vietnamese:
        "A Vietnamese letter in source. Every reader has to be able to read all of the code, its comments and its test titles, and half of a two-language file is unavailable to somebody. Write it in English; product copy lives in the `messages/<locale>.json` catalogue behind `t()`, and a spec may quote it in a string, never in a title; there is no pragma.",
    },
  },
  create(context) {
    return proseVisitors(context, (node, text) => {
      if ((node.type === "Literal" || node.type === "TemplateElement") && isQuotedInSpec(context.filename, node)) return
      if (hasSecondLanguage(text)) context.report({ node, messageId: "vietnamese" })
    })
  },
})

/** The rules this law contributes to the plugin. */
export const rules = {
  "require-export-jsdoc": requireExportJsdoc,
  "no-emoji-in-source": noEmojiInSource,
  "no-vietnamese-in-source": noVietnameseInSource,
} satisfies Rules

/**
 * The level this law asks for, as the plugin's own opinion.
 *
 * `require-export-jsdoc` is the one a repository adopting this with history should expect a count
 * from - every undocumented export in the tree reports at once. The other two are usually already
 * at zero, because a second language in source is noticed by readers long before a rule arrives.
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
