/**
 * The registry of the Grammar's families and the names each one owns: the ONE list every lint reads.
 *
 * Three tools judge code against these names: the Fragment region detection (which module entries an element can be imported from), the stylelint
 * Fragment-stylesheet law (which classes and stamps a region never selects) and the stylelint token vocabulary (which custom properties are the
 * Grammar's private ones). Each used to type its own list. They read this one, so a new grammar is added here and nowhere else.
 *
 * This module imports nothing, so a tool that is not an ESLint plugin (stylelint) can take it through `@starci/eslint-grammar-common/families` without
 * loading a rule. `src/families.spec.ts` proves the lists against the `@starci/grammar` source folders.
 */

/** The package a front end draws with. */
export const GRAMMAR_PACKAGE = "@starci/grammar"

/** The Grammar families (`@starci/grammar/<id>`), each a scope over Common. */
export const GRAMMAR_FAMILIES = ["core", "offset-pop"] as const

/** One family or Common: where it is imported from and the names it owns in CSS. */
export interface GrammarNamespace {
  /** `common` or a family id. */
  readonly id: "common" | (typeof GRAMMAR_FAMILIES)[number]
  /** The package entry (`@starci/grammar/<id>`). */
  readonly entry: string
  /** The custom-property prefix of the namespace's private tokens. */
  readonly tokenPrefix: string
}

/** Common, then each family, in the order the contract names them. */
export const GRAMMAR_NAMESPACES: readonly GrammarNamespace[] = [
  { id: "common", entry: `${GRAMMAR_PACKAGE}/common`, tokenPrefix: "--grammar-" },
  { id: "core", entry: `${GRAMMAR_PACKAGE}/core`, tokenPrefix: "--starci-core-" },
  { id: "offset-pop", entry: `${GRAMMAR_PACKAGE}/offset-pop`, tokenPrefix: "--offset-pop-" },
]

/** The entries a component can be imported from: the package itself and every namespace entry. */
export const GRAMMAR_ENTRIES: readonly string[] = [GRAMMAR_PACKAGE, ...GRAMMAR_NAMESPACES.map(({ entry }) => entry)]

/** The custom-property prefixes the Grammar owns: no app writes or reads one. */
export const GRAMMAR_TOKEN_PREFIXES: readonly string[] = GRAMMAR_NAMESPACES.map(({ tokenPrefix }) => tokenPrefix)

/** The class-name namespaces the Grammar owns (`.starci-*`, `.grammar-*`, `.offset-pop-*`): a Fragment stylesheet never selects one. */
export const GRAMMAR_CLASS_NAMESPACES: readonly string[] = ["starci", "grammar", "offset-pop"]

/** The attribute stems of the Grammar's DOM stamps (`[data-grammar-*]`, `[data-starci-*]`, `[data-slot]`): a Fragment stylesheet never selects one. */
export const GRAMMAR_STAMP_ATTRIBUTES: readonly string[] = ["data-grammar", "data-starci", "data-slot"]

/** True when a module specifier names the Grammar package or one of its entries (`@starci/grammar`, `@starci/grammar/core`, ...). */
export const isGrammarEntry = (specifier: string): boolean => GRAMMAR_ENTRIES.includes(specifier)
