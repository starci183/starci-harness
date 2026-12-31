/**
 * The Grammar lint: whatever judges an element, a class, a colour, a type size or a look of the app that draws with `@starci/grammar`. One package in
 * three parts: `common` holds every family, `core` and `offset-pop` add what speaks of their own look. The app's hfs view selects the family.
 */
import type { ESLint, Linter, Rule } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { SOURCE_FILES, linterOptions as canonLinterOptions, scopeToPackages } from "./shared/config-scope.ts"
import { common } from "./common/index.ts"
import { core } from "./core/index.ts"
import { offsetPop } from "./offset-pop/index.ts"
import type { Law } from "./lib/part.ts"
import { why as familyWhy } from "./lib/why.ts"

/** The Grammar families the lint serves. */
export type GrammarFamilyId = "core" | "offset-pop"

/** The FE slot view `loadHfs(import.meta.url)` gives, as the factory reads it. */
export type GrammarHfsView = {
  readonly repoRoot: string
  readonly profile: "fe"
  /** The selected family id: `core` or `offset-pop`. */
  readonly grammar: GrammarFamilyId
  readonly slotOf: (file: string) => string | null
}

/** What each family adds to the common part. */
export const familyParts: Readonly<Record<GrammarFamilyId, readonly Law[]>> = { core, "offset-pop": offsetPop }

/** The laws one family runs: the common ones and its own. */
export const lawsOf = (family: GrammarFamilyId): readonly Law[] => [...common, ...familyParts[family]]

/** Every law of the package, each in exactly one part. */
const LAWS: readonly Law[] = [...common, ...Object.values(familyParts).flat()]

/** Each concrete Grammar law has one gathered owner. */
export const lawOwners: readonly string[] = LAWS.map(({ law }) => law)

/** Preserve declarations before gathering so duplicate rule names remain observable. */
export const ruleDeclarations: readonly { readonly law: string; readonly name: string }[] = LAWS.flatMap(({ law, rules }) => Object.keys(rules).map((name) => ({ law, name })))

/** The law that owns each published rule ID. */
export const ruleOwners: Readonly<Record<string, string>> = Object.fromEntries(ruleDeclarations.map(({ law, name }): [string, string] => [name, law]))

/** Every rule of the package. */
export const rules: Readonly<Record<string, Rule.RuleModule>> = Object.fromEntries(LAWS.flatMap(({ rules }) => Object.entries(rules)))

/** Every family rule runs at error, with no consumer override surface. */
export const recommended: Readonly<Record<string, "error">> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))

/** The failure-code guidance of every rule. */
export const why: Readonly<Record<string, { readonly code: string; readonly en: string; readonly fix: string }>> = familyWhy

/** The linter options of the universal canon: no inline configuration, no unused disable directive. */
export const linterOptions: Readonly<Linter.LinterOptions> = canonLinterOptions

const plugin: ESLint.Plugin = { meta: { name: "@starci/eslint-grammar" }, rules }
export default plugin

/**
 * Add the complete Grammar contract to the universal front-end flat config; the family is the one the view selects.
 * @param input - The selected FE slot view.
 * @returns A source block with every family rule at error; no TypeScript program is built, each rule judges one file from that file.
 */
export const grammarConfig: (input: { readonly hfs: GrammarHfsView }) => Linter.Config[] = ({ hfs }: { readonly hfs?: GrammarHfsView } = {}) => {
  if (!hfs || typeof hfs.slotOf !== "function" || typeof hfs.repoRoot !== "string" || hfs.profile !== "fe") {
    throw new Error("grammarConfig needs the FE view from loadHfs(import.meta.url)")
  }
  if (!Object.hasOwn(familyParts, hfs.grammar)) {
    throw new Error(`grammarConfig does not serve the selected Grammar ${hfs.grammar}`)
  }
  return [{
    files: [...SOURCE_FILES],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    linterOptions: { ...linterOptions },
    plugins: { "starci-grammar": plugin },
    settings: { starci: { hfs } },
    rules: Object.fromEntries(lawsOf(hfs.grammar).flatMap(({ rules }) => Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))),
  }]
}

/**
 * The Grammar rules for the front-end files of an app's root workspace packages (every `.tsx` file and the slots the project declares `lint: "fe"`, ext/manifest.json packages):
 * the config of `grammarConfig` over the package view (`loadPackagesHfs` of the universal canon), narrowed to those files, so a root
 * package draws with the Grammar's components alone under the very laws of the front end (contexts/code/fe.md).
 * @param input - The package view of the app root.
 * @returns A source block with every family rule at error over the package files.
 */
export const grammarPackagesConfig: typeof grammarConfig = (input) => scopeToPackages(grammarConfig(input), input.hfs)

// The audit inventory of every `<Fragment reason="...">` region: a report, never a finding (the fragment inventory script prints it).
export { fragmentInventory, fragmentUsesOf, formatFragmentInventory } from "./lib/fragment-inventory.ts"
export type { FragmentUse } from "./lib/fragment-inventory.ts"

// The Fragment stylesheet specifier test (the specs and the inventory read them).
export { isFragmentStylesheet } from "./common/boundary/fragment.ts"
