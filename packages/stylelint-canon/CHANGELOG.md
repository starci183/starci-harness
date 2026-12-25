# Changelog

Versioned history starts at beta; earlier history is in git.

## 2.10.5 - 2026-12-25

- Changed: the vocabulary knows the width `63.99rem`, which a sheet of Grammar 0.64.131 uses. App follow-up: none.

## 2.10.4 - 2026-12-24

- Fixed: its tests install `@starci/hfs` from this repository, not 6.18.5 from npm. App follow-up: none.
- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`; no rule judges anything new. App follow-up: none.
- Changed: the README and a code comment no longer name `starci app sync`; no rule changes.
- Removed `starci/component-owns-look`: it judged only the Grammar's own stylesheets, and is now a rule of that package's lint. App follow-up: none.
- Changed: the token vocabulary is read from the Grammar's source, every family's sheets, not from a copy kept here; the private `--_` properties are not listed. Names no sheet holds any more left the vocabulary (`--informative*`, `--muted-surface`, the old `--starci-*` component names, the `63.999rem` breakpoint); names the copy lacked joined it (`--shiki-*`, `--scroll-shadow-size`, `--avatar-group-overlap`, `29.999rem`, `30.001rem`).
- Removed: the theme hook list (empty since the theme lock).

## 2.10.3 - 2026-12-18

- Updated `starci/globals-shape` at error level to require `@import "@starci/grammar/layers.css";` as the first import in every app `globals.css` (`A16-01A`).

- Retired all Grammar private theme hooks (`THEME_HOOKS = []`): removed the `hookInBrand` exemption from `starci/no-grammar-private-token` and `starci/theme-layer-shape` so `--starci-core-*`, `--grammar-*`, and `--offset-pop-*` are refused everywhere (including `brand.css` and `src/app/theme.css`).
- Recognized `src/app/theme.css` alongside `modules/brand/brand.css` as the app theme file (`fileKind === "brand"`), while `starci/no-token-redefinition` continues to refuse all Grammar-owned `--*` declarations in `globals.css`, `*.module.css`, `*.fragment.css`, and every other stylesheet (`A16-THEME-LOCK`).

## 2.10.2 - 2026-12-18

- Added `starci/component-owns-look` at error level (Law 7, Decision 7): enforces `/* @grammar-owner: <Component> */` ownership sections and refuses cross-component look overrides across Grammar stylesheets (verified at 0 warnings across all 69 Grammar CSS files).

## 2.10.1 - 2026-12-18

- Tightened `starci/fragment-scope` at error level to refuse `@layer starci-grammar-*` writes, Grammar-owned classes (`.starci-*`, `.grammar-*`, `.offset-pop-*`), and Grammar stamps (`[data-component]`, `[data-grammar-*]`, `[data-slot]`) inside `*.fragment.css` sheets.
- Added `starci/no-hand-built-lookalike` at error level (including inside `*.fragment.css` sheets): flags hand-built IconTile, Badge, Avatar, SurfaceCard, and Tabs lookalikes authored with `@apply` or plain CSS declarations so apps compose Grammar components instead.

## 2.10.0 - 2026-12-18

- A brand package may publish an app palette. It declares the token prefix in its own `package.json`, `"starci": { "brand": { "prefix": "--nivo-" } }`
  (a lowercase kebab custom-property prefix that ends in `-` and swallows no name HeroUI or the grammar publishes), and its `modules/brand/brand.css`
  may then define tokens under that prefix, in the same light and dark blocks as HeroUI's.
  - `starci/theme-layer-shape`: such a token is accepted in the declaring package's brand.css only when its value is a colour (a hex, a colour function,
    a named colour, `transparent`, `currentcolor` or a single `var()` of one token); a bad declaration is reported on the brand file.
  - New `starci/palette-owner`: a custom property under a declared prefix, or an `@property` of one, in any other stylesheet (globals, a CSS module, another
    package's brand.css) is refused. Reading one with `var()` is free.
  - `loadAppTokens` adds the declared palette's names, so `token-only` and `no-apply-raw` resolve a `var()` of one and still refuse a mistyped name.
  - HeroUI and Grammar tokens are unchanged: `starci/no-token-redefinition` still refuses them outside brand.css.
## 2.9.17 - 2026-12-17

- The Grammar names are one list: `fragment-scope` (stamps, class namespaces) and the token vocabulary (`FAMILY_PREFIXES`) read the family registry of `@starci/eslint-grammar-common/families`, which this package now peers (`~0.64.0`). No rule or level changed.

## 2.9.16 - 2026-12-17

- Added `starci/fragment-scope` and the Fragment stylesheet, `<kebab-name>.fragment.css` (the app-wide one is `src/app/site.fragment.css`): the app's own CSS of a Grammar `<Fragment reason>` region, never in `globals.css`. The look rules (`token-only`, `raw-brand-value`, `no-apply-raw`, `radius-role`, `breakpoint-scale`, `spacing-scale`, `no-class-selector`) do not run on it; the integrity rules do. Every top-level selector starts with a class named after the file, every `@keyframes`, `@property` and custom property carries the same prefix, and `:root`, `html`, `body`, Grammar stamps and Grammar-owned classes (`.starci-*`, `.grammar-*`, `.offset-pop-*`) are refused anywhere in a selector. `globals.css` and `no-css-module` are unchanged.

## 2.9.15 - 2026-12-15

- Align the theme hook fixture with the Grammar schema identifier.

## 2.9.14 - 2026-12-11

- Added `starci/radius-role`: an app tunes its corners only through `--radius`. It refuses a px, rem, em or % `border-radius`, any other
  radius custom property (`--field-radius` included) and a read of the corner tokens `@starci/grammar` 0.64.69 deleted, in every stylesheet.
- Changed: the vocabulary follows the Grammar's six corner roles; `--starci-core-card-radius` is no longer a theme hook and
  `--radius-3xl` no longer a vendor token the Grammar reads.

## 2.9.13 - 2026-12-09

- Changed (train 2026-12-09): the Grammar fixtures drop the Freestyle region styles (Fragment is the only escape hatch); no rule changes.

## 2.9.12 - 2026-11-27

- Changed (train 2026-11-27): the README follows h-grammar-no-tests (the Grammar has no specs); no rule changes.

## 2.9.11 - 2026-11-25

- Stylelint canon for the Grammar token vocabulary.
- The Grammar fixtures follow the current Grammar tokens.
