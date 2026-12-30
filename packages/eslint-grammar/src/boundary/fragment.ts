import type { Rule } from "eslint"
import type { TSESTree } from "@typescript-eslint/types"
import { isGrammarFragment } from "../shared/fragment.ts"
import { globalReferences, isProductSource } from "../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../lib/rule-contract.ts"
import type { Node } from "../lib/types.ts"
import { leavesFragments } from "../lib/leaves-fragments.ts"
/**
 * The Fragment law: `<Fragment reason="...">` is the one sanctioned place where anything goes (any markup, any class name, any
 * library) because no Grammar component fits, so it always says why. `reason` is a non-empty string literal such as
 * `"workflow graph editor"`, and it serves the lint and the inventory (a Fragment renders no element, so there is nothing to stamp).
 *
 * WHAT IT READS. A Grammar `Fragment` element (`Fragment`, its import alias such as `GrammarFragment`, or `<ns>.Fragment`; never React's Fragment or `<>`) whose `reason` attribute is missing, is not a string literal (a literal, or an
 * expression container holding a string literal or a template without substitutions), or is blank. An element with a spread
 * attribute is not judged (the spread may carry the reason).
 *
 * THE OTHER HALF. Every other rule of this plugin leaves a Fragment subtree alone (`leavesFragments` of `lib/leaves-fragments.ts`, which each law module publishes through: nothing inside is
 * reported, nor an import whose every use is inside). The rules that judge the `<Fragment>` element itself (`fragment-has-reason`) or the stylesheet a
 * region loads (`fragment-css-import`) are not wrapped. The inventory of every use is `lib/fragment-inventory.ts`, a report and never an error.
 *
 * ALL FRAGMENT LAW LIVES HERE (Common owns it, so it holds in every grammar): the reason, the libraries a region alone may import
 * (`fragment-only-library`) and who may import a `*.fragment.css` sheet (`fragment-css-import`). The region detection they share (`isGrammarFragment`,
 * `fragmentContext`, the same-file helper and constant exemption) is `shared/fragment.ts` (`@starci/eslint-grammar/lib/fragment.mjs`): Common is
 * the base, and the canon imports it for its own laws that leave a region alone.
 *
 * WHERE IT APPLIES. Product source (`isProductSource`).
 */

/** The statically known text of an attribute value; null when it is computed. */
const literalText = (value: TSESTree.JSXAttribute["value"]): string | null => {
  if (value === null) return null
  const node = value.type === "JSXExpressionContainer" ? value.expression : value
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0]?.value.cooked ?? ""
  return null
}

/** A Fragment region always says why no Grammar component fits. */
export const fragmentHasReason: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A Fragment region names its reason, a non-empty string literal saying why no Grammar component fits." },
    schema: [],
    messages: {
      reason:
        "`<Fragment>` needs `reason=\"...\"`, a non-empty string saying why no Grammar component fits (for example \"workflow graph editor\"). Fragment is a last resort and the reason is the audit trail: name it, or compose a Grammar component instead.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    return {
      JSXOpeningElement(node) {
        if (node.parent.type !== "JSXElement" || !isGrammarFragment(context, node.parent)) return
        if (node.attributes.some((entry) => entry.type === "JSXSpreadAttribute")) return
        const reason = node.attributes.find((entry): entry is TSESTree.JSXAttribute => entry.type === "JSXAttribute" && entry.name.type === "JSXIdentifier" && entry.name.name === "reason")
        const text = reason === undefined ? null : literalText(reason.value)
        if (text === null || text.trim() === "") context.report({ node, messageId: "reason" })
      },
    }
  },
})

/** The packages and package scopes only a Fragment region may use, with the concern each belongs to. */
const FRAGMENT_ONLY: readonly { readonly test: RegExp; readonly concern: string }[] = [
  { test: /^(?:motion|framer-motion)(?:\/|$)/u, concern: "motion" },
  { test: /^(?:@xyflow\/react|reactflow|react-flow-renderer|@reactflow\/[^/]+)(?:\/|$)/u, concern: "graph" },
]

/** The concern of a Fragment-only module specifier, or null. */
export const fragmentOnlyConcern = (specifier: unknown): string | null => {
  if (typeof specifier !== "string") return null
  return FRAGMENT_ONLY.find(({ test }) => test.test(specifier))?.concern ?? null
}

/**
 * The Fragment-only libraries law: a motion library, a graph or flow toolkit and the other animation libraries are not part of the
 * front-end stack of an app that draws with the Grammar. The Grammar's own transitions are CSS driven by its tokens and its
 * graph-shaped drawings are not Grammar components, so an app that needs either writes it inside a `<Fragment reason="...">`
 * region (`@starci/grammar`), where any library may be used, and nowhere else.
 *
 * WHAT IT READS. An import (static, re-export, dynamic `import()` or `require`) of `motion`, `motion/*`, `framer-motion`, `@xyflow/react`,
 * `reactflow`, `@reactflow/*` and `react-flow-renderer`. An import whose every use sits inside a Fragment region of the same file is not a
 * finding (the Fragment context drops it), nor is a type-only import (`import type`), which carries no behaviour.
 */
