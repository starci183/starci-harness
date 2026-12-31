/**
 * The one flat config of a StarCi front end.
 *
 * A repository's `eslint.config.mjs` is managed by its template (`managed-file-drift`/`tool-config-local`/`rule-off-without-replacement`). Its template composes this universal
 * factory with the explicitly selected Grammar family's factory, passing the same HFS view to both.
 *
 * The factory owns everything else: which files are linted (the source of every app and every workspace package), the ignores, the linter options that make a disable comment impossible, every canon rule at `error`,
 * the React Hooks rules oxlint does not judge at `error`, and `settings.starci.hfs` - the slot view each path-scoped rule asks instead of a path
 * pattern. It takes no rule overrides, globs or ignores: there is no parameter through which a repository could weaken
 * the canon.
 *
 * ONE FILE AT A TIME. No TypeScript program is built and no rule opens a second file: a rule tells what it judges from the text of the file and from
 * its path (`@starci/eslint-grammar/lib/names.mjs`), and says in its head what that lets through. What needs types is oxlint's and the compiler's,
 * what needs the tree (folders, names, imports) is hfs's.
 */
import tsParser from "@typescript-eslint/parser"
import type { ESLint, Linter } from "eslint"
import { eslintPlugin } from "./eslint-boundary.ts"
import { isHfsView } from "./hfs.ts"
import type { Rules } from "./rule.ts"
import { PACKAGE_IGNORED, PACKAGE_SOURCE_FILES, SOURCE_FILES, linterOptions, scopeToPackages } from "@starci/eslint-grammar/lib/config-scope.mjs"

export { PACKAGE_IGNORED, PACKAGE_SOURCE_FILES, SOURCE_FILES, linterOptions, scopeToPackages }

/** The canon plugin as this package builds it: its name and its rules. */
export interface CanonPlugin {
  readonly meta: { readonly name: string }
  readonly rules: Rules
}

/** Build output, installed packages, generated wire types and the harness's report directory are never linted. */
export const IGNORED = Object.freeze(["**/node_modules/**", "**/.next/**", "**/dist/**", "**/coverage/**", "**/__generated__/**", ".starci/**"])

const levelOf = (setting: Linter.RuleEntry | undefined): Linter.RuleEntry | undefined => (Array.isArray(setting) ? setting[0] : setting)

/**
 * The flat config of one front-end repository.
 *
 * @param input - Attachment options.
 * @param input.hfs - The HFS view of the repository (`loadHfs(import.meta.url)`).
 * @param input.plugin - The canon plugin.
 * @param input.source - The source-tree levels (canon rules plus the React Hooks rules).
 * @param input.reactHooks - The React Hooks plugin.
 * @returns The flat config: one ignore block and one source block.
 */
export const buildFeConfig = ({ hfs, plugin, source, reactHooks }: {
  readonly hfs: unknown
  readonly plugin: CanonPlugin
  readonly source: Linter.RulesRecord
  readonly reactHooks: ESLint.Plugin
}): Linter.Config[] => {
  if (!isHfsView(hfs) || typeof hfs.repoRoot !== "string") {
    throw new Error("starciFeConfig needs { hfs: loadHfs(import.meta.url) } - the rules read the repository's slots through it")
  }
  if (hfs.profile !== "fe") throw new Error(`starciFeConfig lints the fe side of an app (its eslint.config.mjs lives in fe/); this view is ${hfs.side ? `the ${hfs.side} side` : "the app root"}`)
  if (Object.keys(source).length === 0) throw new Error("starciFeConfig received an empty source recommendation - a config with no rules is not adoption")
  const weak = Object.entries(source).filter(([, setting]) => levelOf(setting) !== "error").map(([name]) => name)
  if (weak.length > 0) throw new Error(`starciFeConfig refuses source rules not at error: ${weak.join(", ")}`)
  const settings = { starci: { hfs } }
  return [
    { ignores: [...IGNORED] },
    {
      files: [...SOURCE_FILES],
      languageOptions: {
        parser: tsParser,
        ecmaVersion: "latest",
        sourceType: "module",
        parserOptions: { ecmaFeatures: { jsx: true } },
      },
      linterOptions: { ...linterOptions },
      plugins: { "starci-fe": eslintPlugin(plugin), "react-hooks": reactHooks },
      settings,
      rules: source,
    },
  ]
}
