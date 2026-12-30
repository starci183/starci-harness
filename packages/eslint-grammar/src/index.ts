/**
 * The Grammar lint: the Grammar API rules every grammar is held to (renderer use, anatomy, composition, spacing, size, states, the Fragment law,
 * vendor and grammar boundaries), versioned with the Grammar line that owns their vocabulary. One package for every family: a grammar changes
 * paint inside its scope and judges nothing differently, and the family is the one the app's hfs view selects.
 */
import { noted } from "./shared/foreign.ts"
import type { ESLint, Linter, Rule } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { SOURCE_FILES, linterOptions as canonLinterOptions, scopeToPackages } from "./shared/config-scope.ts"
import { rules as appShellRules } from "./layout/app-shell.ts"
import { rules as avatarRowUsesGroupRules } from "./row/avatar-row-uses-group.ts"
import { rules as brandThemePropsRules } from "./surface/brand-theme-props.ts"
import { rules as buttonArrowRules } from "./control/button-arrow.ts"
import { rules as cardContentRules } from "./surface/card-content.ts"
import { rules as cardIsObjectRules } from "./surface/card-is-object.ts"
import { rules as choiceControlsRules } from "./control/choice-controls.ts"
import { rules as fragmentRules } from "./boundary/fragment.ts"
import { rules as fragmentReasonFormRules } from "./boundary/fragment-reason-form.ts"
import { rules as drawingRules } from "./art/drawing.ts"
import { rules as foldShapeRules } from "./surface/fold-shape.ts"
import { rules as fieldLabelRules } from "./control/field-label.ts"
import { rules as gapProximityRules } from "./layout/gap-proximity.ts"
import { rules as grammarBoundaryRules } from "./boundary/grammar-boundary.ts"
import { rules as iconRules } from "./art/icon.ts"
import { rules as layoutTwoAxisRules } from "./layout/layout-two-axis.ts"
import { rules as linkLookRules } from "./control/link-look.ts"
import { rules as linkPlacementRules } from "./control/link-placement.ts"
import { rules as illustrationAssetSlotRules } from "./art/illustration-asset-slot.ts"
import { rules as mediaRules } from "./art/media.ts"
import { rules as menuEntriesRules } from "./row/menu-entries.ts"
import { rules as noHandBuiltLookalikeRules } from "./boundary/no-hand-built-lookalike.ts"
import { rules as noRawScrollRules } from "./layout/no-raw-scroll.ts"
import { rules as noRawSpacingStyleRules } from "./layout/no-raw-spacing-style.ts"
import { rules as noRawTypeSizeRules } from "./type/no-raw-type-size.ts"
import { rules as oneControlSizeRules } from "./control/one-control-size.ts"
import { rules as outlineIconsRules } from "./art/outline-icons.ts"
import { rules as pageRules } from "./layout/page.ts"
import { rules as pageBreadcrumbsRules } from "./layout/page-breadcrumbs.ts"
import { rules as paneRules } from "./surface/pane.ts"
import { rules as rowTitleLinkRules } from "./row/row-title-link.ts"
import { rules as rowsInCardRules } from "./row/rows-in-card.ts"
import { rules as noCardLeadDescriptionRules } from "./surface/no-card-lead-description.ts"
import { rules as noGrammarInternalsRules } from "./boundary/no-grammar-internals.ts"
import { rules as noComponentReachRules } from "./boundary/no-component-reach.ts"
import { rules as noNestedLabelRules } from "./control/no-nested-label.ts"
import { rules as sectionHeadActionRules } from "./layout/section-head-action.ts"
import { rules as siteTypeRoleRules } from "./type/site-type-role.ts"
import { rules as sameLineSizeRules } from "./row/same-line-size.ts"
import { rules as surfaceCardRules } from "./surface/surface-card.ts"
import { rules as surfaceDepthRules } from "./surface/surface-depth.ts"
import { rules as surfaceInSurfaceRules } from "./surface/surface-in-surface.ts"
import { rules as typeNestingRules } from "./type/type-nesting.ts"
import { rules as tabsRules } from "./layout/tabs.ts"
import { rules as tableCellTypeRules } from "./type/table-cell-type.ts"
import { rules as textRules } from "./type/text-rules.ts"
import { rules as tokensRules } from "./surface/tokens.ts"
import { rules as vendorRules } from "./boundary/vendor-boundary.ts"
import { fragmentContext } from "./shared/fragment.ts"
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

