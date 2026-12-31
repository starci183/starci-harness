/**
 * The rules that hold `contexts/code/be.md`.
 *
 * Six rules, and each is careful about a different false positive:
 *
 *   - `require-export-jsdoc` skips plain data constants. `export const MAX_ATTEMPTS = 3` is already
 *     fully described by its own name, and demanding a sentence there produces sentences that
 *     restate the name - which contexts/code/be.md forbids. Only declarations with a surface get the check.
 *   - `require-public-member-jsdoc` (`be-member-doc-missing`) judges only what a caller reaches: a private, protected or `#` member, the
 *     constructor and an index signature are not surface, overload signatures of one name share one doc, and a property
 *     set to a literal or a named constant is a data constant, for the same reason. Product source only: the test tiers
 *     (`e2e`, `fixtures` of the slot manifest) document their spec-read shapes at the type.
 *   - `require-enum-member-jsdoc` checks an adjacent non-empty description, never whether it states a
 *     consequence. That half is read by a person, and the rule says so rather than pretending.
 *   - `no-non-ascii-source` takes no exemption marker, so text a program depends on
 *     lives in a message catalog (slot be.domain.messages, of any module tier, or be.feature.messages), the only place Vietnamese may appear (a declared nivoos package
 *     is not judged by this rule at all: its business copy, comments included, is Vietnamese, lib/nivoos-profile.ts NIVOOS_RELAXED). In a
 *     spec the string literals, templates and regular expressions may hold another language, the titles of `describe` and `it` excepted: a spec
 *     proves the very sentence a customer reads, and a constant in its place hides what is proven, while a title is written for the reader of
 *     the repository (lib/spec-text.ts). Its comments and names stay English, an emoji or ornament is refused in its strings too, and
 *     a fixture outside the i18n slot gets no exemption. The same law reads the text a string or template DECODES to: a letter written as a `\u`, `\u{...}`
 *     or `\x` escape is refused like the letter itself (the line scan cannot see it), by Unicode category, while an escape that
 *     decodes to a control, whitespace, zero-width or punctuation character, and a regex literal, pass.
 *   - `no-restated-name-jsdoc` holds the decidable slice of contexts/code/be.md - a doc block whose only
 *     content is the declared name re-spelled in words teaches nothing beyond the import line, so it
 *     is a doc in shape only. It fires only on an exact match between the
 *     doc's content words and the name's own words, so a doc that adds any real information is left
 *     alone - the rest of that truth (whether a sentence explains something outside the line) is not
 *     decidable and stays a human read.
 */

