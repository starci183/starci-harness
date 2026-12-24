/**
 * Reads the token vocabulary out of the grammar package's own CSS, so the list the rules judge against is
 * derived from what the grammar ships and never typed by hand. `vocabulary.generated.ts` is this function's
 * output; the twin test recomputes it and fails when the two differ.
 *
 * A family token is any custom property under a family prefix (`--grammar-`, `--starci-core-`,
 * `--offset-pop-`): the grammar sets some of them from TypeScript, so a prefix is the honest boundary. The
 * un-prefixed tokens are the semantic layer the grammar declares (`--accent`, `--surface`, ...) plus the vendor
 * tokens it reads but does not declare (`--radius-md`, `--font-mono`).
 */
import fs from "node:fs"
import path from "node:path"
import { GRAMMAR_TOKEN_PREFIXES } from "@starci/eslint-grammar/families"
import { byCodeUnit } from "./order.ts"

/** The namespaces the grammar owns: the family registry of `@starci/eslint-grammar/families`, the one list every lint reads. */
export const FAMILY_PREFIXES: readonly string[] = GRAMMAR_TOKEN_PREFIXES

/** The sheets of one family folder besides its `styles.css`: the ramps and every component sheet. */
const PART_SHEET = /^(?:ramps|components-[a-z-]+)\.css$/

/** The grammar CSS the vocabulary is read from, relative to the grammar's `src`: each family folder's `styles.css`, ramps and component sheets. */
export const grammarCss = (grammarSrcDir: string): string[] =>
  ["common", "core", "offset-pop"].flatMap((family) => fs.readdirSync(path.join(grammarSrcDir, family))
    .filter((name) => name === "styles.css" || PART_SHEET.test(name))
    .sort(byCodeUnit)
    .map((name) => `${family}/${name}`))

/** HeroUI's `variables.css` snapshot, relative to the package root: the theme an app sets. */
export const HEROUI_VARIABLES = "fixtures/heroui/variables.css"

/**
 * The status tones: the HeroUI status vocabulary. Each one is a solid tone (`--<tone>`, ink
 * `--<tone>-foreground`) and a SOFT PAIR, `--<tone>-soft` (the tint) and `--<tone>-soft-foreground` (the ink a status
 * shown as text, an icon or a dot uses), in light and in dark. HeroUI has the pairs for success, warning and danger;
 * it has none for info, so the vocabulary adds it here: this list is the one extension, and `extractVocabulary`
 * refuses a tone other than `info` whose solid pair HeroUI does not declare.
 */
export const STATUS_TONES: readonly string[] = ["success", "warning", "danger", "info"]

/** The soft-pair tokens of one tone. */
const softPairOf = (tone: string): string[] => [`--${tone}-soft`, `--${tone}-soft-foreground`, `--${tone}-soft-hover`]

const inFamily = (name: string): boolean => FAMILY_PREFIXES.some((prefix) => name.startsWith(prefix))

/** A name that never enters the vocabulary: a family token is judged by its prefix, and a `--_` property is private to the component that declares it. */
const isUnlisted = (name: string): boolean => inFamily(name) || name.startsWith("--_")

/** The width breakpoints (as `<n>rem`, ascending) the grammar's media queries use: the one scale app CSS may cite. */
function extractBreakpoints(texts: readonly string[]): string[] {
  const found = new Set<number>()
  for (const text of texts) {
    for (const media of text.matchAll(/@media([^{]*)\{/g)) {
      for (const width of (media[1] ?? "").matchAll(/(?:min|max)-width\s*:\s*([\d.]+)(?:rem|em)/g)) found.add(Number(width[1]))
    }
  }
  return [...found].sort((a, b) => a - b).map((value) => `${value}rem`)
}

/** `{ declared, vendor, breakpoints, statusTones }`: sorted un-prefixed names the grammar declares, and reads without declaring. */
/** The vocabulary the grammar CSS yields. */
export interface Vocabulary {
  declared: string[]
  vendor: string[]
  breakpoints: string[]
  statusTones: string[]
}

/** The custom properties a CSS text declares. */
const declaredIn = (text: string): string[] => [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)].map((match) => match[1] ?? "")

/** The theme tokens HeroUI declares, read from its `variables.css`. */
export const extractHeroTokens = (variablesCss: string): string[] => [...new Set(declaredIn(variablesCss))].sort(byCodeUnit)

export function extractVocabulary(grammarSrcDir: string, heroVariablesFile: string): Vocabulary {
  const declared = new Set<string>(extractHeroTokens(fs.readFileSync(heroVariablesFile, "utf8")))
  const hero = new Set(declared)
  const referenced = new Set<string>()
  const texts: string[] = []
  for (const file of grammarCss(grammarSrcDir)) {
    const text = fs.readFileSync(path.join(grammarSrcDir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    texts.push(text)
    for (const name of declaredIn(text)) declared.add(name)
    for (const match of text.matchAll(/var\(\s*(--[\w-]+)/g)) referenced.add(match[1] ?? "")
  }
  for (const tone of STATUS_TONES) {
    if (tone !== "info") {
      for (const name of [`--${tone}`, `--${tone}-foreground`]) {
        if (!hero.has(name)) throw new Error(`STATUS_TONES lists ${tone}, but HeroUI does not declare ${name}`)
      }
    }
    for (const name of softPairOf(tone)) declared.add(name)
  }
  declared.add("--info")
  declared.add("--info-foreground")
  const own = [...declared].filter((name) => !isUnlisted(name)).sort(byCodeUnit)
  const vendor = [...referenced].filter((name) => !declared.has(name) && !isUnlisted(name)).sort(byCodeUnit)
  return { declared: own, vendor, breakpoints: extractBreakpoints(texts), statusTones: [...STATUS_TONES] }
}
