/**
 * What a file says beside its code, and in which language.
 *
 *   - `require-export-jsdoc`: what other files import opens with a sentence. Its members and a data constant are told by their names.
 *   - `no-non-ascii-source`: source is English, with no emoji and no ornament for a word. Typographic punctuation stays. Vietnamese stands in a message
 *     catalog, in an i18n fixture, and in the texts a spec quotes but its titles (lib/spec-text.ts); a letter written as an escape counts as the letter.
 */

import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { hfsOf } from "../lib/hfs.ts"
import { isQuotedInSpec } from "../lib/spec-text.ts"
import { hasSecondLanguage } from "@starci/hfs/runtime/scripts/lib/language.mjs"
import { jsdocBefore } from "../lib/jsdoc.ts"
import type { Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The slots of the per-owner message catalogs: the only source files that may hold Vietnamese. */
const CATALOG_SLOTS = new Set<string | null>(["be.domain.messages", "be.feature.messages"])

/** Emoji and pictographs. */
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F0FF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u

/** Ornamental marks that stand in for a word. */
const ORNAMENT = /[✅❌✔✖✗✘⭐⬆⬇➡⬅]/

/**
 * The fixtures slot that may carry localized text: a test data file that reproduces a real localized string. Placement is
 * the whole marker (there is no pragma), and specs never live there; what a spec may quote is lib/spec-text.ts.
 */
const FIXTURE_SLOTS = new Set<string | null>(["be.tests.fixtures.i18n"])

/** The Vietnamese language's own name, which is a label rather than prose. */
const ENDONYM = /Ti\u1ebfng Vi\u1ec7t/

/** One escape of a string or template body: `\u{...}`, `\uXXXX`, `\xXX`, or any other backslash pair (`\n`, `\\`, ...), which decodes to a non-letter. */
const ESCAPE = /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|[\s\S])/g

/** A letter or a combining mark outside ASCII: prose an escape wrote where the line scan cannot read it. */
const NON_ASCII_LETTER = /(?![\x00-\x7F])[\p{L}\p{M}]/u

/**
 * What the escapes of one string or template body decode to, and nothing else: `\u00e1` is an a with an acute, `\n` and `\u00a0`
 * are not letters, and a literal letter beside them is the line scan's. A pair of surrogate escapes stays adjacent, so it decodes to
 * its one code point.
 */
const decodedEscapes = (raw: string): string => {
  let decoded = ""
  for (const [, braced, four, two] of raw.matchAll(ESCAPE)) {
    const hex = braced ?? four ?? two
    const code = hex === undefined ? Number.NaN : Number.parseInt(hex, 16)
    decoded += Number.isNaN(code) || code > 0x10ffff ? " " : String.fromCodePoint(code)
  }
  return decoded
}

/**
 * What a string or template body offends with through its escapes, or null. The decoded text is judged as the line scan judges
 * literal text (a Vietnamese letter, an emoji, an ornament) and, beyond that, by Unicode category: any letter or combining mark
 * outside ASCII is refused, while control, whitespace, zero-width and punctuation escapes decode to non-letters and pass.
 */
const escapedOffenceIn = (raw: string, quoted: boolean): string | null => {
  if (!raw.includes("\\")) return null
  const decoded = decodedEscapes(raw)
  if (quoted) return markIn(decoded)
  return offenceIn(decoded) ?? (NON_ASCII_LETTER.test(decoded.normalize("NFC")) ? "a non-ASCII letter written as an escape" : null)
}

/** Declarations whose surface other files depend on. */
const DOCUMENTED_KINDS = new Set([
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
  "TSEnumDeclaration",
  "ClassDeclaration",
  "FunctionDeclaration",
])

/** What a line offends with, or null. */
const offenceIn = (line: string): string | null => {
  const withoutEndonym = line.normalize("NFC").replace(ENDONYM, "")
  return hasSecondLanguage(withoutEndonym) ? "a Vietnamese letter" : markIn(withoutEndonym)
}

/** The emoji or ornament a text carries, or null: refused in every text, also in one a spec quotes. */
const markIn = (text: string): string | null => {
  if (EMOJI.test(text)) return "an emoji"
  return ORNAMENT.test(text) ? "an ornamental symbol" : null
}

/** The source with every text a spec quotes blanked out, line breaks and length kept: what is left to be English. */
const withoutQuoted = (source: string, quoted: readonly TSESTree.Range[]): string => {
  let left = "", at = 0
  for (const [start, end] of [...quoted].sort((a, b) => a[0] - b[0])) {
    left += source.slice(at, start) + source.slice(start, end).replace(/[^\r\n\u2028\u2029]/g, " ")
    at = end
  }
  return left + source.slice(at)
}

/** A declaration of one of the DOCUMENTED_KINDS, or a variable declaration. */
type DocumentedDeclaration =
  | TSESTree.TSInterfaceDeclaration
  | TSESTree.TSTypeAliasDeclaration
  | TSESTree.TSEnumDeclaration
  | TSESTree.ClassDeclaration
  | TSESTree.FunctionDeclaration
  | TSESTree.VariableDeclaration

/** An export statement that may carry a declaration. */
type ExportStatement = TSESTree.ExportNamedDeclaration | TSESTree.ExportDefaultDeclaration

/**
 * Whether an exported declaration has a surface a caller documents: a data constant is already described by its name,
 * and a kind outside DOCUMENTED_KINDS has no surface at all.
 */
