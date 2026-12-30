import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/utils"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
/**
 * Vendor ownership rules for the traditional React component hierarchy.
 *
 * Vendor primitives stay behind named leaves or mechanics branches. This boundary is deliberately
 * independent of product composition protocols; ordinary React children and props remain valid.
 */

import { isComponentFile, kindOfFile, roleOfFile } from "../shared/scope.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"

/** The layers that may hold vendor mechanics: leaves and branches. */
const MECHANICS_LAYERS = new Set<string | null>(["leaves", "branches"])

/** The vendor's package, whose primitives and whose toast an app reaches through the Grammar. */
const VENDOR = "@heroui/react"

/** HeroUI's toast by any of its names: the imperative `toast`, `Toast`, `ToastProvider`, `ToastQueue` and the parts. */
const VENDOR_TOAST = /^toast/iu

/** The name an import or export specifier takes from its module, or null for a default or a namespace one. */
const takenName = (specifier: TSESTree.ImportDeclaration["specifiers"][number] | TSESTree.ExportNamedDeclaration["specifiers"][number]): string | null => {
  if (specifier.type !== "ImportSpecifier" && specifier.type !== "ExportSpecifier") return null
  const name = specifier.type === "ImportSpecifier" ? specifier.imported : specifier.local
  return name.type === "Identifier" ? name.name : String(name.value)
}

/**
 * Keep HeroUI mechanics inside leaves, branches, and styling-owner modules (the `styles` file of a component), and its toast out of the app
 * altogether: a second toast has another look, stands behind an open dialog and covers what the Grammar's `Toaster` keeps free.
 */
export const vendorPrimitiveHasNamedOwner: Rule.RuleModule = defineRule({
  meta: { type: "problem", docs: { description: "HeroUI primitives have a named component or styling owner." }, schema: [], messages: {
    owner: "Import HeroUI primitives from a named leaf, mechanics branch, or colocated classNames module.",
    toast: "An app's toast is the Grammar's, never HeroUI's: write with `toastQueue.add(...)` in `modules/toast` and mount the one `Toaster` in the app's providers, both from `@starci/grammar/common` (contexts/code/fe/form/toast.yaml).",
  } },
  create(context) {
    const ownsMechanics = !isComponentFile(context) || MECHANICS_LAYERS.has(kindOfFile(context)) || roleOfFile(context) === "styles"
    const judge = (node: TSESTree.ImportDeclaration | TSESTree.ExportNamedDeclaration): void => {
      if (node.source?.value !== VENDOR) return
      if (node.specifiers.some((specifier) => VENDOR_TOAST.test(takenName(specifier) ?? ""))) context.report({ node, messageId: "toast" })
      else if (node.type === "ImportDeclaration" && !ownsMechanics) context.report({ node, messageId: "owner" })
    }
    return { ImportDeclaration: judge, ExportNamedDeclaration: judge }
  },
})

export const rules: Record<string, Rule.RuleModule> = leavesFragments({
  "vendor-primitive-has-named-owner": vendorPrimitiveHasNamedOwner,
})

defineFamilyRules(rules, "contexts/hfs/rule/fe-ui/fe-vendor-boundary.yaml")

export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
