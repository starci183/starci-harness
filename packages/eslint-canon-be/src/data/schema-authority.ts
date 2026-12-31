/**
 * The rules that hold HFS schema authority and the persistence boundary (catalog `be-schema-authority`, `be-entity-in-contract`).
 *
 * The schema changes by migration and by nothing else, and the SQL that touches it lives in one place:
 *
 *   - `no-runtime-schema` (`be-schema-authority` `BE_SCHEMA_AUTHORITY`) refuses everything that lets the running process decide the
 *     schema: a DataSource / TypeORM options object (an object literal whose contextual TYPE is a `typeorm` or
 *     `@nestjs/typeorm` options type) with no literal `synchronize: false`; `new DataSource(<not an object literal>)` whose options cannot be read; a
 *     `dataSource.synchronize()` or `.dropDatabase()` call; the `migrationsRun` option in any form and a `runMigrations()` /
 *     `undoLastMigration()` call outside the cli (apps/cli and src/features/cli) and the test world; `dropSchema` set to anything but `false`; a schema
 *     builder (`createSchemaBuilder()`, `.build()` of typeorm's `SchemaBuilder`); a `synchronize` key in the options of typeorm's
 *     `@Entity` (a per-entity switch is a second authority); a lifecycle hook (`onModuleInit`, `onApplicationBootstrap`) that
 *     writes rows through an `EntityManager` or `DataSource` (seeding is a cli command); a DDL statement in any string
 *     of the back end (the schema changes by the SQL files of `db/migrations/<connection>/`); and an entity or migration glob. Only the cli (its migrate and seed commands) runs migrations and seeds.
 *     One declared exception: a root-package file hfs.json `sides.be.ddlRenderers` lists (the renderer a cli command uses to write NEW
 *     migration files) may hold DDL text, but only to build and return it: in that file a
 *     `.query/.execute/.raw/.unsafe` call is refused. HFS (`ddl-renderer-imports`) judges what the renderer imports and who imports it.
 *   - `no-entity-in-contract` (`be-entity-in-contract` `BE_ENTITY_IN_CONTRACT`) keeps ORM entities out of the types that cross a boundary:
 *     any type whose declaration carries `@Entity` (from `typeorm`), reached through the type arguments and properties of
 *     a transport signature, the `execute` of a handler, or a `*.contracts.ts`, `*.command.ts` or `*.query.ts` file; and
 *     entity files that import `@nestjs/graphql` or `class-validator` (an entity never reaches a contract).
 *
 * Where a file lives is asked of the slot view (the cli, the test world, the transport slots),
 * never of a path pattern.
 */
import ts from "typescript"
import { keyName, walk } from "../lib/ast.ts"
import { hfsOf, inTestWorld } from "../lib/hfs.ts"
import { packageOfFile } from "../lib/ports.ts"
import { resolveVariable } from "../lib/transactions.ts"
import { inCli } from "../lib/persistence.ts"
import { isPackageType, typed } from "../lib/types.ts"
import { isDeclarationFile } from "../lib/path.ts"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import type { HfsView } from "../lib/hfs.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import { declarationsOf, sourceFileOf } from "../lib/foreign.ts"

/** Schema-changing statements: `CREATE|ALTER|DROP` of a structure, `TRUNCATE TABLE`, `ADD|DROP COLUMN`. */
const DDL = /\b(?:(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|INDEX|TYPE|SCHEMA|VIEW|MATERIALIZED\s+VIEW|SEQUENCE|EXTENSION|DATABASE|TRIGGER|FUNCTION|PROCEDURE|DOMAIN|POLICY|PUBLICATION|COLLATION|ROLE)|TRUNCATE\s+TABLE|(?:ADD|DROP)\s+(?:COLUMN|CONSTRAINT))\b/i

/** The packages whose option types describe a DataSource. */
const OPTION_PACKAGES = new Set<string | null>(["typeorm", "@nestjs/typeorm"])

/** The DataSource operations that change the schema at runtime. */
const SCHEMA_OPERATIONS = new Set(["synchronize", "dropDatabase"])

/** The DataSource operations that run migrations: allowed only in the cli (apps/cli, src/features/cli) and the test world. */
const MIGRATION_RUNNERS = new Set(["runMigrations", "undoLastMigration"])

