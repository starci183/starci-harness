/**
 * Every import of a module comes before its other statements (HFS `imports-first`, `HFS_IMPORTS_FIRST`).
 *
 * ESM hoists an import above the code of its module, so a statement written above one still runs after it. A module compiled to
 * CommonJS does not: `tsc` turns each import into a `require` at its own place and keeps source order, so a statement above an import
 * reads the binding before it exists and the module dies with "Cannot access 'x' before initialization". The directive prologue
 * (`"use client"`, `"use strict"`) stays above the imports; an `import x = require("y")` counts as an import.
 *
 * The fix moves every misplaced import up in one pass: below the imports already in place, or, when none is, above the first other
 * statement and the comment block written against it. It never moves any other statement.
 */
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import type { Recommended, RuleModule, Rules } from "../lib/rule.ts"

type Statement = TSESTree.ProgramStatement

/** An ES import or a TypeScript `import x = require("y")`. */
const isImport = (statement: Statement): boolean =>
    statement.type === "ImportDeclaration" || (statement.type === "TSImportEqualsDeclaration" && statement.moduleReference.type === "TSExternalModuleReference")

/** A statement of the directive prologue, which the parser marks with its `directive` text. */
const isDirective = (statement: Statement): boolean => statement.type === "ExpressionStatement" && typeof statement.directive === "string"

/** The first offset past the line break that follows `offset`, or `offset` when none follows. */
const pastLineBreak = (text: string, offset: number): number => {
    if (text.startsWith("\r\n", offset)) return offset + 2
    return text.startsWith("\n", offset) ? offset + 1 : offset
}

/** Before `anchor` and the comments written directly against it (no blank line between). */
const aboveCommentBlock = (source: Readonly<TSESLint.SourceCode>, anchor: Statement): number => {
    let start = anchor.range[0]
    let line = anchor.loc.start.line
    for (const comment of source.getCommentsBefore(anchor).toReversed()) {
        if (comment.loc.end.line < line - 1) break
        start = comment.range[0]
        line = comment.loc.start.line
    }
    return start
}

/** The misplaced imports as runs of neighbouring statements, so one run is cut with the line breaks around it. */
const runsOf = (body: readonly Statement[], from: number): Statement[][] => {
    const runs: Statement[][] = []
    let run: Statement[] = []
    for (const statement of body.slice(from)) {
        if (isImport(statement)) {
            run.push(statement)
        } else if (run.length > 0) {
            runs.push(run)
            run = []
        }
    }
    return run.length > 0 ? [...runs, run] : runs
}

/** The text a run leaves behind: its lines, and one of the two blank lines around it when it stood between two. */
const cutOf = (text: string, run: readonly Statement[]): TSESLint.AST.Range => {
    const first = run[0]
    const last = run.at(-1)
    if (!first || !last) return [0, 0]
    const end = pastLineBreak(text, last.range[1])
    const blankBefore = /\r?\n\r?\n$/.test(text.slice(0, first.range[0]))
    return [first.range[0], blankBefore ? pastLineBreak(text, end) : end]
}

/** All imports before any other statement. */
export const importsFirst: RuleModule = {
    meta: {
        type: "problem",
        fixable: "code",
        docs: { description: "`imports-first`: every import of a module comes before its other statements." },
        schema: [],
        messages: {
            first:
                "HFS_IMPORTS_FIRST: this import comes after the statement on line {{line}}. Compiled to CommonJS a module keeps source order, so code above an import reads its binding before it exists (\"Cannot access 'x' before initialization\"). Move every import above the first other statement.",
        },
    },
    create(context) {
        const source = context.sourceCode
        return {
            Program(program) {
                const body = program.body
                const firstOther = body.findIndex((statement) => !isImport(statement) && !isDirective(statement))
                const anchor = body[firstOther]
                if (!anchor) return
                const runs = runsOf(body, firstOther + 1)
                const moved = runs.flat().map((statement) => source.getText(statement)).join("\n")
                const previous = body[firstOther - 1]
                const top = aboveCommentBlock(source, anchor)
                const fix = (fixer: TSESLint.RuleFixer): TSESLint.RuleFix[] => [
                    previous ? fixer.insertTextAfter(previous, `\n${moved}`) : fixer.insertTextBeforeRange([top, top], `${moved}\n\n`),
                    ...runs.map((run) => fixer.removeRange(cutOf(source.text, run))),
                ]
                for (const statement of runs.flat()) {
                    context.report({ node: statement, messageId: "first", data: { line: String(anchor.loc.start.line) }, fix })
                }
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = { "imports-first": importsFirst } satisfies Rules

/** A misplaced import crashes a CommonJS build at load: error. */
export const recommended: Recommended = { "starci-be/imports-first": "error" }
