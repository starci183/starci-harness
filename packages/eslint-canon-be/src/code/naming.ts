/**
 * Two forms of a module's surface.
 *
 *   - `prefer-arrow-export`: a module-level function is an arrow const, so the file reads in the order it runs. A generator, an overloaded function and an
 *     `asserts` predicate keep `function`, for an arrow cannot say them.
 *   - `no-default-export`: named exports alone. The Jest `global-setup.ts` and `global-teardown.ts` and the entry of a nivoos package keep theirs, for what
 *     loads them asks for it.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { hfsOf, isUnderTests } from "../lib/hfs.ts"
import { isNivoosEntry, nivoosAuthored } from "../lib/nivoos-profile.ts"
import { normalizePath } from "../lib/path.ts"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"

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

/** A file kind that may default-export: a Jest global setup, whose API is a default function. */
const isGlobalSetup = (context: Context) => isUnderTests(hfsOf(context), context.filename) && /\/global-(?:setup|teardown)\.ts$/.test(normalizePath(context.filename))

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
  "no-default-export": noDefaultExport,
  "prefer-arrow-export": preferArrowExport,
} satisfies Rules

/** Every rule of this law at its canon level. */
export const recommended: Recommended = {
  // Style rules (lib/config.ts STYLE): reported and counted, never failing a land.
  "starci-be/no-default-export": "warn",
  "starci-be/prefer-arrow-export": "error",
}
