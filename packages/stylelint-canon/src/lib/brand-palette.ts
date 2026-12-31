/**
 * The app palette a brand package declares, read from the repository.
 *
 * A brand package (`<unit>/src/modules/brand/brand.css`, unit = `apps/<name>` or `packages/<name>`) may publish tokens of its own beyond HeroUI's and the
 * grammar's: an app palette (the agent and person hues of a product, say). It declares the PREFIX of those tokens in its `package.json`, the manifest key
 * the canon already uses for a package's declarations (`starci.outcome`, `starci.runtime`):
 *
 *     "starci": { "brand": { "prefix": "--nivo-" } }
 *
 * The prefix is a lowercase kebab custom-property prefix that ends in `-` and names nothing HeroUI or the grammar publishes. Three rules read it:
 * `theme-layer-shape` lets that package's brand.css define tokens under the prefix, with colour values; `palette-owner` refuses the same tokens in any other
 * stylesheet; and `loadAppTokens` hands the declared names to `raw-brand-value` and `no-apply-raw`, so a `var()` of one resolves and a typo does not.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { collidesWithGrammar } from "./vocabulary.ts"

/** A valid prefix: `--`, a lowercase kebab name, a closing hyphen. */
export const PALETTE_PREFIX = /^--[a-z][a-z0-9]*(?:-[a-z0-9]+)*-$/

/** The containers whose children are units (slots fe.route, fe.package.*). */
const CONTAINERS = ["apps", "packages"]
const BRAND_TAIL = "src/modules/brand/brand.css"

/** One declared palette: the prefix, the unit folder that declares it and its brand file. A bad declaration carries `problem` and no usable prefix. */
export interface BrandPalette {
  readonly prefix: string
  readonly unit: string
  readonly file: string
  readonly problem?: string
}

const normalize = (file: string): string => resolve(file).replaceAll("\\", "/")

/** The palette a unit's manifest declares, or null when it declares none. */
function readPalette(unit: string): BrandPalette | null {
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(join(unit, "package.json"), "utf8"))
  } catch {
    return null
  }
  const starci: unknown = typeof manifest === "object" && manifest !== null ? (manifest as Record<string, unknown>)["starci"] : undefined
  const brand: unknown = typeof starci === "object" && starci !== null ? (starci as Record<string, unknown>)["brand"] : undefined
  if (brand === undefined) return null
  const file = `${unit}/${BRAND_TAIL}`
  const prefix: unknown = typeof brand === "object" && brand !== null ? (brand as Record<string, unknown>)["prefix"] : undefined
  const bad = (problem: string): BrandPalette => ({ prefix: "", unit, file, problem })
  if (typeof prefix !== "string") return bad('"starci.brand" is { "prefix": "--<name>-" }')
  if (!PALETTE_PREFIX.test(prefix)) return bad(`"starci.brand.prefix" ${JSON.stringify(prefix)} is not a lowercase kebab custom-property prefix that ends in "-" (\`--nivo-\`)`)
  if (collidesWithGrammar(prefix)) return bad(`"starci.brand.prefix" ${prefix} is a name HeroUI or the grammar publishes, or sits inside one`)
  return { prefix, unit, file }
}

/** Every palette the units under `root` declare (`apps/*` and `packages/*`), in folder order. */
export function palettesUnder(root: string): BrandPalette[] {
  const found: BrandPalette[] = []
  for (const container of CONTAINERS) {
    let names: string[] = []
    try {
      names = readdirSync(join(root, container), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
    } catch {
      continue
    }
    for (const name of names) {
      const palette = readPalette(`${root.replaceAll("\\", "/")}/${container}/${name}`)
      if (palette) found.push(palette)
    }
  }
  return found
}

/** The folder that holds `apps/` and `packages/` for a stylesheet (the side root), or null when the file sits in no unit. */
export function sideRootOf(file: string): string | null {
  const match = /^(.*)\/(?:apps|packages)\/[^/]+\/src\//.exec(normalize(file))
  return match ? (match[1] ?? "") : null
}

/** Every palette declared beside the stylesheet `file` (empty for a file outside a unit). */
export function palettesAround(file: string): BrandPalette[] {
  const root = sideRootOf(file)
  return root === null ? [] : palettesUnder(root)
}

/** True when `file` is the brand/theme file of the palette's own unit (`src/modules/brand/brand.css` or `src/app/theme.css`). */
export const isOwnBrandFile = (file: string, palette: BrandPalette): boolean => {
  const resolved = normalize(file)
  return resolved === palette.file || resolved === `${palette.unit}/src/app/theme.css`
}

/** The usable palettes of a list: the ones with a valid prefix. */
export const usable = (palettes: readonly BrandPalette[]): BrandPalette[] => palettes.filter((palette) => palette.problem === undefined)