export const fragmentOnlyLibrary: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A motion library or a graph toolkit is imported only for use inside a Fragment region." },
    schema: [],
    messages: {
      library:
        "`{{name}}` is a {{concern}} library. The Grammar draws motion with CSS transitions its tokens drive and draws no graphs, so an app that needs {{concern}} code writes it inside `<Fragment reason=\"...\">` (`@starci/grammar`), where any library may be used, and uses the import there only: every use of `{{name}}` must sit inside the Fragment region (or a same-file component that only that region renders).",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const judge = (node: Node, specifier: unknown): void => {
      const concern = fragmentOnlyConcern(specifier)
      if (concern !== null) context.report({ node, messageId: "library", data: { name: String(specifier), concern } })
    }
    return {
      ImportDeclaration(node) {
        if (node.importKind === "type") return
        judge(node, node.source.value)
      },
      ExportNamedDeclaration(node) {
        if (node.source && node.exportKind !== "type") judge(node, node.source.value)
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type") judge(node, node.source.value)
      },
      ImportExpression(node) {
        if (node.source.type === "Literal") judge(node, node.source.value)
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "require" || node.arguments[0]?.type !== "Literal") return
        if (globalReferences(context, new Set(["require"])).includes(node.callee)) judge(node, node.arguments[0].value)
      },
    }
  },
})

/** The query or hash a bundler import may carry after a stylesheet path. */
const SUFFIX = /[?#].*$/u

/** True for the specifier of a Fragment stylesheet: `<kebab-name>.fragment.css`, any folder in front. */
export const isFragmentStylesheet = (specifier: unknown): specifier is string => typeof specifier === "string" && /(?:^|\/)[^/]+\.fragment\.css$/u.test(specifier.replace(SUFFIX, ""))

/**
 * The app's root-segment layout: `src/app/layout.(tsx|ts|jsx|js)`, or the layout of the one top-level dynamic segment (`src/app/[locale]/layout.tsx`).
 * It is where `globals.css` is loaded, so it may load the app-wide Fragment sheet that sits in `src/app/` beside the globals.
 */
const isRootLayout = (file: string): boolean => /(?:^|\/)src\/app\/(?:\[[^/\]]+\]\/)?layout\.(?:tsx|ts|jsx|js)$/u.test(file.replaceAll("\\", "/"))

/** True when a specifier names a Fragment sheet in `src/app/` itself, from a root-segment layout at `app/` (`./x`) or at `app/[segment]/` (`../x`), or by the alias (`@/app/x`). */
const isAppSheet = (specifier: string, file: string): boolean => {
  const path = specifier.replace(SUFFIX, "")
  if (/^@\/app\/[^/]+\.fragment\.css$/u.test(path)) return true
  const nested = /\/src\/app\/\[[^/\]]+\]\/layout\./u.test(file.replaceAll("\\", "/"))
  return new RegExp(String.raw`^${nested ? "\\.\\./" : "\\./"}[^/]+\.fragment\.css$`, "u").test(path)
}

/** A Fragment stylesheet is loaded only by the module that renders a Grammar Fragment (or, for the shared sheet beside `globals.css`, by the root layout). */
export const fragmentCssImport: Rule.RuleModule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A `*.fragment.css` file is imported only by a module that renders a Grammar Fragment, or by the root-segment layout for the sheet of `src/app/`." },
    schema: [],
    messages: {
      owner:
        "`{{path}}` is a Fragment stylesheet: its CSS belongs to a `<Fragment reason=\"...\">` region of `@starci/grammar`, so only a module that renders one imports it (its classes are used inside that region). The one app-wide sheet, `src/app/site.fragment.css`, is imported by the root-segment layout (`src/app/layout.tsx` or `src/app/[locale]/layout.tsx`) instead. Move the import to the module that renders the region, or compose a Grammar component and drop the stylesheet.",
    },
  },
  create(context) {
    if (!isProductSource(context)) return {}
    const imports: { readonly node: Node; readonly path: string }[] = []
    let renders = false
    const layout = isRootLayout(context.filename)
    const collect = (node: Node, specifier: unknown): void => {
      if (isFragmentStylesheet(specifier)) imports.push({ node, path: specifier })
    }
    return {
      ImportDeclaration(node) {
        collect(node, node.source.value)
      },
      ExportNamedDeclaration(node) {
        if (node.source) collect(node, node.source.value)
      },
      ExportAllDeclaration(node) {
        collect(node, node.source.value)
      },
      ImportExpression(node) {
        if (node.source.type === "Literal") collect(node, node.source.value)
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "require" || node.arguments[0]?.type !== "Literal") return
        if (globalReferences(context, new Set(["require"])).includes(node.callee)) collect(node, node.arguments[0].value)
      },
      JSXElement(node) {
        if (isGrammarFragment(context, node)) renders = true
      },
      "Program:exit"() {
        if (renders) return
        for (const entry of imports) {
          // the root-segment layout loads only a sheet of `src/app/`, beside `globals.css`: `./site.fragment.css`
          if (layout && isAppSheet(entry.path, context.filename)) continue
          context.report({ node: entry.node, messageId: "owner", data: { path: entry.path } })
        }
      },
    }
  },
})

/** The rules this law contributes to the plugin. */
export const rules: Record<string, Rule.RuleModule> = {
  "fragment-has-reason": fragmentHasReason,
  ...leavesFragments({ "fragment-only-library": fragmentOnlyLibrary }),
  "fragment-css-import": fragmentCssImport,
}

defineFamilyRules(rules, "contexts/code/fe/ui/compose-grammar.yaml")

/** Every rule of this law is an error. */
export const recommended: Record<string, "error"> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))
