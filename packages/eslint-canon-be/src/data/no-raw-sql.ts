/**
 * `no-raw-sql`: the database is reached through the entities on the `EntityManager`, and a function of it through `callDbFunction`; no SQL text stands
 * in an app, and no repository beside the manager. The other right way, SQL written by hand, is not ours.
 *
 * Three places hold SQL text: `src/tests`, where a test makes a state the app refuses to make, the one composer `platform/database/database.client.ts`, and a file the hfs.json
 * lists in `sqlPassThrough` with its reason, its spec included.
 *
 * WHAT IT LETS THROUGH: `.query(text)` where this file writes neither the type of the receiver nor the text, and a `callDbFunction` whose name is
 * no literal. Which file may import the `sql` tag and who may inject a repository is asked by hfs.
 */
import { staticText } from "../lib/ast.ts"
import { hfsOf, isUnderTests } from "../lib/hfs.ts"
import { connectionOf } from "../lib/transactions.ts"
import { memberName, unwrapped } from "../lib/names.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const COMPOSER = "src/modules/platform/database/database.client.ts"
const CALL_HELPER = "callDbFunction"

/** Whether the first argument is text written in place. */
const isText = (argument: TSESTree.CallExpressionArgument | undefined): boolean => argument !== undefined
    && (argument.type === "TemplateLiteral" || argument.type === "BinaryExpression" || staticText(argument) !== null)

/** Whether a call runs SQL: `query` of a database handle, or of anything handed a text. */
const runsSql = (context: Context, node: TSESTree.CallExpression, callee: TSESTree.MemberExpression): boolean =>
    memberName(callee) === "query" && (connectionOf(context, callee.object) !== null || isText(node.arguments[0]))

/** The database is reached through the entities on the EntityManager. */
export const noRawSql: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "The database is reached through the entities on the EntityManager, a function of it through callDbFunction." },
        schema: [],
        messages: {
            query: "This call runs SQL text. Use the entity on the EntityManager (`find`, `save`, `update`, `upsert`, a `lock` option, `createQueryBuilder(Entity, \"alias\")` with named parameters), or `callDbFunction` for a function of the database.",
            template: "Code of the app writes no SQL text. Use the entity on the EntityManager, or `callDbFunction` for a function of the database.",
            builder: "Name the entity on the injected manager: `manager.createQueryBuilder(Entity, \"alias\")`. A table name or a repository goes round it.",
            unlisted: "`{{name}}` is not a listed function of the database. Write its schema (`public.job_claim`) and add it to `sides.be.dbFunctions` of hfs.json with its reason.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const file = hfs.relative(context.filename)
        const holdsSql = [COMPOSER, ...(hfs.ruleParams.sqlPassThrough ?? []).map((entry) => entry.file)].includes(file.replace(/\.spec\.ts$/, ".ts"))
        if (isUnderTests(hfs, context.filename) || holdsSql) return {}
        const listed = new Set((hfs.ruleParams.dbFunctions ?? []).map((entry) => entry.name))
        return {
            CallExpression(node) {
                const callee = unwrapped(node.callee)
                if (callee.type === "Identifier" && callee.name === CALL_HELPER) {
                    const name = node.arguments[1] === undefined ? null : staticText(node.arguments[1])
                    if (name !== null && !listed.has(name)) context.report({ node, messageId: "unlisted", data: { name } })
                }
                if (callee.type !== "MemberExpression") return
                const method = memberName(callee)
                if (runsSql(context, node, callee)) context.report({ node, messageId: "query" })
                else if (method === "getRepository" || (method === "createQueryBuilder" && (node.arguments[0] === undefined || isText(node.arguments[0])))) {
                    context.report({ node, messageId: "builder" })
                }
            },
            TaggedTemplateExpression(node) {
                if (node.tag.type === "Identifier" && node.tag.name === "sql") context.report({ node, messageId: "template" })
            },
        }
    },
}

/** The rule of this file, by name. */
export const rules = { "no-raw-sql": noRawSql } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/no-raw-sql": "error" }
