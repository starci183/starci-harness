/**
 * `starci/palette-owner` (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`): an app palette token is defined in one place, the brand package's own brand.css.
 *
 * A brand package declares a token prefix in its `package.json` (`"starci": { "brand": { "prefix": "--nivo-" } }`, lib/brand-palette.ts) and
 * publishes its palette under it in `modules/brand/brand.css` (`theme-layer-shape`). Any other stylesheet that declares a custom property under that
 * prefix, or registers one with `@property`, defines what the brand package owns: a second source for the same token. Every stylesheet may READ the palette
 * with `var()` (`raw-brand-value` knows the names); none may write it. The brand file of a package that did not declare the prefix is refused too.
 *
 * Grammar and HeroUI tokens are `no-token-redefinition`'s: a palette prefix that would swallow one is refused where the package declares it.
 */
import { isOwnBrandFile, palettesAround, usable } from "./lib/brand-palette.ts"
import { makeRule } from "./lib/make-rule.ts"
import { fileOf } from "./lib/scope.ts"

export const paletteOwner = makeRule(
  "palette-owner",
  {
    declared: (name: string, prefix: string) =>
      `\`${name}\` is an app palette token (prefix \`${prefix}\`) and is defined outside the brand package's \`modules/brand/brand.css\`. The palette is defined only there; read it with \`var()\`.`,
    registered: (name: string, prefix: string) =>
      `\`@property ${name}\` registers an app palette token (prefix \`${prefix}\`). The palette is defined only in the declaring brand package's \`modules/brand/brand.css\`.`,
  },
  ({ root, report }) => {
    const file = fileOf(root)
    let palettes: ReturnType<typeof usable> | null = null
    const foreignPrefix = (name: string): string | null => {
      palettes ??= usable(palettesAround(file))
      return palettes.find((palette) => name.startsWith(palette.prefix) && !isOwnBrandFile(file, palette))?.prefix ?? null
    }
    root.walkDecls((decl) => {
      if (!decl.prop.startsWith("--")) return
      const prefix = foreignPrefix(decl.prop)
      if (prefix !== null) report(decl, "declared", [decl.prop, prefix], { word: decl.prop })
    })
    root.walkAtRules("property", (rule) => {
      const name = rule.params.trim()
      const prefix = name.startsWith("--") ? foreignPrefix(name) : null
      if (prefix !== null) report(rule, "registered", [name, prefix], { word: name })
    })
  },
)
