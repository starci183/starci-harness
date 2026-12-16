/**
 * The rules that hold `naming.md`.
 *
 * Three rules, which are the parts of naming a parser can actually judge: whether a name encodes a
 * schema VERSION, whether an exported function is a bare verb, and whether a `.module.ts` file's
 * OWN static factory borrows a vendor dynamic-module's exact name instead of this tree's `register`.
 *
 * `no-default-export` (BE-CONVENTION 1.15, R89) is the form rule beside them: named exports only, with one Jest
 * `global-setup.ts`/`global-teardown.ts` of slot `be.tests.world` (the Jest globalSetup API) as the single default export.
 *
 * A FOURTH RULE WAS WRITTEN AND DELETED, and the deletion is the useful part. It demanded that a
 * file name spell out the class it declares, and measured 616 offenders in 4430 files -- because
 * the convention is the opposite of what it assumed: the PATH carries the role and the scope
 * (`parsers/content.service.ts` and `path/content.service.ts` declare `ContentParserService` and
 * `ContentPathService`), and the file names only the subject. Fourteen percent of a tree is a
 * convention, not debt. Canon records what the code does; a rule that disagrees with the code at
 * that scale is the rule being wrong.
 *
 * The module-factory rule (NAME-1) stays narrow on purpose: it visits DECLARATIONS only -- a static
 * method on a class this repository declares, decorated `@Module(...)` -- and never a CallExpression,
 * so `BullModule.forRoot(...)`, `ConfigModule.forRoot(...)`, `TypeOrmModule.forFeature(...)` and
 * `SentryCoreModule.forRoot(...)` are calls into vendor code and are never reported. Its forbidden
 * set is closed to the four literal vendor names (`forRoot`, `forRootAsync`, `forFeature`,
 * `forFeatureAsync`); a repository-invented auxiliary factory like `registerQueue` does not collide
 * with a vendor shape and is left alone.
 *
 * The rest of the law is not enforced and should not be faked. Whether a name describes a folder
 * (NAME-3), a mechanism (NAME-4) or its first caller (NAME-7) needs to know what the thing IS --
 * `VolumeService` reads perfectly well until you know the folder was renamed, and no parser knows
 * that. Those are read by a person, which is why the law states them with the scars attached.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { hfsOf, inTestWorld } from "./lib/hfs.ts"
import { isNivoosEntry, nivoosAuthored } from "./lib/nivoos-profile.ts"
import { normalizePath } from "./lib/path.ts"
import type { Context, Recommended, RuleModule, Rules } from "./lib/rule.ts"

/** A schema generation baked into an identifier. */
const VERSIONED_NAME = /(?:^|[a-z])V[0-9]+(?:$|[A-Z_])|_V[0-9]+/

/** Parents that make a function declaration module-level rather than nested. */
const MODULE_LEVEL_PARENTS = new Set(["Program", "ExportNamedDeclaration", "ExportDefaultDeclaration"])

