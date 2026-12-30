# @starci/stylelint-canon

The CSS half of the StarCi lint canon (HFS `fe-style-token-only` `FE_STYLE_TOKEN_ONLY`). The TypeScript half is
`starci-fe/no-raw-brand-value` in `@starci/eslint-canon-fe`; both use one definition of a *raw brand value*
(`src/lib/brand-value.ts`: a hex colour, a colour function such as `rgb`/`hsl`/`oklch`/`color-mix`, or a `px` length).
Rule ownership follows `contexts/code/fe/ownership/placement.yaml`; the selected Grammar's lint package owns its component and token API checks.

A repository's `stylelint.config.mjs` is the managed one-liner (`starci app check` compares it, `managed-file-drift`/`rule-off-without-replacement`):

```js
import { loadAppTokens, starciStylelintConfig } from "@starci/stylelint-canon"

export default starciStylelintConfig({ appTokens: loadAppTokens(import.meta.url) })
```

Peers: `stylelint` (17) and `postcss-value-parser`; exact versions are in `contexts/package/stack/pins.yaml`.

## No rule is off

The factory has one option, `appTokens` (custom properties a repository's `globals.css` declares as aliases of grammar
tokens); `loadAppTokens(import.meta.url)` derives it from every `globals.css` under `apps/*/src` and `packages/*/src`, so the
config file holds no repository choice. Any other option throws. The config it returns sets every rule to error, `ignoreDisables: true` (a
`stylelint-disable` comment switches nothing off) and no `ignoreFiles`. `assertEveryRuleOn(config)` throws when a config
turns a rule off, downgrades it, omits it, ignores a file or honours inline disables; call it on a config you extended.

## Fragment stylesheets

A `*.fragment.css` file is the app's own CSS of a Grammar `<Fragment reason>` region (`contexts/ui/use/fragment/write.yaml`); nothing of it goes into `globals.css`.
On it the **look rules do not run** (`token-only`, `raw-brand-value`, `no-apply-raw`, `radius-role`, `breakpoint-scale`, `spacing-scale`, `no-class-selector`), and
the **integrity rules do** (`no-important`, `no-inline-lint-config`, `no-token-redefinition`, `no-grammar-private-token`, `source-resolves`, `no-css-module`), plus
`starci/fragment-scope`, which keeps the file inside its region by name. `globals.css` keeps its shape (`globals-shape`). The Grammar names it refuses (the `[data-grammar-*]`, `[data-starci-*]`, `[data-slot]` stamps, the `.starci-*`, `.grammar-*`, `.offset-pop-*` classes) and the family token prefixes of the vocabulary are read from the family registry of `@starci/eslint-grammar/families`, the one list the Fragment region detection reads too.

## The law

Colour values exist only in `modules/brand/brand.css`, on HeroUI's tokens, which the app sets in whichever mode it chooses, and on the app palette the brand package declares ("The app palette"). Everywhere else CSS uses the grammar's tokens, and reads the palette with `var()`.