/** A rule that leaves the code of a `<Fragment>` region alone (`fragmentContext` of the universal canon). */
const WRAPPED = new WeakSet<Rule.RuleModule>()
const exemptFragment = (rule: Rule.RuleModule): Rule.RuleModule => {
  if (WRAPPED.has(rule)) return rule
  WRAPPED.add(rule)
  const create = rule.create
  rule.create = (context) => create.call(rule, fragmentContext(context))
  return rule
}

/** The rules that judge the `<Fragment>` element itself (its reason), the stylesheet a region loads, Grammar internals, component reach, or hand-built Grammar lookalikes inside Fragments, and so are not wrapped. */
const JUDGES_FRAGMENT_ITSELF: ReadonlySet<string> = new Set(["fragment-has-reason", "fragment-reason-form", "fragment-css-import", "no-grammar-internals", "no-component-reach", "no-hand-built-lookalike", "brand-theme-props"])

const DECLARED: readonly { readonly law: string; readonly rules: Readonly<Record<string, Rule.RuleModule>> }[] = [
  { law: "fragment", rules: fragmentRules },
  { law: "fragment-reason-form", rules: fragmentReasonFormRules },
  { law: "app-shell", rules: appShellRules },
  { law: "avatar-row-uses-group", rules: avatarRowUsesGroupRules },
  { law: "brand-theme-props", rules: brandThemePropsRules },
  { law: "button-arrow", rules: buttonArrowRules },
  { law: "card-content", rules: cardContentRules },
  { law: "card-is-object", rules: cardIsObjectRules },
  { law: "choice-controls", rules: choiceControlsRules },
  { law: "drawing", rules: drawingRules },
  { law: "field-label", rules: fieldLabelRules },
  { law: "fold-shape", rules: foldShapeRules },
  { law: "gap-proximity", rules: gapProximityRules },
  { law: "grammar-boundary", rules: grammarBoundaryRules },
  { law: "icon", rules: iconRules },
  { law: "layout-two-axis", rules: layoutTwoAxisRules },
  { law: "link-look", rules: linkLookRules },
  { law: "link-placement", rules: linkPlacementRules },
  { law: "illustration-asset-slot", rules: illustrationAssetSlotRules },
  { law: "media", rules: mediaRules },
  { law: "menu-entries", rules: menuEntriesRules },
  { law: "no-hand-built-lookalike", rules: noHandBuiltLookalikeRules },
  { law: "no-raw-scroll", rules: noRawScrollRules },
  { law: "no-raw-spacing-style", rules: noRawSpacingStyleRules },
  { law: "no-raw-type-size", rules: noRawTypeSizeRules },
  { law: "one-control-size", rules: oneControlSizeRules },
  { law: "outline-icons", rules: outlineIconsRules },
  { law: "page", rules: pageRules },
  { law: "page-breadcrumbs", rules: pageBreadcrumbsRules },
  { law: "pane", rules: paneRules },
  { law: "row-title-link", rules: rowTitleLinkRules },
  { law: "same-line-size", rules: sameLineSizeRules },
  { law: "rows-in-card", rules: rowsInCardRules },
  { law: "no-card-lead-description", rules: noCardLeadDescriptionRules },
  { law: "no-grammar-internals", rules: noGrammarInternalsRules },
  { law: "no-component-reach", rules: noComponentReachRules },
  { law: "no-nested-label", rules: noNestedLabelRules },
  { law: "section-head-action", rules: sectionHeadActionRules },
  { law: "site-type-role", rules: siteTypeRoleRules },
  { law: "surface-card", rules: surfaceCardRules },
  { law: "surface-depth", rules: surfaceDepthRules },
  { law: "surface-in-surface", rules: surfaceInSurfaceRules },
  { law: "tabs", rules: tabsRules },
  { law: "table-cell-type", rules: tableCellTypeRules },
  { law: "text-rules", rules: textRules },
  { law: "type-nesting", rules: typeNestingRules },
  { law: "tokens", rules: tokensRules },
  { law: "vendor-boundary", rules: vendorRules },
]

/**
 * Each law's rules as published: every rule but the two that judge the Fragment element and its stylesheet leaves the code of a `<Fragment>` region alone, and an import whose
 * every use is inside one (`fragment.mjs` of the universal canon). Code outside a region is judged as before.
 */
const CONTRIBUTIONS: readonly { readonly law: string; readonly rules: Readonly<Record<string, Rule.RuleModule>> }[] = DECLARED.map(({ law, rules }) => ({
  law,
  rules: Object.fromEntries(Object.entries(rules).map(([name, rule]): [string, Rule.RuleModule] => [name, JUDGES_FRAGMENT_ITSELF.has(name) ? rule : exemptFragment(rule)])),
}))