/** The typeorm types whose methods write rows. */
const WRITER_TYPES = ["EntityManager", "DataSource", "QueryRunner"]

/** The typeorm schema builder types. */
const SCHEMA_BUILDER_TYPES = ["SchemaBuilder", "RdbmsSchemaBuilder"]

/** The writes of an `EntityManager` that need no SQL text to be recognised. */
const WRITE_METHODS = new Set(["insert", "save", "upsert", "update", "delete", "remove", "softRemove", "softDelete", "recover", "increment", "decrement", "clear"])

/** A statement that writes rows. */
const WRITE_SQL = /\b(?:INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|MERGE\s+INTO)\b/i

/** The Nest lifecycle hooks that run at boot in every process that composes the provider. */
const BOOT_HOOKS = new Set(["onModuleInit", "onApplicationBootstrap"])

/** Calls that run SQL text. */
const EXECUTING_CALLS = new Set(["query", "execute", "exec", "raw", "unsafe"])

/** Whether `rel` (forward slashes) matches a declared renderer path, a `*` only in the file name. */
const matchesRenderer = (rel: string, patterns: readonly string[]) => patterns.some((pattern) => {
    const cut = pattern.lastIndexOf("/")
    if (rel.slice(0, cut + 1) !== pattern.slice(0, cut + 1)) return false
    const name = pattern.slice(cut + 1)
    const expression = new RegExp(`^${name.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`)
    return expression.test(rel.slice(cut + 1))
})

const isFalse = (node: Node | null | undefined) => node?.type === "Literal" && node.value === false

/** The text of every string literal and template chunk under `node`. */
const stringsUnder = (node: Node | null | undefined) => {
    const found: string[] = []
    walk(node, (child) => {
        if (child.type === "Literal" && typeof child.value === "string") found.push(child.value)
        else if (child.type === "TemplateElement") found.push(child.value.cooked ?? "")
    })
    return found
}

/** The non-union, non-intersection constituents of a TypeScript type. */
const leavesOf = (type: ts.Type): ts.Type[] => (type.isUnionOrIntersection() ? type.types.flatMap(leavesOf) : [type])

/** The `synchronize` members that typeorm declares on the contextual type of an object literal, as TypeScript declarations. */
const synchronizeMembers = (context: Context, node: TSESTree.ObjectExpression | TSESTree.Identifier) => {
    const { checker, toTs } = typed(context)
    const tsNode = toTs(node)
    const expected = tsNode && ts.isExpression(tsNode) ? checker.getContextualType(tsNode) : undefined
    if (!expected) return []
    return leavesOf(expected)
        .flatMap((part) => declarationsOf(checker.getPropertyOfType(part, "synchronize")))
        .filter((declaration) => OPTION_PACKAGES.has(packageOfFile(sourceFileOf(declaration).fileName)))
}

/** A `synchronize` declared as a method is the DataSource operation, not the options flag. */
const isMethod = (declaration: ts.Declaration) => ts.isMethodSignature(declaration) || ts.isMethodDeclaration(declaration)

/** A `synchronize` declared on typeorm's `EntityOptions` is the per-entity switch, not the connection's. */
const isEntityOption = (declaration: ts.Declaration) => ts.isInterfaceDeclaration(declaration.parent) && declaration.parent.name.text === "EntityOptions"

/** An unannotated configuration can acquire its TypeORM context at a call site. */
const optionUses = (context: Context, node: TSESTree.ObjectExpression): ts.Declaration[] => {
    const direct = synchronizeMembers(context, node)
    if (direct.length || node.parent.type !== "VariableDeclarator" || node.parent.id.type !== "Identifier") return direct
    const binding = resolveVariable(context.sourceCode, node.parent.id)
    return binding?.references.flatMap(ref => ref.isRead() && ref.identifier.type === "Identifier" ? synchronizeMembers(context, ref.identifier) : []) ?? []
}

/** Whether an object literal is contextually a DataSource options object: its expected type has a `synchronize` option (a property, not the `synchronize()` method, not an entity's) declared by `typeorm`. */
const isOptionsObject = (context: Context, node: TSESTree.ObjectExpression) => synchronizeMembers(context, node).some((declaration) => !isMethod(declaration) && !isEntityOption(declaration))

