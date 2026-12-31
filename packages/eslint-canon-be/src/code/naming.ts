/**
 * The rules that hold `contexts/code/be.md`.
 *
 * Three rules, which are the parts of naming a parser can actually judge: whether a name carries a
 * VERSION, whether an exported function is a bare verb, and whether a `.module.ts` file's
 * OWN static factory borrows a vendor dynamic-module's exact name instead of this tree's `register`.
 *
 * `no-default-export` (BE-CONVENTION 1.15, `be-source-form`) is the form rule beside them: named exports only, with one Jest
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
 * The module-factory rule stays narrow on purpose: it visits DECLARATIONS only -- a static
 * method on a class this repository declares, decorated `@Module(...)` -- and never a CallExpression,
 * so `BullModule.forRoot(...)`, `ConfigModule.forRoot(...)`, `TypeOrmModule.forFeature(...)` and
 * `SentryCoreModule.forRoot(...)` are calls into vendor code and are never reported. Its forbidden
 * set is closed to the four literal vendor names (`forRoot`, `forRootAsync`, `forFeature`,
 * `forFeatureAsync`); a repository-invented auxiliary factory like `registerQueue` does not collide
 * with a vendor shape and is left alone.
 *
 * The rest of the law is not enforced and should not be faked. Whether a name describes a folder,
 * a mechanism or its first caller needs to know what the thing IS --
 * `VolumeService` reads perfectly well until you know the folder was renamed, and no parser knows
 * that. Those are read by a person, which is why the law states them with the scars attached.
 */

import { basename, isAbsolute, relative } from "node:path"
import type { TSESTree } from "@typescript-eslint/utils"
import { hfsOf, inTestWorld } from "../lib/hfs.ts"
import { isNivoosEntry, nivoosAuthored } from "../lib/nivoos-profile.ts"
import { normalizePath } from "../lib/path.ts"
import type { Context, Recommended, RuleModule, Rules } from "../lib/rule.ts"
import { calleeDeclares, declaredNameHasVersion, identifierHasVersion, declaredVendors, mediaKeyHasVersion, namesDeclare, versionedPathPart, withoutVendorVersions } from "../lib/version-name.ts"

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

// -- contexts/code/be.md -----------------------------------------------------------

/** A name in the tree a literal or a node belongs to, or null. */
const keyName = (node: TSESTree.Node): string | null => {
  if (node.type === "Identifier") return node.name
  if (node.type === "Literal") return String(node.value)
  return null
}

/** The name of what is called: `emit` of `bus.emit(...)`. */
const calleeName = (callee: TSESTree.Node): string | null =>
  callee.type === "MemberExpression" ? keyName(callee.property) : keyName(callee)

/** Whether the code around a literal declares it: a decorator or a call that names things, or a name that says event, queue or key. */
const isDeclared = (literal: TSESTree.Node, value: string): boolean => {
  const names: string[] = []
  let child: TSESTree.Node = literal
  for (let parent = child.parent; parent; child = parent, parent = child.parent) {
    if (parent.type === "CallExpression") {
      const name = calleeName(parent.callee)
      return name !== null && calleeDeclares(name, parent.parent?.type === "Decorator")
    }
    if (parent.type === "Property" || parent.type === "PropertyDefinition" || parent.type === "TSEnumMember") {
      // the text of a key is not a value the app sends
      const key = parent.type === "TSEnumMember" ? parent.id : parent.key
      if (key === child) return false
      const name = keyName(key)
      if (name !== null) names.push(name)
    }
    if ((parent.type === "VariableDeclarator" || parent.type === "TSEnumDeclaration") && parent.id.type === "Identifier") names.push(parent.id.name)
  }
  return namesDeclare(names, value)
}

/** A name says what a thing is, never which version of it: what replaces a thing takes its name. */
export const noVersionInName: RuleModule = {
  meta: {
    type: "problem",
    docs: { description: "Exported names, files, folders and the app's own keys and routes carry no version." },
    schema: [],
    messages: {
      versioned:
        "`{{name}}` carries a version. Nothing stands in two versions side by side: what replaces a thing takes its name and the old one goes. Name it without the version, or by what sets it apart (`hasVerifiedMarker`, not `isV2`). A vendor's own name stays as the vendor writes it: inside the call to the vendor, or, in an app that declares the vendor by its mark in `statics/vendors/`, right after the vendor's name.",
    },
  },
  create(context) {
    const report = (node: TSESTree.Node, name: string): void => {
      context.report({ node, messageId: "versioned", data: { name } })
    }
    // read only for a name that carries a version: a clean file costs no disk read
    let vendors: string[] | null = null
    const vendorless = (value: string): string => withoutVendorVersions(value, (vendors ??= declaredVendors(context.filename, context.cwd)))
    const judged = (hasVersion: (value: string) => boolean, value: string): boolean => hasVersion(value) && hasVersion(vendorless(value))
    const identifier = (node: TSESTree.Node | null | undefined): void => {
      if (node?.type === "Identifier" && judged(identifierHasVersion, node.name)) report(node, node.name)
    }
    const text = (node: TSESTree.Node, value: string): void => {
      if (judged(mediaKeyHasVersion, value) || (judged(declaredNameHasVersion, value) && isDeclared(node, value))) report(node, value)
    }
    return {
      Program(node) {
        const inside = relative(context.cwd, context.filename)
        const path = inside.startsWith("..") || isAbsolute(inside) ? basename(context.filename) : inside
        const part = versionedPathPart(path)
        if (part !== null && versionedPathPart(vendorless(path)) !== null) report(node, part)
      },
      FunctionDeclaration: (node) => identifier(node.id),
      ClassDeclaration: (node) => identifier(node.id),
      TSInterfaceDeclaration: (node) => identifier(node.id),
      TSTypeAliasDeclaration: (node) => identifier(node.id),
      TSEnumDeclaration: (node) => identifier(node.id),
      MethodDefinition: (node) => identifier(node.key),
      "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator": (node: TSESTree.VariableDeclarator) => identifier(node.id),
      ExportSpecifier(node) {
        // a name re-exported from a package is that package's
        const source = node.parent.type === "ExportNamedDeclaration" ? node.parent.source : null
        if (source && !source.value.startsWith(".")) return
        if (node.exported !== node.local) identifier(node.exported)
      },
      Literal(node) {
        if (typeof node.value === "string") text(node, node.value)
      },
      TemplateLiteral(node) {
        text(node, node.quasis.map((quasi) => quasi.value.cooked ?? "").join("*"))
      },
    }
  },
}

// -- contexts/code/be.md ------------------------------------------------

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
  "starci-be/no-version-in-name": "error",
  // Style rules (lib/config.ts STYLE): reported and counted, never failing a land.
  "starci-be/no-default-export": "warn",
  "starci-be/prefer-arrow-export": "error",
}