| Rule | Refuses |
|---|---|
| `starci/token-only` | A `var()` of a token the grammar does not publish; a colour, spacing, radius or typography property whose value is not a token, a `calc()` over tokens or a neutral keyword; a named colour in a shorthand (`border: 0 solid red`). |
| `starci/raw-brand-value` | A hex, colour function or `px` length in any stylesheet except `brand.css`. |
| `starci/no-apply-raw` | `@apply` of an arbitrary value (`bg-[#fff]`, `w-[12px]`) that is not a token reference (`bg-[var(--accent)]`, `bg-(--accent)`). |
| `starci/no-important` | `!important` in a declaration, and `!` on an `@apply` utility. |
| `starci/radius-role` | A corner of the app's own, in every stylesheet `brand.css` included: a `border-*-radius` length other than 0 (px, rem, em, %), a custom property with `radius` in its name other than `--radius` (`--field-radius`, a `--radius-*` step, a Grammar radius token), and a read of a corner token the Grammar's six corner roles replaced. An app tunes corners only through `--radius`. |
| `starci/globals-shape` | In `globals.css`: anything but `@import`, `@source` and `:root`/`.dark`/`[data-theme]`/`@theme` blocks of alias tokens (`var()` values only). |
| `starci/no-token-redefinition` | A grammar token declared (or `@property`-registered) anywhere but `brand.css`, CSS modules included. Local custom properties are fine. |
| `starci/no-grammar-private-token` | A private token of the grammar (`--grammar-*`, `--starci-core-*`, `--offset-pop-*`) read with `var()` or written, in any app stylesheet. |
| `starci/theme-layer-shape` | `brand.css` with a selector other than a light or dark scope (`:root`, `.light`, `.dark`, `[data-theme]`; a compound `:root, .light, .dark` is both), a non-token property, a token that neither HeroUI, the grammar nor the brand package's own app palette publishes, or an app palette token whose value is not a colour. It judges the file's shape and never which colour: no contrast, no pairing of light and dark. |
| `starci/palette-owner` | A custom property under a brand package's declared palette prefix, or an `@property` of one, in any stylesheet but that package's own `modules/brand/brand.css` (a CSS module, `globals.css`, another package's brand.css). Reading one with `var()` is free. See "The app palette". |
| `starci/no-inline-lint-config` | `stylelint-disable`, `-enable` and `-disable-next-line` comments. |
| `starci/no-css-module` | Any `*.module.css`. |
| `starci/fragment-scope` | In a Fragment stylesheet (`<kebab-name>.fragment.css`, the app-wide one `src/app/site.fragment.css`): a top-level selector that does not start with a class named after the file (`site-hero.fragment.css` allows `.site-hero`, `.site-hero-art`), an `@keyframes`, `@property` or custom property without that prefix, `:root`, `html`, `body`, a Grammar stamp (`[data-grammar-*]`, `[data-starci-*]`, `[data-slot]`) and a Grammar-owned class (`.starci-*`, `.grammar-*`, `.offset-pop-*`) anywhere in a selector. |
| `starci/no-class-selector` | A class selector in a plain app stylesheet (`globals.css`, `brand.css` have their own shape rules). |
| `starci/breakpoint-scale` | A width in `@media` that is not on the grammar's scale (rem, or px at 16px to the rem). |
| `starci/spacing-scale` | A padding, margin, gap or scroll inset (and a custom property carrying one) whose length is off the spacing scale 0 4 8 12 16 24 32 48 (rem, or px at 16px to the rem; a 1px or 2px line passes), or fluid (`clamp()`, a viewport unit). Its spec also judges every `@starci/grammar` stylesheet (finding `FE_SPACING_OFF_SCALE`). |
| `starci/source-resolves` | A Tailwind `@source` path that does not exist, resolved from the stylesheet's folder (finding `FE_STYLE_SOURCE_UNRESOLVED`). |

The file kind comes from the path: `**/modules/brand/brand.css` is the brand layer, `globals.css` the global sheet,
`*.module.css` a CSS module, anything else a plain stylesheet. There is no per-file override to turn a rule off.

## The app palette

A brand package may publish tokens of its own beyond HeroUI's and the grammar's, an app palette (the agent and person hues of a product). It declares the
prefix in its own `package.json`, the manifest key the canon already uses for a package's declarations:

```json
{ "name": "@shop/brand", "starci": { "brand": { "prefix": "--shop-" } } }
```

- **The prefix** is a lowercase kebab custom-property prefix that ends in `-` (`--shop-`) and swallows no name HeroUI or the grammar publishes (`--accent-`,
  `--info-`, `--grammar-`, `--font-` are refused, and `theme-layer-shape` reports the declaration on the brand file). A package with no `starci.brand` has no palette.
- **One owner.** Only the declaring package's `modules/brand/brand.css` defines tokens under the prefix (`theme-layer-shape`), in its light and dark blocks (`:root`,
  `.light`, `.dark`, `[data-theme]`, or the dark media query). `palette-owner` refuses the same custom property, or an `@property` of it, in every other stylesheet,
  another package's brand.css included.
- **Colour values.** A palette token holds one colour: a hex, a colour function (`oklch()`, `rgb()`, `hsl()`, `color-mix()`...), a named colour, `transparent`,
  `currentcolor`, or a single `var()` of one HeroUI or palette token with no fallback. A length, a number, a keyword or two values together is refused.
- **Reading is free.** Any stylesheet may `var()` a palette token: `loadAppTokens` lists the names the declaring brand.css defines, so `token-only` and `no-apply-raw`
  resolve them and still refuse a mistyped one. TypeScript reads them as `var(--shop-...)` strings (the eslint canon judges a colour literal, never a token name).
- **HeroUI and the grammar are unchanged.** Their tokens are set in brand.css on HeroUI's names and refused in every other stylesheet (`no-token-redefinition`); a
  palette never reuses one of them, and no rule here judges a palette's colours, contrast or light and dark pairing.

## The vocabulary

The tokens the rules accept are HeroUI's theme and the grammar's own, read by `src/lib/extract-vocabulary.ts`: every
custom property HeroUI declares (its `variables.css`, snapshotted in `fixtures/heroui`), the status tone `info` that HeroUI
lacks, every custom property under `--grammar-`, `--starci-core-` and `--offset-pop-`, the component-local properties
the grammar declares, and the vendor tokens it reads (`--radius-md`, `--font-mono`). The grammar declares no HeroUI token
on its root, so the app's values in `brand.css` reach every part. `src/lib/vocabulary.generated.ts` is the committed
result; `npm run vocabulary` regenerates it from the sibling `packages/grammar/src` (every family's `styles.css`, ramps and
component sheets), and `src/vocabulary.spec.ts` fails when it is stale or when a grammar root declares a HeroUI token.

## No gate judges an app's colours

The brand layer is the app's theme. No rule here measures a contrast, a palette or a pairing of light and dark; the
family's own defaults (`@starci/grammar/<family>/theme.css`) are looked at in the package's own stories, for the family's
sake, and block nothing in an app. Status tones follow HeroUI's soft pairing (`--<tone>-soft`, `--<tone>-soft-foreground`).

## Not covered

`raw-brand-value` reads declarations only: a `px` in an `@media` query is judged by `breakpoint-scale` instead. Height
queries are not judged.

## Why

`src/lib/why.ts` (exported as `why`) maps each rule to its finding code (`FE_STYLE_TOKEN_ONLY`, or
`HFS_INLINE_SUPPRESSION` for the suppression rule), a Vietnamese headline with `<file>` / `<what>` placeholders and a
Vietnamese next step, in the shape of eslint-canon-fe's `why`.

```sh
npm run build       # tsc: src/ to dist/
npm test            # typecheck, then node --test "src/**/*.spec.ts"
```
