/** The description form of a JSDoc block. It tells the form alone: whether the words are right is for a reader. */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"

/** The description text of a JSDoc block before its tags, or "": a header of the file, a tag and punctuation describe nothing. */
const jsdocDescription = (comment: TSESTree.Comment | undefined): string => {
    if (comment?.type !== "Block" || !comment.value.startsWith("*")) return ""
    const prose = comment.value.replace(/^\*/, "").split(/\r?\n/u).map((line) => line.replace(/^\s*\*(?: ?)/u, "")).join("\n")
    if (/(?:^|\s)@(?:file|fileoverview|overview|license|copyright)\b/u.test(prose)) return ""
    const description = (prose.split(/(?:^|\s)@[A-Za-z][\w-]*(?=\s|$)/u, 1)[0] ?? "").trim()
    return /[\p{L}\p{N}]/u.test(description) ? description : ""
}

/** The final adjacent JSDoc block of a declaration when it describes it. A decorated class is documented after its decorators, a member before them. */
export const jsdocBefore = (sourceCode: Readonly<TSESLint.SourceCode>, node: TSESTree.Node): TSESTree.Comment | null => {
    const exported = node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration"
    const decorators = "decorators" in node ? node.decorators : undefined
    const anchor = exported ? sourceCode.getTokens(node).find((token) => token.type === "Keyword" && token.value === "export") : decorators?.[0] ?? node
    if (!anchor) return null
    const comment = sourceCode.getCommentsBefore(anchor).at(-1)
    if (comment === undefined || jsdocDescription(comment) === "") return null
    return /^\s*$/u.test(sourceCode.getText().slice(comment.range[1], anchor.range[0])) ? comment : null
}
