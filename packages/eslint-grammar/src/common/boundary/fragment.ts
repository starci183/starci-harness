import type { Rule } from "eslint"
import { isGrammarFragment } from "../../shared/fragment.ts"
import { globalReferences, isProductSource } from "../../shared/scope.ts"
import { defineFamilyRules, defineRule } from "../../lib/rule-contract.ts"
import type { Node } from "../../lib/types.ts"
/**
 * `fragment-css-import`: the stylesheet of a region, `<name>.fragment.css`, is loaded by the module that renders the `<Fragment>`, or, for the one sheet
 * beside `globals.css`, by the root layout. The other right way, a stylesheet beside any component, is not ours: outside a region the look is the Grammar's.
 * What the sheet may hold is stylelint's to say (`starci/fragment-scope`).
 */

/** The query or hash a bundler import may carry after a stylesheet path. */
const SUFFIX = /[?#].*$/u

/** True for the specifier of a Fragment stylesheet: `<kebab-name>.fragment.css`, any folder in front. */
const isFragmentStylesheet = (specifier: unknown): specifier is string => typeof specifier === "string" && /(?:^|\/)[^/]+\.fragment\.css$/u.test(specifier.replace(SUFFIX, ""))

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
  "fragment-css-import": fragmentCssImport,
}

defineFamilyRules(rules, "contexts/ui/screen.md")