/** Each concrete Grammar law has one gathered owner. */
export const lawOwners: readonly string[] = CONTRIBUTIONS.map(({ law }) => law)

/** Preserve declarations before gathering so duplicate rule names remain observable. */
export const ruleDeclarations: readonly { readonly law: string; readonly name: string }[] = CONTRIBUTIONS.flatMap(({ law, rules }) => Object.keys(rules).map((name) => ({ law, name })))

/** The law that owns each published rule ID. */
export const ruleOwners: Readonly<Record<string, string>> = Object.fromEntries(ruleDeclarations.map(({ law, name }): [string, string] => [name, law]))

/** Every rule of the selected family contract. */
export const rules: Readonly<Record<string, Rule.RuleModule>> = Object.fromEntries(CONTRIBUTIONS.flatMap(({ rules }) => Object.entries(rules)))

/** Every family rule runs at error, with no consumer override surface. */
export const recommended: Readonly<Record<string, "error">> = Object.fromEntries(Object.keys(rules).map((name): [string, "error"] => [`starci-grammar/${name}`, "error"]))

/** The failure-code guidance of every rule. */
export const why: Readonly<Record<string, { readonly code: string; readonly en: string; readonly fix: string }>> = familyWhy

/** The linter options of the universal canon: no inline configuration, no unused disable directive. */
export const linterOptions: Readonly<Linter.LinterOptions> = canonLinterOptions

// every rule runs under its own name, so what it reads through shared/foreign.ts is written down for it
noted(rules)

const plugin: ESLint.Plugin = { meta: { name: "@starci/eslint-grammar" }, rules }
export default plugin

/** The families the lint serves: a family adds no rule of its own. */
const SERVED_FAMILIES: readonly string[] = Object.freeze(["core", "offset-pop"])

/**
 * Add the complete Grammar contract to the universal front-end flat config; the family is the one the view selects.
 * @param input - The selected FE slot view.
 * @returns A typed source block with every family rule at error.
 */
export const grammarConfig: (input: { readonly hfs: GrammarHfsView }) => Linter.Config[] = ({ hfs }: { readonly hfs?: GrammarHfsView } = {}) => {
  if (!hfs || typeof hfs.slotOf !== "function" || typeof hfs.repoRoot !== "string" || hfs.profile !== "fe") {
    throw new Error("grammarConfig needs the FE view from loadHfs(import.meta.url)")
  }
  if (!SERVED_FAMILIES.includes(hfs.grammar)) {
    throw new Error(`grammarConfig does not serve the selected Grammar ${hfs.grammar}`)
  }
  const missing = Object.keys(rules).filter((name) => recommended[`starci-grammar/${name}`] !== "error")
  if (missing.length) throw new Error(`grammarConfig requires every family rule at error: ${missing.join(", ")}`)
  return [{
    files: [...SOURCE_FILES],
    languageOptions: {
      parser: tsParser,
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { projectService: true, tsconfigRootDir: hfs.repoRoot, ecmaFeatures: { jsx: true } },
    },
    linterOptions: { ...linterOptions },
    plugins: { "starci-grammar": plugin },
    settings: { starci: { hfs } },
    rules: { ...recommended },
  }]
}

/**
 * The Grammar rules for the front-end files of an app's root workspace packages (every `.tsx` file and the slots the project declares `lint: "fe"`, ext/manifest.json packages):
 * the config of `grammarConfig` over the package view (`loadPackagesHfs` of the universal canon), narrowed to those files, so a root
 * package draws with the Grammar's components alone under the very laws of the front end (contexts/code/fe/folder/package-draws.yaml).
 * @param input - The package view of the app root.
 * @returns A typed source block with every family rule at error over the package files.
 */
export const grammarPackagesConfig: typeof grammarConfig = (input) => scopeToPackages(grammarConfig(input), input.hfs)

// The result cache of `starci app check --gate lint` (contexts/lane/cache/what.yaml) reads the disk inputs the family rules declare.
export { crossFileInputs } from "./lib/cross-file-inputs.ts"
export type { CrossFileInput } from "./lib/cross-file-inputs.ts"

// The audit inventory of every `<Fragment reason="...">` region: a report, never a finding (the fragment inventory script prints it).
export { fragmentInventory, fragmentUsesOf, formatFragmentInventory } from "./lib/fragment-inventory.ts"
export type { FragmentUse } from "./lib/fragment-inventory.ts"

// The Fragment-only library names and the Fragment stylesheet specifier test (the specs and the inventory read them).
export { fragmentOnlyConcern, isFragmentStylesheet } from "./boundary/fragment.ts"