const hasDocumentedSurface = (declaration: Node): declaration is DocumentedDeclaration => {
  if (declaration.type === "VariableDeclaration") {
    // a later declarator can expose a function even when the first binding is plain data
    return declaration.declarations.some(({ init }) => Boolean(init)
      && (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression"))
  }
  return DOCUMENTED_KINDS.has(declaration.type)
}

/** Whether the adjacent JSDoc has a declaration description rather than only tags or a file header. */
const hasJsdocBefore = (sourceCode: Readonly<TSESLint.SourceCode>, node: Node): boolean => jsdocBefore(sourceCode, node) !== null

/** The declared name, for the message. */
const nameOf = (declaration: DocumentedDeclaration): string => {
  if ("id" in declaration && declaration.id) return declaration.id.name
  const first = "declarations" in declaration && declaration.declarations && declaration.declarations[0]
  return (first && first.id && first.id.type === "Identifier" && first.id.name) || "this export"
}

/** The node a finding on a declaration points at: its name, else the declaration itself. */
const reportedNode = (declaration: DocumentedDeclaration): Node => ("id" in declaration && declaration.id) || declaration

/** Every export with a surface opens with a doc block. */
export const requireExportJsdoc: RuleModule = {
  meta: {
    type: "suggestion",
    docs: { description: "An exported class/interface/type/enum/function opens with JSDoc." },
    schema: [],
    messages: {
      jsdoc:
        "`{{name}}` is exported without an adjacent JSDoc description. This is surface other files depend on, and a name plus a signature says what it TAKES - never what it is for, or when to reach for it rather than the thing beside it.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    const check = (node: ExportStatement): void => {
      const declaration = node.declaration
      // a re-export has nothing here to attach a doc to
      if (!declaration) return
      if (!hasDocumentedSurface(declaration)) return
      if (hasJsdocBefore(sourceCode, node)) return
      context.report({
        node: reportedNode(declaration),
        messageId: "jsdoc",
        data: { name: nameOf(declaration) },
      })
    }
    return {
      ExportNamedDeclaration: check,
      ExportDefaultDeclaration: check,
    }
  },
}

/** Source prose is English; there is no exemption marker. */
export const noNonAsciiSource: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Source stays English, but for what a spec quotes; no exemption marker." },
    schema: [],
    messages: {
      escapedText:
        "This string or template decodes to {{offence}}. Writing a letter as a `\\u` or `\\x` escape hides it from the line scan without changing what a reader meets: the escape is the same Vietnamese, or the same foreign text, in a form nobody can read in review, so it is refused exactly like the letter. Escapes that decode to a non-letter (`\\n`, `\\t`, a no-break space, a zero-width character) are fine. Write the text in English, or keep product copy in a locale or data file.",
      nonAscii:
        "This line carries {{offence}}. The bar is a reader who does not share the author's first language: a codebase with two languages in it has somebody for whom half the reasoning is unavailable, and it is the half explaining the surprising parts - and an emoji or an ornament carries tone rather than information, which reads differently to everybody. There is no exemption marker: write the text in English, or keep product copy in a locale or data file.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    // a message catalog is product copy in two languages; every other file is prose for the next reader
    const slot = hfsOf(context).slotOf(context.filename)
    if (CATALOG_SLOTS.has(slot) || FIXTURE_SLOTS.has(slot)) return {}
    const quoted: TSESTree.Range[] = []
    const reportEscaped = (node: TSESTree.Literal | TSESTree.TemplateElement, raw: string): void => {
      const offence = escapedOffenceIn(raw, isQuotedInSpec(context.filename, node))
      if (offence !== null) context.report({ node, messageId: "escapedText", data: { offence } })
    }
    return {
      Literal(node) {
        if (isQuotedInSpec(context.filename, node)) quoted.push(node.range)
        // a regex literal has no string value, and JSX attribute text reads a backslash literally, so neither decodes an escape
        if (typeof node.value !== "string" || node.parent.type === "JSXAttribute") return
        reportEscaped(node, node.raw)
      },
      TemplateElement(node) {
        if (isQuotedInSpec(context.filename, node)) quoted.push(node.range)
        // String.raw keeps the backslash as written, so its text is not decoded either
        const tag = node.parent.parent
        if (tag?.type === "TaggedTemplateExpression" && tag.tag.type === "MemberExpression" && tag.tag.property.type === "Identifier" && tag.tag.property.name === "raw") return
        reportEscaped(node, node.value.raw)
      },
      "Program:exit"(node) {
        const linesOf = (text: string): string[] => text.split(/\r\n|[\r\n\u2028\u2029]/u)
        const english = linesOf(withoutQuoted(sourceCode.text, quoted))
        for (const [index, line] of linesOf(sourceCode.text).entries()) {
          const offence = offenceIn(english[index] ?? "") ?? markIn(line)
          if (offence === null) continue
          context.report({
            node,
            loc: {
              line: index + 1,
              column: 0,
            },
            messageId: "nonAscii",
            data: {
              offence,
            },
          })
        }
      },
    }
  },
}

/** The rules this law contributes to the plugin. */
export const rules = {
  "require-export-jsdoc": requireExportJsdoc,
  "no-non-ascii-source": noNonAsciiSource,
} satisfies Rules

/** The JSDoc rules are style (lib/config.ts STYLE): counted, never failing a land. */
export const recommended: Recommended = {
  "starci-be/require-export-jsdoc": "warn",
  "starci-be/no-non-ascii-source": "error",
}
