/**
 * The grammar token vocabulary as the rules use it. `vocabulary.generated.ts` is read from the grammar
 * package's CSS (`extract-vocabulary.ts`); a family prefix admits every token under it.
 */
import { DECLARED, THEME_HOOKS, VENDOR } from "./vocabulary.generated.ts"
import { FAMILY_PREFIXES } from "./extract-vocabulary.ts"

export { FAMILY_PREFIXES }

const NAMES = new Set([...DECLARED, ...VENDOR])

/** The app brand tokens of the intent `informative`: the app defines their values (the grammar never does, and keeps HeroUI's base CSS), so the theme layer may set them. */
const APP_BRAND_TOKENS: ReadonlySet<string> = new Set(["--informative", "--informative-foreground", "--informative-soft", "--informative-soft-foreground"])

/** True for a custom property the grammar publishes: a listed name or anything under a family prefix. */
export const isGrammarToken = (name: string): boolean => NAMES.has(name) || FAMILY_PREFIXES.some((prefix) => name.startsWith(prefix))

/** True for a grammar token or an app token the repository declared to the factory. */
export const isKnownToken = (name: string, appTokens: readonly string[] = []): boolean => isGrammarToken(name) || appTokens.includes(name)

/** True for a token the app's theme layer (`theme.css` / `brand.css`) may set: HeroUI's whole token list and the grammar's published public names, plus the `--info*` family and the four app brand tokens of the intent `informative` (HeroUI declares `--font-sans` and `--font-mono`, which NAMES holds; any other `--font-*` is the app's own type and stays foreign); never a family-prefixed private token (`--grammar-*`, `--starci-core-*`, `--offset-pop-*`). */
export const isThemeToken = (name: string): boolean =>
  !FAMILY_PREFIXES.some((prefix) => name.startsWith(prefix)) &&
  (NAMES.has(name) || /^--info(?:-[\w-]+)?$/.test(name) || APP_BRAND_TOKENS.has(name))

const HOOKS: ReadonlySet<string> = new Set(THEME_HOOKS)

/** True for a theme hook the grammar publishes (`common/theme-hooks.json`): a family custom property the grammar reads with a fallback and an app's brand.css alone may set. */
export const isThemeHook = (name: string): boolean => HOOKS.has(name)

/** True when a brand package's palette prefix (`--nivo-`) would swallow a name HeroUI or the grammar publishes, or sits inside a family prefix: the palette may never share a name with them (`no-token-redefinition` owns theirs). */
export const collidesWithGrammar = (prefix: string): boolean =>
  [...NAMES].some((name) => name.startsWith(prefix)) ||
  FAMILY_PREFIXES.some((family) => family.startsWith(prefix) || prefix.startsWith(family)) ||
  /^--info-/.test(prefix) ||
  [...APP_BRAND_TOKENS, ...HOOKS].some((name) => name.startsWith(prefix))
