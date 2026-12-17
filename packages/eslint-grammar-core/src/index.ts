/**
 * The core Grammar's lint. The core grammar changes paint inside its scope and judges nothing differently, so this package adds no rule:
 * it is the Common lint (`@starci/eslint-grammar-common`) with the `core` family selected, and it re-exports Common's rules, levels,
 * guidance and Fragment inventory unchanged, so a rule id and its level are the same in every grammar.
 */
import { commonGrammarConfig, commonGrammarPackagesConfig } from "@starci/eslint-grammar-common"

export {
  default,
  COUNTING,
  crossFileInputs,
  formatFragmentInventory,
  fragmentInventory,
  fragmentUsesOf,
  lawOwners,
  linterOptions,
  recommended,
  ruleDeclarations,
  ruleOwners,
  rules,
  why,
} from "@starci/eslint-grammar-common"
export type { CrossFileInput, FragmentUse, GrammarFamilyId, GrammarHfsView } from "@starci/eslint-grammar-common"

/**
 * Add the Common contract to the universal front-end flat config, with the `core` family selected.
 * @param input - The selected FE slot view; its `grammar` must be `core`.
 * @returns A typed source block with every rule at error (the counting cohort at warn).
 */
export const coreGrammarConfig: typeof commonGrammarConfig = ({ hfs, family = "core" }) => commonGrammarConfig({ hfs, family })

/**
 * The same rules for the front-end files of an app's root workspace packages.
 * @param input - The package view of the app root.
 * @returns The core family's rules over the package files.
 */
export const coreGrammarPackagesConfig: typeof commonGrammarPackagesConfig = ({ hfs, family = "core" }) => commonGrammarPackagesConfig({ hfs, family })
