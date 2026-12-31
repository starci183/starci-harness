/**
 * `no-raw-sql`: the database is reached through the entities on the `EntityManager`, and a function of it through `callDbFunction`; no SQL text stands
 * in an app, and no repository beside the manager. The other right way, SQL written by hand, is not ours.
 *
 * Three places hold SQL text: `src/tests`, where a test makes a state the app refuses to make, the one composer `platform/database/database.client.ts`, and a file the hfs.json
 * lists in `sqlPassThrough` with its reason, its spec included.
 *
 * WHAT IT LETS THROUGH: `.query(text)` where this file writes neither the type of the receiver nor the text, and a `callDbFunction` whose name is
 * no literal. Importing a SQL builder and a `*.sql.ts` file are refused here too. Who may inject a repository is asked by hfs.
 */
import { staticText } from "../lib/ast.ts"
import { hfsOf, isUnderTests } from "../lib/hfs.ts"
import { connectionOf } from "../lib/transactions.ts"
import { memberName, unwrapped } from "../lib/names.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const COMPOSER = "src/modules/platform/database/database.client.ts"
const CALL_HELPER = "callDbFunction"
const DATABASE_SQL = "src/modules/platform/database/database.sql.ts"
/** The names that build SQL text; importing one is refused even before it is used. */
const SQL_NAMES: ReadonlySet<string> = new Set(["sql", "ident", "SqlText", "SqlIdent"])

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
            imported: "`{{name}}` builds SQL text, and code of the app writes none. Use the entity on the EntityManager, or `callDbFunction` for a function of the database.",
            file: "A `*.sql.ts` file holds SQL text, which only `src/tests/world` does. Name a query fragment or a function wrapper for what it is (`<name>.columns.ts`).",
            unlisted: "`{{name}}` is not a listed function of the database. Write its schema (`public.job_claim`) and add it to `sides.be.dbFunctions` of hfs.json with its reason.",
        },
    },
    create(context) {
        const hfs = hfsOf(context)
        const file = hfs.relative(context.filename)
        const holdsSql = [COMPOSER, ...(hfs.ruleParams.sqlPassThrough ?? []).map((entry) => entry.file)].includes(file.replace(/\.spec\.ts$/, ".ts"))
        if (isUnderTests(hfs, context.filename) || holdsSql) return {}
        const listed = new Set((hfs.ruleParams.dbFunctions ?? []).map((entry) => entry.name))
        const imports: Array<TSESTree.ImportSpecifier> = []
        let isTagged = false
        let isSaid = false
        const say: Context["report"] = (descriptor) => {
            isSaid = true
            context.report(descriptor)
        }
        return {
            ImportSpecifier(node) {
                const name = node.imported.type === "Identifier" ? node.imported.name : node.imported.value
                if (SQL_NAMES.has(name) && file !== DATABASE_SQL) imports.push(node)
            },
            "Program:exit"(node: TSESTree.Program) {
                // a `sql` tag that is used has its line at the use; the import speaks only for a name no line names
                for (const specifier of imports) {
                    if (!(isTagged && specifier.local.name === "sql")) say({ node: specifier, messageId: "imported", data: { name: specifier.local.name } })
                }
                if (!isSaid && file.endsWith(".sql.ts") && file !== DATABASE_SQL) context.report({ node, messageId: "file" })
            },
            CallExpression(node) {
                const callee = unwrapped(node.callee)
                if (callee.type === "Identifier" && callee.name === CALL_HELPER) {
                    const name = node.arguments[1] === undefined ? null : staticText(node.arguments[1])
                    if (name !== null && !listed.has(name)) say({ node, messageId: "unlisted", data: { name } })
                }
                if (callee.type !== "MemberExpression") return
                const method = memberName(callee)
                if (runsSql(context, node, callee)) say({ node, messageId: "query" })
                else if (method === "getRepository" || (method === "createQueryBuilder" && (node.arguments[0] === undefined || isText(node.arguments[0])))) {
                    say({ node, messageId: "builder" })
                }
            },
            TaggedTemplateExpression(node) {
                if (node.tag.type !== "Identifier" || node.tag.name !== "sql") return
                isTagged = true
                say({ node, messageId: "template" })
            },
        }
    },
}

/** The rule of this file, by name. */
export const rules = { "no-raw-sql": noRawSql } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/no-raw-sql": "error" }