/** Whether an object literal is the options of typeorm's `@Entity(...)`. */
const isEntityOptions = (members: ts.Declaration[]) => members.some(isEntityOption)

/** Whether a file is the cli (the cli app or the cli feature root, whose migrate and seed commands run them) or the test world: the only places that run migrations and seed. */
const isMigrationHost = (hfs: HfsView, filename: string) => inCli(hfs, filename) || inTestWorld(hfs, filename)

/** The SQL text of a call argument: a literal, a template, or the quasis of a tagged template. */
const sqlTextOf = (argument: Node | undefined) => (argument ? stringsUnder(argument).join(" ") : "")

/** A class node: a declaration or an expression. */
type ClassNode = TSESTree.ClassDeclaration | TSESTree.ClassExpression

/**
 * The first call under a lifecycle hook that writes rows: an `EntityManager`/`DataSource`/`QueryRunner` write method, a `.query(...)` whose
 * text writes, or a call of another method of the same class (`this.seed()`) that does.
 */
const bootWriteOf = (context: Context, method: TSESTree.MethodDefinition, klass: ClassNode, visited: Set<TSESTree.MethodDefinition>): TSESTree.CallExpression | null => {
    let found: TSESTree.CallExpression | null = null
    walk(method.value.body, (node) => {
        if (found || node.type !== "CallExpression") return
        const callee = node.callee
        if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
        const name = callee.property.name
        if (callee.object.type === "ThisExpression") {
            const target = klass.body.body.find((member): member is TSESTree.MethodDefinition => member.type === "MethodDefinition" && member.kind === "method" && !member.computed && keyName(member.key) === name)
            if (target && !visited.has(target)) {
                visited.add(target)
                found = bootWriteOf(context, target, klass, visited)
            }
            return
        }
        if (!WRITER_TYPES.some((type) => isPackageType(context, callee.object, type, "typeorm"))) return
        if (WRITE_METHODS.has(name) || (name === "query" && WRITE_SQL.test(sqlTextOf(node.arguments[0])))) found = node
    })
    return found
}

/** Whether an object literal has a property called `name`. */
const hasKey = (objectNode: TSESTree.ObjectExpression, name: string) => objectNode.properties.some((property) => property.type === "Property" && !property.computed && keyName(property.key) === name)

