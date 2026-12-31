/**
 * The rules that hold `contexts/code/fe.md` and `contexts/code/be.md`.
 *
 * Two spellings, both of which work, which is exactly why they are rules: nothing corrects the
 * second one, so a file written on a Tuesday reads differently from its neighbour and every diff
 * afterwards carries noise that has nothing to do with the change.
 *
 * Neither rule can see intent, and both are deliberately narrow because of it. `prefer-arrow-export` fires on
 * shape alone - a module-level `function` - which is exact. `handler-on-prefix` fires on the `handle` prefix
 * alone, which catches the rename-at-the-boundary case and nothing else; a name that merely
 * describes an action is not its business.
 */

import { basename, isAbsolute, relative } from "node:path"
import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Recommended, type Rules } from "../lib/rule.ts"
import { NEXT_RESERVED_EXPORTS } from "../lib/next.ts"
import { inSlot, roleOfFile } from "../lib/scope.ts"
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

// -- contexts/code/be.md ----------------------------------------------

/** A module-level function is an arrow const, so nothing exists before the line that declares it. */
export const preferArrowExport = defineRule({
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
})

// -- contexts/code/fe.md ---------------------------------------------------

/** Something a reader triggers is named `onX`, so the name survives being passed. */
export const handlerOnPrefix = defineRule({
  meta: {
    type: "suggestion",
    docs: { description: "Handlers are named `onX`, not `handleX`." },
    schema: [],
    messages: {
      handle: "`{{name}}` is renamed at every boundary it crosses - the slot is `on`, the DOM attribute is `onClick`, and the props type says `on{{rest}}`. Call it `on{{rest}}` at birth and the name is the same at the declaration, at the call site and in the type.",
    },
  },
  create(context) {
    const flag = (node: TSESTree.Node, name: string | TSESTree.JSXIdentifier | null | undefined): void => {
      // a namespaced attribute's name is a node, which never reads as `handleX`
      if (!name || typeof name !== "string" || !/^handle[A-Z]/.test(name)) return
      context.report({ node, messageId: "handle", data: { name, rest: name.slice("handle".length) } })
    }
    return {
      VariableDeclarator(node) {
        if (node.id && node.id.type === "Identifier") flag(node.id, node.id.name)
      },
      JSXAttribute(node) {
        if (node.name) flag(node.name, node.name.name)
      },
      TSPropertySignature(node) {
        if (node.key && node.key.type === "Identifier") flag(node.key, node.key.name)
      },
    }
  },
})

// -- machine-only identity -------------------------------------------------------------------------

/** A const introduces a value; it does not merely give an existing identifier a second name. */
export const noDirectConstAlias = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A const must not be a direct identifier-to-identifier alias." },
    schema: [],
    messages: {
      alias:
        "`const {{alias}} = {{original}}` gives one value two names without adding behavior. Use `{{original}}` directly, or make `{{alias}}` the result of the transformation it claims to represent.",
    },
  },
  create(context) {
    // A route segment file (slot `fe.route`, a role: page, layout, route, ...) is the one place Next dictates the exported name; `export const generateMetadata = x` is the contract.
    const segmentFile = inSlot(context, "fe.route") && roleOfFile(context) !== null
    return {
      VariableDeclarator(node) {
        if (node.parent?.kind !== "const") return
        if (node.id?.type !== "Identifier" || node.init?.type !== "Identifier") return
        if (segmentFile && NEXT_RESERVED_EXPORTS.has(node.id.name) && node.parent.parent?.type === "ExportNamedDeclaration") return
        context.report({
          node: node.id,
          messageId: "alias",
          data: { alias: node.id.name, original: node.init.name },
        })
      },
    }
  },
})

// -- versions ----------------------------------------------------------------------------------------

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
export const noVersionInName = defineRule({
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
})

export const rules = {
  "prefer-arrow-export": preferArrowExport,
  "handler-on-prefix": handlerOnPrefix,
  "no-direct-const-alias": noDirectConstAlias,
  "no-version-in-name": noVersionInName,
} satisfies Rules

/**
 * The level this law asks for, as the plugin's own opinion.
 *
 * A consuming repository's `eslint.config.mjs` stays the authority on what is actually switched on.
 * The rules here are mechanical and auto-correctable by hand in seconds, so a repository adopting
 * them with existing debt should burn the count down rather than live at `warn`.
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
