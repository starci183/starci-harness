/**
 * The app tokens of a repository, read from the repository instead of chosen in its stylelint config.
 *
 * A token an app's `globals.css` declares is an alias of grammar tokens (`starci/globals-shape` refuses anything else there),
 * and other CSS of that repository may reference it (`starci/raw-brand-value`, `starci/no-apply-raw`). The managed
 * `stylelint.config.mjs` is exactly
 *
 *     import { loadAppTokens, starciStylelintConfig } from "@starci/stylelint-canon"
 *     export default starciStylelintConfig({ appTokens: loadAppTokens(import.meta.url) })
 *
 * so the list is derived from the stylesheets and there is no repository choice in the file.
 *
 * The app palette of a brand package (lib/brand-palette.ts) joins the list: every custom property under the package's declared prefix that its
 * `modules/brand/brand.css` defines, so a `var()` of one resolves and a mistyped name does not.
 */
import { readdirSync, readFileSync } from "node:fs"
import type { Dirent } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { isGrammarToken } from "./vocabulary.ts"
import { byCodeUnit } from "./order.ts"
import { palettesUnder, usable } from "./brand-palette.ts"

/** The trees whose `globals.css` files declare app tokens: every app and every workspace package (slots fe.route, fe.package.*). */
const CONTAINERS = ["apps", "packages"]
const SKIPPED = new Set(["node_modules", ".next", "dist", "coverage", "__generated__"])
const DECLARATION = /(?<![\w-])(--[A-Za-z0-9_-]+)\s*:/g
const COMMENT = /\/\*[\s\S]*?\*\//g

const directoriesOf = (dir: string): Dirent[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !SKIPPED.has(entry.name))
  } catch {
    return []
  }
}

const globalsUnder = (dir: string): string[] =>
  directoriesOf(dir).flatMap((entry) => globalsUnder(join(dir, entry.name))).concat(
    (() => {
      try {
        return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name === "globals.css").map((entry) => join(dir, entry.name))
      } catch {
        return []
      }
    })(),
  )

/**
 * The custom properties declared by every `globals.css` under `apps/<name>/src` and `packages/<name>/src` of the repository
 * whose config file is `metaUrl` (`import.meta.url`), sorted and without duplicates. A name the grammar publishes is left out:
 * declaring one is `starci/no-token-redefinition`'s finding, and it must not also hide behind the allowance.
 */
export function loadAppTokens(metaUrl: string): string[] {
  const root = dirname(fileURLToPath(metaUrl))
  const names = new Set<string>()
  for (const container of CONTAINERS) {
    for (const unit of directoriesOf(join(root, container))) {
      for (const file of globalsUnder(join(root, container, unit.name, "src"))) {
        const text = readFileSync(file, "utf8").replace(COMMENT, "")
        for (const [, name = ""] of text.matchAll(DECLARATION)) if (!isGrammarToken(name)) names.add(name)
      }
    }
  }
  for (const palette of usable(palettesUnder(root))) {
    let text = ""
    try {
      text = readFileSync(palette.file, "utf8").replace(COMMENT, "")
    } catch {
      continue
    }
    for (const [, name = ""] of text.matchAll(DECLARATION)) if (name.startsWith(palette.prefix) && !isGrammarToken(name)) names.add(name)
  }
  return [...names].sort(byCodeUnit)
}