/** The schema is decided by migrations run by the cli migrate command, never by the running process. */
export const noRuntimeSchema: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "Every DataSource options object states `synchronize: false`; no `migrationsRun`, no runtime DDL, no entity or migration glob." },
        schema: [],
        messages: {
            synchronize: "`synchronize` is set to something other than the literal `false`. The schema changes by migration only; a boot-time ORM diff decides it otherwise.",
            synchronizeMissing: "This DataSource options object does not state `synchronize: false`. Write the literal `false` in every options object, so what the connection may do to the schema is readable where it is built.",
            optionsNotLiteral: "`new DataSource(...)` is given options that are not an object literal, so `synchronize: false` cannot be seen. Pass the options as an object literal that states `synchronize: false`.",
            synchronizeCall: "`.{{name}}()` changes the schema at runtime. Write a migration and let the cli migrate command run it.",
            migrationsRun: "`migrationsRun` is banned. Only the cli migrate command (`cli migrate run`) runs migrations, once per connection, before api and worker start.",
            runMigrations: "`.{{name}}()` runs migrations outside the cli. Only the cli migrate command (and the test world, over the same connections) runs them, once per connection, before api and worker start.",
            dropSchema: "`dropSchema` is set to something other than the literal `false`. A connection never drops the schema it opens; a migration changes it.",
            schemaBuilder: "`{{name}}` builds or logs the schema from the entity metadata at runtime. The schema changes by migration only.",
            entitySynchronize: "`synchronize` is set in the options of `@Entity`. A per-entity switch is a second schema authority next to the connection's literal `false`; delete the key.",
            bootSeed: "`{{hook}}` writes rows (`{{call}}`), so every process that composes this provider seeds at boot. Seeding is a cli command, run once per connection.",
            ddl: "A schema-changing statement (`CREATE|ALTER|DROP ...`) in back-end source. The schema changes by SQL files alone: write it as `db/migrations/<connection>/<stamp>_<name>.sql`.",
            rendererExecutes: "A declared DDL renderer calls `.{{name}}(...)`, which runs SQL text. A renderer only builds and returns DDL; it is never executed at run time.",
            glob: "`{{key}}` is found by glob. List the entities and migrations explicitly from each capability's `index.ts` so what runs is what was reviewed.",
        },
    },
    create(context) {
        const filename = context.filename
        if (isDeclarationFile(filename)) return {}
        const hfs = hfsOf(context)
        const migrationHost = isMigrationHost(hfs, filename)
        const patterns = (hfs.ruleParams.ddlRenderers ?? []).map((entry) => entry.path)
        const renderer = patterns.length > 0 && matchesRenderer(hfs.relative(filename), patterns)
        return {
            ObjectExpression(node) {
                if (isOptionsObject(context, node) && !hasKey(node, "synchronize")) context.report({ node, messageId: "synchronizeMissing" })
            },
            MethodDefinition(node) {
                if (node.kind !== "method" || node.computed || !BOOT_HOOKS.has(keyName(node.key) ?? "") || migrationHost) return
                const klass = node.parent?.parent
                if (klass?.type !== "ClassDeclaration" && klass?.type !== "ClassExpression") return
                const write = bootWriteOf(context, node, klass, new Set([node]))
                if (write) context.report({ node: write, messageId: "bootSeed", data: { hook: keyName(node.key), call: context.sourceCode.getText(write.callee) } })
            },
            Property(node) {
                if (node.computed) return
                const key = keyName(node.key)
                if (key === "synchronize" && node.parent.type === "ObjectExpression") {
                    const members = optionUses(context, node.parent)
                    if (isEntityOptions(members)) context.report({ node, messageId: "entitySynchronize" })
                    else if (!isFalse(node.value) && members.some(member => !isMethod(member))) context.report({ node, messageId: "synchronize" })
                } else if (key === "dropSchema" && !isFalse(node.value)) {
                    context.report({ node, messageId: "dropSchema" })
                } else if (key === "migrationsRun") {
                    context.report({ node, messageId: "migrationsRun" })
                } else if ((key === "entities" || key === "migrations") && stringsUnder(node.value).some((text) => text.includes("*"))) {
                    context.report({ node, messageId: "glob", data: { key } })
                }
            },
            NewExpression(node) {
                if (!isPackageType(context, node, "DataSource", "typeorm")) return
                const options = node.arguments[0]
                if (options && options.type !== "ObjectExpression") context.report({ node: options, messageId: "optionsNotLiteral" })
            },
            CallExpression(node) {
                const callee = node.callee
                if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") return
                const name = callee.property.name
                if (renderer && EXECUTING_CALLS.has(name)) context.report({ node, messageId: "rendererExecutes", data: { name } })
                if (SCHEMA_OPERATIONS.has(name)) {
                    if (isPackageType(context, callee.object, "DataSource", "typeorm")) context.report({ node, messageId: "synchronizeCall", data: { name } })
                } else if (MIGRATION_RUNNERS.has(name)) {
                    if (!migrationHost && isPackageType(context, callee.object, "DataSource", "typeorm")) context.report({ node, messageId: "runMigrations", data: { name } })
                } else if (name === "createSchemaBuilder") {
                    if (isPackageType(context, callee.object, "DataSource", "typeorm")) context.report({ node, messageId: "schemaBuilder", data: { name: "createSchemaBuilder()" } })
                } else if (name === "build" || name === "log") {
                    if (SCHEMA_BUILDER_TYPES.some((type) => isPackageType(context, callee.object, type, "typeorm"))) context.report({ node, messageId: "schemaBuilder", data: { name: `${name}()` } })
                }
            },
            Literal(node) {
                if (!renderer && typeof node.value === "string" && DDL.test(node.value)) context.report({ node, messageId: "ddl" })
            },
            TemplateElement(node) {
                if (!renderer && DDL.test(node.value.cooked ?? "")) context.report({ node, messageId: "ddl" })
            },
        }
    },
}

/** The rules this law contributes to the plugin. */
export const rules = {
    "no-runtime-schema": noRuntimeSchema,
} satisfies Rules

/** Both start at error: HFS keeps no baseline and the schema migration lanes clear the debt first. */
export const recommended: Recommended = {
    "starci-be/no-runtime-schema": "error",
}