import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { nameOrValue } from "../lib/ast.ts"
import { hfsOf } from "../lib/hfs.ts"
import { normalizePath } from "../lib/path.ts"
import { isQuotedInSpec } from "../lib/spec-text.ts"
import { hasSecondLanguage } from "@starci/hfs/runtime/scripts/lib/language.mjs"
import { jsdocBefore, jsdocDescription } from "../../runtime/scripts/lib/jsdoc.mjs"
import type { Comment, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

/** The slots of the per-owner message catalogs: the only source files that may hold Vietnamese. */
const CATALOG_SLOTS = new Set<string | null>(["be.domain.messages", "be.feature.messages"])

/**
 * The character classes this refuses, and why it is NOT simply "ASCII only".
 *
 * A first cut of this rule banned every non-ASCII codepoint. Measured against the reference
 * repository it reported 857 offenders -- and every one was an em dash, a box-drawing run in a
 * comment banner, or a middle dot. The code has used those freely and deliberately for its whole
 * life, so "ASCII only" was not the law being recorded; it was a stricter law being invented, which
 * is the one thing canon must not do.
 *
 * What the law actually refuses is three things, for three different reasons:
 *
 *   - VIETNAMESE letters, because a reader who does not share the author's first language loses
 *     exactly the half of the reasoning that explains the surprising parts. Matched precisely, so a
 *     European loanword (`naive`, `facade`, `Muller`) is never a false positive.
 *   - EMOJI, because they carry tone rather than information, and tone reads differently to
 *     everybody.
 *   - DECORATIVE symbols -- check marks, crosses, arrows used as ornament -- for the same reason.
 *
 * Typographic punctuation is none of those and stays.
 */
// Vietnamese letters are detected by scripts/lib/language.mjs (`hasSecondLanguage`), structural on characters and folded to NFC so a decomposed spelling is caught too.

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

/** A member of a class body, an interface body or a type literal. */
type Member = TSESTree.ClassElement | TSESTree.TypeElement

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

// -- contexts/code/be.md ---------------------------------------------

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

// -- contexts/code/be.md (`be-member-doc-missing`) --------------------------------------------------

/** Class members a caller reaches: everything but the constructor, static blocks and index signatures. */
const CLASS_MEMBER_KINDS = new Set([
  "MethodDefinition",
  "PropertyDefinition",
  "AccessorProperty",
  "TSAbstractMethodDefinition",
  "TSAbstractPropertyDefinition",
  "TSAbstractAccessorProperty",
])

/** Interface and type-literal members a caller reaches; call, construct and index signatures have no name to document. */
const SIGNATURE_MEMBER_KINDS = new Set(["TSPropertySignature", "TSMethodSignature"])

/**
 * A property set to a literal or a named constant (`name = "CreatePlans1758"`, `readonly queue = PLAN_QUEUE`) is already
 * described by its own name and value, the same reason `require-export-jsdoc` leaves a data constant alone.
 */
const isDataProperty = (member: Member): boolean => {
  if (member.type !== "PropertyDefinition" || !member.value) return false
  const value = member.value
  if (value.type === "Literal" || value.type === "Identifier") return true
  if (value.type === "TemplateLiteral") return value.expressions.length === 0
  return value.type === "MemberExpression" && !value.computed && value.object.type === "Identifier"
}

/** The test tiers of the slot manifest: spec-read shapes there are documented at the type, not field by field. */
const TEST_TIERS = new Set<string | null>(["e2e", "fixtures"])

/** The members of an exported class, interface or object type alias that are its public surface. */
const publicMembersOf = (declaration: Node): Member[] => {
  if (declaration.type === "ClassDeclaration") {
    return declaration.body.body.filter((member) =>
      CLASS_MEMBER_KINDS.has(member.type)
      && !("kind" in member && member.kind === "constructor")
      && !isDataProperty(member)
      && !("key" in member && member.key?.type === "PrivateIdentifier")
      && !("accessibility" in member && member.accessibility === "private")
      && !("accessibility" in member && member.accessibility === "protected"))
  }
  if (declaration.type === "TSInterfaceDeclaration") return declaration.body.body.filter((member) => SIGNATURE_MEMBER_KINDS.has(member.type))
  if (declaration.type === "TSTypeAliasDeclaration") {
    const type = declaration.typeAnnotation
    const literals = type.type === "TSTypeLiteral" ? [type]
      : type.type === "TSIntersectionType" ? type.types.filter((part) => part.type === "TSTypeLiteral") : []
    return literals.flatMap((literal) => literal.members.filter((member) => SIGNATURE_MEMBER_KINDS.has(member.type)))
  }
  return []
}

/** The name a member is reached by, with its static side kept apart; null for a computed key the rule cannot name. */
const memberKey = (member: Member): string | null => {
  if ("computed" in member && member.computed) return null
  const key = "key" in member ? member.key : undefined
  const name = key?.type === "Identifier" ? key.name : key?.type === "Literal" ? String(key.value) : null
  return name === null ? null : `${"static" in member && member.static ? "static " : ""}${name}`
}

/** Every public member of an exported class, interface or object type opens with a doc block (contexts/code/be.md). */
export const requirePublicMemberJsdoc: RuleModule = {
  meta: {
    type: "suggestion",
    docs: { description: "Every public member of an exported class, interface or object type alias opens with JSDoc." },
    schema: [],
    messages: {
      jsdoc:
        "`{{owner}}.{{name}}` is public surface without an adjacent JSDoc description. A caller reaches the member, not the type's doc: say what it is for, what calling or reading it causes, or what it holds.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    if (TEST_TIERS.has(hfsOf(context).tierOf(normalizePath(context.filename)))) return {}
    const check = (node: ExportStatement): void => {
      const declaration = node.declaration
      if (!declaration || !("id" in declaration) || !declaration.id) return
      const id = declaration.id
      // overload signatures share one name; a doc on any of them documents the member
      const groups = new Map<string, { key: Node; members: Member[] }>()
      for (const member of publicMembersOf(declaration)) {
        const key = memberKey(member)
        // a member memberKey names always has a key node; the second test only proves that to the types
        const keyNode = "key" in member ? member.key : null
        if (key === null || keyNode === null) continue
        let group = groups.get(key)
        if (!group) {
          group = { key: keyNode, members: [] }
          groups.set(key, group)
        }
        group.members.push(member)
      }
      for (const [key, group] of groups) {
        if (group.members.some((member) => hasJsdocBefore(sourceCode, member))) continue
        context.report({ node: group.key, messageId: "jsdoc", data: { owner: "name" in id ? id.name : undefined, name: key.replace(/^static /, "") } })
      }
    }
    return {
      ExportNamedDeclaration: check,
      ExportDefaultDeclaration: check,
    }
  },
}

// -- contexts/code/be.md ---------------------------------------------------------

/** Every member of an exported enum carries its own doc. */
export const requireEnumMemberJsdoc: RuleModule = {
  meta: {
    type: "suggestion",
    docs: { description: "Every member of an exported enum carries its own JSDoc." },
    schema: [],
    messages: {
      jsdoc:
        "Enum member `{{name}}` has no adjacent JSDoc description. State what CHOOSING it causes, not what it is called - a member is picked at a call site far from the switch that gives it meaning. (A rule can only see that a doc exists; whether it states a consequence is read by a person.)",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    return {
      TSEnumDeclaration(node) {
        if (!node.parent || node.parent.type !== "ExportNamedDeclaration") return
        for (const member of node.members || []) {
          if (hasJsdocBefore(sourceCode, member)) continue
          const name = member.id && nameOrValue(member.id)
          context.report({ node: member, messageId: "jsdoc", data: { name: name || "?" } })
        }
      },
    }
  },
}

// -- contexts/code/be.md --------------------------------------------------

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

// -- law 7 -------------------------------------------------------------------------------------

/** Splits a declared name into its lowercase words, so `readUser` compares against "read user". */
const wordsOf = (name: unknown): string[] =>
  (String(name || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [])

/**
 * Filler a doc contributes no information by using: articles and linking words, plus the two generic
 * nouns the law's own anchor examples restate with ("the pending state", "the read user function").
 * Nothing here strips a word that could carry real content, so a doc that explains anything beyond
 * the name keeps enough leftover words to fail the equality check below.
 */
const RESTATEMENT_FILLER = new Set(["a", "an", "the", "is", "of", "for", "to", "this", "that", "function", "state"])

/** The content words a doc comment contributes once filler is stripped out. */
const docContentWords = (comment: Comment): string[] =>
  (jsdocDescription(comment).match(/[A-Za-z]+/g) || [])
    .map((word) => word.toLowerCase())
    .filter((word) => !RESTATEMENT_FILLER.has(word))

/** Whether a doc's leftover content words are exactly the declared name's own words - nothing added. */
const isPureRestatement = (comment: Comment, declaredName: unknown): boolean => {
  const content = docContentWords(comment)
  const identifier = wordsOf(declaredName)
  if (content.length === 0 || identifier.length === 0) return false
  const contentSet = new Set(content)
  const identifierSet = new Set(identifier)
  if (contentSet.size !== identifierSet.size) return false
  for (const word of contentSet) if (!identifierSet.has(word)) return false
  return true
}

/** A doc block that only re-spells the declared name is a doc in shape only (contexts/code/be.md). */
export const noRestatedNameJsdoc: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "A doc block that restates the declared name is a doc in shape only (contexts/code/be.md), even while the lint gate that checks a doc EXISTS stays green.",
    },
    schema: [],
    messages: {
      restated:
        "This doc block only re-spells `{{name}}` in words. A name plus a signature already says what it TAKES; the doc has to say what it is FOR, or what choosing it causes, or it is a doc in shape only (contexts/code/be.md). Delete the restatement and write the reason instead.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode
    const checkExport = (node: ExportStatement): void => {
      const declaration = node.declaration
      // a re-export has nothing here to attach a doc to
      if (!declaration) return
      if (!hasDocumentedSurface(declaration)) return
      const doc = jsdocBefore(sourceCode, node)
      if (!doc) return
      const name = nameOf(declaration)
      if (!isPureRestatement(doc, name)) return
      context.report({ node: reportedNode(declaration), messageId: "restated", data: { name } })
    }
    return {
      ExportNamedDeclaration: checkExport,
      ExportDefaultDeclaration: checkExport,
      TSEnumDeclaration(node) {
        if (!node.parent || node.parent.type !== "ExportNamedDeclaration") return
        for (const member of node.members || []) {
          const doc = jsdocBefore(sourceCode, member)
          if (!doc) continue
          const name = member.id && nameOrValue(member.id)
          if (!name || !isPureRestatement(doc, name)) continue
          context.report({ node: member, messageId: "restated", data: { name } })
        }
      },
    }
  },
}

/** The rules this law contributes to the plugin. */
export const rules = {
  "require-export-jsdoc": requireExportJsdoc,
  "require-enum-member-jsdoc": requireEnumMemberJsdoc,
  "require-public-member-jsdoc": requirePublicMemberJsdoc,
  "no-non-ascii-source": noNonAsciiSource,
  "no-restated-name-jsdoc": noRestatedNameJsdoc,
} satisfies Rules

/**
 * The level this law asks for, as the plugin's own opinion.
 *
 * `no-non-ascii-source` replaces three separate rules in the reference plugin - one for Vietnamese,
 * one for emoji, one for decorative symbols. They were three character classes answering one
 * question, and a reader who hit the emoji rule learned nothing about the other two. One rule with
 * one reason is easier to obey, and impossible to satisfy by switching alphabets.
 */
export const recommended: Recommended = {
  // The JSDoc rules are style (lib/config.ts STYLE): reported and counted, never failing a land. no-non-ascii-source stays an error:
  // a non-ASCII character in code is a homoglyph or a user string that skipped the catalog, never a matter of form.
  "starci-be/require-export-jsdoc": "warn",
  "starci-be/require-enum-member-jsdoc": "warn",
  "starci-be/require-public-member-jsdoc": "warn",
  "starci-be/no-non-ascii-source": "error",
  "starci-be/no-restated-name-jsdoc": "warn",
}