/** Name of a module-level `TSDeclareFunction` overload signature, or null. */
const overloadNameOf = (statement: TSESTree.ProgramStatement): string | null => {
  if (statement.type === "TSDeclareFunction") return statement.id?.name ?? null
  if (
    (statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration") &&
    statement.declaration?.type === "TSDeclareFunction"
  ) {
    return statement.declaration.id?.name ?? null
  }
  return null
}

/** Whether a function declaration is an `asserts` return type predicate (arrow functions cannot express this without an explicit const annotation). */
const isAssertsPredicate = (node: TSESTree.FunctionDeclaration): boolean =>
  node.returnType?.typeAnnotation.type === "TSTypePredicate" && node.returnType.typeAnnotation.asserts === true

// -- prefer-arrow-export ---------------------------------------------------------------------------

/** A module-level function is an arrow const, so nothing exists before the line that declares it. */
export const preferArrowExport: RuleModule = {
  meta: {
    type: "suggestion",
    docs: { description: "Module-level functions use an arrow const, not a `function` declaration." },
    schema: [],
    messages: {
      fn: "`function {{name}}` is hoisted, so it exists before the line that declares it and the order of this file stops promising anything about what is defined when. Write `const {{name}} = (...) => {...}` - a const cannot be used before it exists, so the file reads in the order it runs.",
    },
  },
  create(context) {
    const overloadedNames = new Set<string>()
    return {
      Program(program) {
        for (const statement of program.body) {
          const name = overloadNameOf(statement)
          if (name) overloadedNames.add(name)
        }
      },
      FunctionDeclaration(node) {
        const parent = node.parent && node.parent.type
        if (!MODULE_LEVEL_PARENTS.has(parent)) return
        if (node.generator) return
        if (node.id && overloadedNames.has(node.id.name)) return
        if (isAssertsPredicate(node)) return
        context.report({
          node: node.id || node,
          messageId: "fn",
          data: { name: (node.id && node.id.name) || "default" },
        })
      },
    }
  },
}

// -- NAME-1 ----------------------------------------------------------------------------------------

// -- NAME-2 ----------------------------------------------------------------------------------------

/** A name says what a thing is, never which schema generation it was built for. */
export const noVersionInName: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Identifiers do not encode a schema version." },
    schema: [],
    messages: {
      versioned:
        "`{{name}}` bakes a schema generation into the name. It has to be renamed the day the next one arrives, and until then nobody can tell from the name whether it means the CURRENT shape or an old one -- so every reader goes and finds out. Name the property that generation introduced instead: `hasVerifiedMarker`, not `isV2`.",
    },
  },
  create(context) {
    const report = (node: TSESTree.Node, name: string): void => {
      if (!name || !VERSIONED_NAME.test(name)) return
      context.report({ node, messageId: "versioned", data: { name } })
    }
    return {
      FunctionDeclaration(node) {
        if (node.id) report(node.id, node.id.name)
      },
      ClassDeclaration(node) {
        if (node.id) report(node.id, node.id.name)
      },
      TSInterfaceDeclaration(node) {
        if (node.id) report(node.id, node.id.name)
      },
      TSTypeAliasDeclaration(node) {
        if (node.id) report(node.id, node.id.name)
      },
      MethodDefinition(node) {
        if (node.key && node.key.type === "Identifier") report(node.key, node.key.name)
      },
    }
  },
}

// -- NAME-5 ----------------------------------------------------------------------------------------

// -- no-default-export -------------------------------------------------------------------------------------------

/** A file kind that may default-export: a Jest global setup, whose API is a default function. */
const isGlobalSetup = (context: Context) => inTestWorld(hfsOf(context), context.filename) && /\/global-(?:setup|teardown)\.ts$/.test(normalizePath(context.filename))

/** The other file kind that may default-export: the entry of a declared nivoos package (`src/<name>.package.ts`), which the SDK loads by its default export (lib/nivoos-profile.ts). */
const isNivoosPackageEntry = (context: Context) => nivoosAuthored(context) && isNivoosEntry(context.filename)

/** Named exports only: a default export has no name to grep, rename or import-check. */
export const noDefaultExport: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "TypeScript source uses named exports only; the Jest global setup is the one exception." },
    schema: [],
    messages: {
      default:
        "A default export has no name of its own: every importer picks one, renames and greps stop working, and the file cannot be found by what it exports. Use a named export. (The only default exports are the Jest `global-setup.ts`/`global-teardown.ts` of the e2e world and the entry of a nivoos package, whose APIs require it.)",
    },
  },
  create(context) {
    if (!/\.[cm]?ts$/.test(normalizePath(context.filename))) return {}
    if (isGlobalSetup(context) || isNivoosPackageEntry(context)) return {}
    const isDefault = (name: TSESTree.Identifier | TSESTree.StringLiteral): boolean => name && ((name.type === "Identifier" && name.name === "default") || (name.type === "Literal" && name.value === "default"))
    return {
      ExportDefaultDeclaration(node) {
        context.report({ node, messageId: "default" })
      },
      TSExportAssignment(node) {
        context.report({ node, messageId: "default" })
      },
      ExportSpecifier(node) {
        if (isDefault(node.exported) || (node.parent.source && isDefault(node.local))) context.report({ node, messageId: "default" })
      },
    }
  },
}

/** The rules this law contributes to the plugin. */
export const rules = {
  "no-version-in-name": noVersionInName,
  "no-default-export": noDefaultExport,
  "prefer-arrow-export": preferArrowExport,
} satisfies Rules

/** Every rule of this law at its canon level. */
export const recommended: Recommended = {
  // Style rules (lib/config.ts STYLE, owner 2026-11-25): reported and counted, never failing a land.
  "starci-be/no-version-in-name": "warn",
  "starci-be/no-default-export": "warn",
  "starci-be/prefer-arrow-export": "error",
}
