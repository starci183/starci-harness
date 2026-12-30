/**
 * The rule that holds `contexts/code/fe/folder/`: a module exports names, never a runtime namespace.
 */

import type { TSESTree } from "@typescript-eslint/utils"
import { defineRule, type Rules, type Recommended } from "../lib/rule.ts"

// -- contexts/code/fe/naming/unit-exports.yaml -----------------------------------------------------

/** Members that make an object literal look like a component family rather than data. */
const looksLikeComponentMember = (name: string): boolean => /^[A-Z]/.test(String(name))

/** A folder exports a family, never one runtime object standing in for a namespace. */
export const noRuntimeNamespace = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A component family is exported as members, not as one runtime object." },
    schema: [],
    messages: {
      namespace:
        "`{{name}}` is a runtime namespace: one object holding {{members}}. It bundles as a single unit, so a call site importing one member links them all and nothing can be dropped from the build. Export the members directly - the dotted call site is a convenience the bundler pays for.",
    },
  },
  create(context) {
    return {
      ExportNamedDeclaration(node) {
        const declaration = node.declaration
        if (!declaration || declaration.type !== "VariableDeclaration") return
        for (const one of declaration.declarations) {
          const name = one.id.type === "Identifier" ? one.id.name : undefined
          const init = one.init && one.init.type === "TSAsExpression" ? one.init.expression : one.init
          if (!name || !/^[A-Z]/.test(name) || !init || init.type !== "ObjectExpression") continue
          const members = init.properties
            .filter((property): property is TSESTree.ObjectExpressionProperty => property.type === "Property" && !property.computed)
            .map((property) => (property.key.type === "Identifier" ? property.key.name : null))
            .filter((member): member is string => Boolean(member))
          if (members.length < 2 || !members.every(looksLikeComponentMember)) continue
          context.report({ node: one.id, messageId: "namespace", data: { name, members: members.join(", ") } })
        }
      },
    }
  },
})

export const rules: Rules = {
  "no-runtime-namespace": noRuntimeNamespace,
}

/**
 * The level this law asks for, as the plugin's own opinion.
 *
 * A consuming repository's `eslint.config.mjs` stays the authority on what is actually switched on.
 * `export-matches-folder` is the one worth adopting at `warn` first in an existing tree: it fires
 * on every folder whose convention predates the rule, and that count is a migration rather than a
 * defect.
 */
export const recommended: Recommended = Object.fromEntries(Object.keys(rules).map((name) => [`starci-fe/${name}`, "error" as const]))
