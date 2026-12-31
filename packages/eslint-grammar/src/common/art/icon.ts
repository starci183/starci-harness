import type { Rule } from "eslint"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import type { FunctionNode, Node, ReaderContext, SourceView } from "../../lib/types.ts"
/**
 * The rules that hold `contexts/ui/screen.md`.
 *
 * Both exist because of the same escape, found by hand rather than by a gate: one leaf imported a
 * caret straight from the glyph library, at a size off both steps and a cut outside the two the
 * icon leaf offers. Nothing reported it. The vendor rule that guards the component library names
 * that library only, and the token rules that police the scale read SPACING utilities - gaps,
 * insets, offsets - so a glyph size is outside every pattern they match.
 *
 * The lesson is worth stating where the next rule gets written: a rule that names one vendor
 * protects one vendor, and a rule that scans one family of utilities protects that family. Neither
 * generalises on its own, and the gap between them is exactly where a third step gets invented.
 */

import { attribute, staticText, tagName } from "../../shared/ast.ts"
import { hfsOf } from "../../shared/hfs.ts"
import { fileOf, isComponentFile, isProductSource, kindOfFile, roleOfFile } from "../../shared/scope.ts"
import { why } from "../../lib/why.ts"
import { leavesFragments } from "../../lib/leaves-fragments.ts"

/** The one module allowed to name a glyph from a library: the entry of the leaf owner named `Icon`. */
const ICON_LEAF = { kind: "leaves", owner: "Icon" }

/** Repeated goal / metric cells are text-led in the reference: the entry of the composite owner named `LabelledProgressRow`. */

/**
 * True when the file is the entry (slot role `entry`) of the component owner named `owner` in the layer `kind`.
 * The slot says which layer and which role; the owner's own folder name is the one fact it cannot say, so it is compared.
 */
const isEntryOf = (context: ReaderContext, { kind, owner }: { readonly kind: string; readonly owner: string }): boolean =>
  isComponentFile(context) && kindOfFile(context) === kind && roleOfFile(context) === "entry" &&
  hfsOf(context).relative(fileOf(context)).split("/").slice(-2)[0] === owner

/** True when this file owns glyphs: the icon leaf, which owns the meaning-to-glyph map. */
const isIconLeafFile = (context: ReaderContext): boolean => isEntryOf(context, ICON_LEAF)

// -- contexts/ui/screen.md ---------------------------------------------------------------

/** A size utility on the class of a glyph: `size-5`, `w-4`, `h-6`, `min-w-4`. */
const SIZE_UTILITY = /(?:^|\s)(?:size|w|h|min-w|min-h|max-w|max-h)-\S+/

/** The icon's size is its usage's: the call site passes the glyph and never a size class. */
export const noIconSizeClass: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A glyph component takes its size from its role (the icon table: `control` 16 beside 14px words and in every labelled control, `row` 20 in the 40 tile, `head` 24 in the 48 tile, `text` 1em for a caret or a status glyph), never from a size class at the call site." },
    schema: [],
    messages: {
      size:
        "`{{cls}}` sizes a glyph at the call site. The size of a glyph is its role's (`Icon usage` and the Grammar components that draw one; the icon table: `control` 16 beside 14px words and in every labelled control, `row` 20 in the 40 tile, `head` 24 in the 48 tile, `text` 1em of its words for a caret or a status glyph), so the app passes the glyph and no size class; a size written here is a third step nobody applies the same way twice.",
    },
  },
  create(context) {
    if (!isProductSource(context) || isIconLeafFile(context)) return {}
    return {
      JSXOpeningElement(node) {
        const name = tagName(node)
        if (name === null || !/Icon$/.test(name)) return
        const hit = SIZE_UTILITY.exec(staticText(attribute(node, "className")?.value) ?? "")
        if (hit) context.report({ node, messageId: "size", data: { cls: hit[0].trim() } })
      },
    }
  },
})

/** The immediately preceding JSDoc declares this exported component as a brand mark. */
const declaresBrandMark = (sourceCode: SourceView, node: Node): boolean => {
  const comment = sourceCode.getCommentsBefore(node).at(-1)
  return comment?.type === "Block" && comment.value.startsWith("*") &&
    /(?:^|\n)\s*\*?\s*@brand-mark(?:\s|$)/.test(comment.value) &&
    sourceCode.text.slice(comment.range[1], node.range[0]).trim() === ""
}

/** A marker belongs to the exported component itself, never to a sibling or an enclosing file. */
const isDeclaredBrandMarkFunction = (sourceCode: SourceView, node: FunctionNode): boolean => {
  let declaration: Node = node
  if (node.parent?.type === "VariableDeclarator") {
    if (node.parent.init !== node || node.parent.id.type !== "Identifier") return false
    declaration = node.parent.parent
    if (declaration.type !== "VariableDeclaration" || declaration.declarations.length !== 1) return false
  }
  const exported = declaration.parent
  if (exported?.type !== "ExportNamedDeclaration" && exported?.type !== "ExportDefaultDeclaration") return false
  return declaresBrandMark(sourceCode, exported) || declaresBrandMark(sourceCode, declaration)
}

/** An SVG belongs to its nearest function; marking another component cannot license it. */
const inDeclaredBrandMark = (sourceCode: SourceView, node: Node): boolean => {
  for (let ancestor: Node | undefined = node.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.type === "FunctionDeclaration" || ancestor.type === "FunctionExpression" || ancestor.type === "ArrowFunctionExpression") {
      return isDeclaredBrandMarkFunction(sourceCode, ancestor)
    }
  }
  return false
}

/** Inline SVG belongs only to an explicitly declared brand mark in a leaf entry. */
export const noInlineSvgOutsideBrandMarkLeaf: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "FE_ICON_INLINE_SVG: inline SVG is drawn only by an exported leaf entry component with a @brand-mark JSDoc declaration.", url: "packages/hfs/catalog/rule/fe/fe-copy-in-call.yaml" },
    schema: [],
    messages: {
      inlineSvg:
        "FE_ICON_INLINE_SVG: inline `<svg>` draws a second glyph vocabulary. Use the Icon leaf for product glyphs. A brand mark may draw its own SVG only in a leaf entry whose exported component is immediately documented with `@brand-mark` in JSDoc.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const sourceCode = context.sourceCode
    const isLeafEntry = isComponentFile(context) && kindOfFile(context) === "leaves" && roleOfFile(context) === "entry"
    return {
      JSXOpeningElement(node) {
        if (node.name?.type !== "JSXIdentifier" || node.name.name !== "svg") return
        if (isLeafEntry && inDeclaredBrandMark(sourceCode, node)) return
        context.report({ node, messageId: "inlineSvg" })
      },
    }
  },
})

/** The finding code for the copy-and-glyph law's inline SVG enforcer. */
Object.assign(why, {
  "no-inline-svg-outside-brand-mark-leaf": {
    code: "FE_ICON_INLINE_SVG",
    en: "`<file>` draws an inline SVG outside an exported leaf entry component declared as a brand mark.",
    fix: "Use the Icon leaf for product glyphs; declare an original brand mark with @brand-mark JSDoc on its exported leaf entry component.",
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "no-icon-size-class": noIconSizeClass,
  "no-inline-svg-outside-brand-mark-leaf": noInlineSvgOutsideBrandMarkLeaf,
})

defineFamilyRules(rules, "packages/hfs/catalog/rule/fe-ui/fe-vendor-boundary.yaml")

