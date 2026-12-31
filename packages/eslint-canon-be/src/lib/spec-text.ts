/**
 * What a language rule leaves alone in a spec: the string literals, templates and regular expressions, but not the titles of its `describe` and
 * `it` blocks. A spec proves the very sentence a customer reads, and a constant in its place hides what is proven; a title is written for the
 * reader of the repository, so it stays English. Told from the file name and the call around the text, nothing else.
 *
 * Let through: a title held in a variable (`const title = ...; it(title, ...)`) and a word of an `it.each` table that a title prints.
 */
import type { TSESTree } from "@typescript-eslint/utils"
import type { Node } from "./rule.ts"

const SPEC_FILE = /\.(?:e2e-)?spec\.[cm]?[jt]sx?$/u

/** The blocks of a spec that carry a title, and the forms of them that still take one (`it.only`, `describe.skip`). */
const TITLED = new Set(["describe", "it", "test", "fdescribe", "xdescribe", "fit", "xit", "xtest"])
const TITLED_FORMS = new Set(["only", "skip", "todo", "failing", "concurrent"])

/** Whether `node` names a titled block, or such a block after its table: `it`, `it.only`, `it.each(rows)`, `` it.each`...` ``. */
const isTitledCallee = (node: Node): boolean => {
    if (node.type === "Identifier") return TITLED.has(node.name)
    if (node.type === "MemberExpression") return node.property.type === "Identifier" && TITLED_FORMS.has(node.property.name) && isTitledCallee(node.object)
    const table = node.type === "CallExpression" ? node.callee : node.type === "TaggedTemplateExpression" ? node.tag : null
    return table?.type === "MemberExpression" && table.property.type === "Identifier" && table.property.name === "each" && isTitledCallee(table.object)
}

/** Whether a text of the file is part of the title of a `describe` or `it` block. */
const isInTitle = (text: Node): boolean => {
    for (let child: Node = text, parent = child.parent; parent; child = parent, parent = parent.parent) {
        if (parent.type === "CallExpression" && parent.arguments[0] === child && isTitledCallee(parent.callee)) return true
        if (parent.type === "ArrowFunctionExpression" || parent.type === "FunctionExpression") return false
    }
    return false
}

/** Whether the language of this literal or template text is left alone: it stands in a spec and in no title. */
export const isQuotedInSpec = (filename: string, text: TSESTree.Literal | TSESTree.TemplateElement): boolean => SPEC_FILE.test(filename) && !isInTitle(text)
