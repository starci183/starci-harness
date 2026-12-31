/**
 * Path predicates shared by the laws that scope themselves by where a file sits.
 *
 * ONE PLACE, because a scope written twice drifts: a rule that thinks `modules/config` is one
 * spelling and a sibling that thinks it is another disagree about which file may read the
 * environment, and the disagreement shows up as a finding nobody can satisfy.
 */

import { dirname, join, resolve } from "node:path"
import type { TSESLint, TSESTree } from "@typescript-eslint/utils"
import { hfsOf, requiredSlot } from "./hfs.ts"
import type { HfsClassification } from "./hfs-view.ts"
import { normalizePath } from "./path.ts"
import type { AnyContext } from "./rule.ts"

/**
 * The HFS slot id of the file being linted, read from the slot view (`settings.starci.hfs`).
 *
 * @param {object} context - The ESLint rule context.
 * @returns {string | null} The slot id, or null when no slot owns the file.
 */
export const slotOfFile = (context: AnyContext): string | null => hfsOf(context).slotOf(context.filename)

/**
 * True when the file being linted sits in one of the given slots.
 *
 * @param {object} context - The ESLint rule context.
 * @param {...string} ids - Slot ids.
 * @returns {boolean} Whether the file's slot is one of them.
 */
export const inSlot = (context: AnyContext, ...ids: readonly string[]): boolean => {
  const slot = slotOfFile(context)
  return slot !== null && ids.includes(slot)
}

/** The filename a rule is linting. */
export const fileOf = (context: AnyContext): string => context.filename

/** The classification of the linted file from the slot view: `{ slot, root, bindings, kind?, role? }` or a no-slot status. */
export const classOf = (context: AnyContext): HfsClassification => hfsOf(context).classify(fileOf(context))

/** The tier of the linted file in the import direction matrix (`route`, `feature`, `components`, `hooks`, `foundation`, `modules`, `transport`, `package`, `none`), or null when no slot owns it. */
export const tierOfFile = (context: AnyContext): string | null => hfsOf(context).tierOf(fileOf(context))

/** The folder kind the slot reports for the linted file (a component layer, a feature kind), or null. */
export const kindOfFile = (context: AnyContext): string | null => classOf(context).kind ?? null

/** The role the slot reports for the linted file (`entry`, `drawing`, `styles`, `shared`, `page`, `layout`, ...), or null. */
export const roleOfFile = (context: AnyContext): string | null => classOf(context).role ?? null

/** The tiers of product source: everything a slot places in an app's route, feature, component, hook or module tiers and in a shared package. */
const PRODUCT_TIERS = new Set<string | null>(["route", "feature", "components", "hooks", "foundation", "modules", "transport", "package"])

/** Product source: a file of a product tier. */
export const isProductSource = (context: AnyContext): boolean => PRODUCT_TIERS.has(tierOfFile(context))

/** A file of a component tier: slot `fe.components` or `fe.package.ui`, inside one of its layer folders (blocks, frames, composites, branches, leaves). */
export const isComponentFile = (context: AnyContext): boolean => inSlot(context, "fe.components", "fe.package.ui") && kindOfFile(context) !== null

/** The slots of the API layer: the app's `modules/api` (with its clients folder, its stream reader and its GraphQLResponse file) and the shared api package. */
const API_LAYER_SLOTS = Object.freeze(["fe.modules.api", "fe.transport.client", "fe.transport.stream", "fe.transport.outcome", "fe.package.api", "fe.package.api.client", "fe.package.api.outcome"])

/** True when the linted file sits in the API layer: the only place that talks to the back end (Apollo, axios, `fetch`). */
export const isApiLayer = (context: AnyContext): boolean => inSlot(context, ...API_LAYER_SLOTS)

/** The basename of a path without directories. */
export const baseName = (filename: string): string => normalizePath(filename).split("/").pop() ?? ""

/** The file name with its extension removed. */
export const stem = (filename: string): string => baseName(filename).replace(/\.[cm]?[jt]sx?$/, "")

/**
 * The references in the file that resolve to no declaration of the file, i.e. to a global (`fetch`, `Request`, `window`).
 * An import, a parameter, a local `const fetch` binds the name and is not one; a type-position use is not a value reference.
 *
 * @param {object} context - The ESLint rule context.
 * @param {Set<string>} names - The global names to look for.
 * @returns {Array<object>} The ESTree identifiers that reference such a global as a value.
 */
export const globalReferences = (context: AnyContext, names: ReadonlySet<string>): (TSESTree.Identifier | TSESTree.JSXIdentifier)[] => {
  const sourceCode = context.sourceCode
  const found: (TSESTree.Identifier | TSESTree.JSXIdentifier)[] = []
  const visit = (scope: TSESLint.Scope.Scope): void => {
    for (const reference of scope.references) {
      if (!names.has(reference.identifier.name) || reference.isValueReference === false) continue
      if ((!reference.resolved || reference.resolved.defs.length === 0)) found.push(reference.identifier)
    }
    scope.childScopes.forEach(visit)
  }
  const globalScope = sourceCode.scopeManager?.globalScope
  if (!globalScope) throw new TypeError("the parser gave no scope manager")
  visit(globalScope)
  return found
}

/**
 * Where an import specifier of the linted file points, as an absolute path without an extension: a relative specifier, or `@/`
 * from the owning app's `src/` (the app directory is the directory part of slot `fe.app.next`). Null for a package or a file no app owns.
 *
 * @param {object} context - The ESLint rule context.
 * @param {string} specifier - The module specifier.
 * @returns {string | null} The absolute path, or null.
 */
export const resolveImport = (context: AnyContext, specifier: string): string | null => {
  const hfs = hfsOf(context)
  const file = fileOf(context)
  if (specifier.startsWith(".")) return resolve(dirname(file), specifier)
  if (!specifier.startsWith("@/")) return null
  const app = hfs.classify(file).bindings?.app
  if (app === undefined) return null
  const appDirectory = requiredSlot(hfs.slot("fe.app.next"), "fe.app.next").path.split("/{")[0]?.replace("<app>", app) ?? ""
  return join(hfs.repoRoot, appDirectory, "src", specifier.slice(2))
}

/**
 * Files whose second-language text or emoji is CONTENT rather than authoring, decided by what the file IS.
 *
 * One kind only: the locale dictionaries (a `.json` file of an i18n slot, `fe.modules.i18n` or `fe.package.i18n`),
 * which are the product's other language. There is no "copy module": a `resources/` folder of strings is copy that
 * skipped the catalogue.
 *
 * @param context - The ESLint rule context.
 * @returns True when the linted file holds content rather than authoring.
 */
export const isContentFile = (context: AnyContext): boolean => {
  const file = fileOf(context)
  return inSlot(context, "fe.modules.i18n", "fe.package.i18n") && file.endsWith(".json")
}
