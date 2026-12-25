# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.64.20 - 2026-12-25

- Changed: `starci-grammar/vendor-primitive-has-named-owner` refuses HeroUI's toast (`toast`, `Toast`, `ToastProvider`, `ToastQueue` and its parts) in every file of an app, imported or handed on, and names the Grammar's: `toastQueue` and the one `Toaster` of `@starci/grammar/common` (`contexts/code/fe/form/toast.yaml`).
- Changed: `starci-grammar/no-vendor-icon-outside-icon-leaf` no longer lets `modules/toast` import a glyph: the Grammar draws the mark of a toast.
  App follow-up: an app whose `modules/toast/toast.tsx` or `AppProviders` imports the toast of `@heroui/react` is red until it takes the Grammar's: the edits stand in the entry of `@starci/hfs` 6.18.90. Today that is miamia `fe/apps/web`, nivoos `fe/apps/admin` and `fe/apps/launch`, and `AppProviders` of starci-next `fe/apps/app`.

## 0.64.19 - 2026-12-25

- Changed: the messages of `one-control-size`, `navbar-control-size` and `section-head-action` name the one control height, 40 on a desk and 44 on a phone, where they said 40. No rule judges anything new. App follow-up: none.
- Fixed: `starci-grammar/gap-proximity` no longer refuses a `Form` or a `Fieldset` directly in a `Section`: that is how a form stands on a page (`card.md`), and the section's 12 is its head to its body, not a gap between fields.

## 0.64.18 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`; no rule judges anything new. App follow-up: none.
- Changed: one Grammar lint package. `@starci/eslint-grammar-common`, `@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` are this package, `@starci/eslint-grammar`; its factories are `grammarConfig` and `grammarPackagesConfig` and take the family from the hfs view (no `family` argument). Rules, ids, levels and finding codes are unchanged. There is no re-export under the old names.
  App follow-up: in the root `package.json`, remove `@starci/eslint-grammar-core` or `@starci/eslint-grammar-offset-pop` (every place, `overrides` included) and add `"@starci/eslint-grammar": "0.64.18"` to `devDependencies`. In `fe/eslint.config.mjs` write `import { grammarConfig } from "@starci/eslint-grammar"` for the `coreGrammarConfig` or `offsetPopGrammarConfig` import and `...grammarConfig({ hfs })` for its call. In the root `eslint.config.mjs` (an app with root packages) write `grammarPackagesConfig` from `@starci/eslint-grammar` for `coreGrammarPackagesConfig` or `offsetPopGrammarPackagesConfig`. The managed templates of the matching `@starci/hfs` print these files.
- A rule cites its law in the `contexts/` page that states it; the package no longer ships `runtime/`. App follow-up: none.
- The FE patterns' limitations now name `.starcistacks/concepts` as where business requirements and architecture live (the retired `.starciwork` folder moved there).
- Changed: the README names the managed templates where it named `starci app sync`; no rule changes.

## 0.64.14 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.79; no rule changes.

## 0.64.13 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.78; no rule changes.

## 0.64.12 - 2026-12-22

- Added `starci-grammar/fold-shape` at error level (FOLD-SHAPE, the source-readable parts of LAYOUT-7): refuses an `Accordion` item without a `summary` (a FAQ says `kind="faq"` and needs none), a `kind="faq"` item whose static title is no question, a third folding level or a second `Disclosure` in one item, `Dialog` or `Drawer`, a `negative` or `cautionary` `Alert` folded into an Accordion item or a `Disclosure`, and a trigger that only says "more", "details" or "other" (`docs/fold-shape.md`).

## 0.64.11 - 2026-12-18

- Promoted all four `COUNTING` cohort rules (`starci-grammar/no-raw-type-size`, `starci-grammar/no-raw-spacing-style`, `starci-grammar/link-placement`, `starci-grammar/one-control-size`) from `warn` to `error` (blocking) and emptied `COUNTING`.

## 0.64.10 - 2026-12-19

- Added `starci-grammar/brand-theme-props` at error level (including inside `<Fragment>` bodies): restricts `<BrandTheme>` to `accent`, `scope`, and `mode` (refusing retired surface props, unknown props, and JSX spreads) and refuses writing any Grammar-owned `--*` custom property in app TSX `style={{ ... }}` or `.style.setProperty(...)` (`A16-THEME-LOCK`).

## 0.64.9 - 2026-12-19

- Retargeted `R339` from retired `Mascot` (`starci-grammar/mascot-asset-slot-required`) to `Illustration` (`starci-grammar/illustration-asset-slot-required`, `FE_ILLUSTRATION_ASSET_SLOT_MISSING`), and removed retired `AvatarButton`, `DisclosureList`, and `MarkdownArticle` references from `app-shell`, `avatar-row-uses-group`, `rows-in-card`, `card-content`, `card-is-object`, and `text-rules` (Q07 / `#29`).

## 0.64.8 - 2026-12-18

- Updated `no-raw-structural-element` `<figure>`/`<figcaption>` owner hint from retired `MediaFrame` to `Image, Illustration or Video` (Law 1 convergence).

## 0.64.7 - 2026-12-18

- Added `starci-grammar/fragment-reason-form` at error level: requires every `<Fragment reason="...">` to declare an `external: <product>` reason rather than using `Fragment` for first-party UI.
- Updated `media.spec.ts` to resolve Grammar media components across both `core/leaf` and `core/branch` after `Video` promotion (`M18` / `A19-04`).

## 0.64.6 - 2026-12-18

- Synced bundled `runtime/knowledge/ui/presentation/grammar-laws.yaml` to align `ONE-CONTROL-SIZE` with `size="sm"` removal and eliminate contract drift.

## 0.64.5 - 2026-12-18

- Added `starci-grammar/no-hand-built-lookalike` at error level (including inside `Fragment` bodies): flags hand-built IconTile, Badge, Avatar, SurfaceCard, and Tabs lookalikes authored in TSX so apps compose Grammar components directly.

## 0.64.4 - 2026-12-18

- Added `starci-grammar/no-component-reach` at error level (including inside `Fragment` bodies): flags Tailwind arbitrary descendant selectors (`[&_svg]`, `[&_*]`, `[&>*]`, `[&_[data-...]]`) and size/scale/position/stacking utilities (`size-*`, `w-*`, `h-*`, `aspect-*`, `scale-*`, `z-*`, `absolute`, `fixed`) reaching into or resizing Grammar components.

## 0.64.3 - 2026-12-18

- New error-level rule `starci-grammar/no-grammar-internals` (active inside `<Fragment reason="...">` bodies too): flags Grammar and HeroUI internal class selectors (`.starci-core-*`, `.starci-*` except sanctioned public `starci-type-*`, `.grammar-*`, `.offset-pop-*`, `.heroui-*`), DOM stamp selectors and JSX stamp attributes (`data-component`, `data-grammar-*`, `data-starci-*`, `data-slot`; `<GrammarRoot data-grammar-family="...">` stays valid), DOM queries (`querySelector`, `querySelectorAll`, `closest`, `matches`, `getElementsByClassName`), and private Grammar custom properties (`--grammar-*`, `--starci-core-*`, `--offset-pop-*`) written in `style` objects or `setProperty` calls.

## 0.64.2 - 2026-12-18

- `card-is-object` (CARD-OBJECT case-2): on the public site, a body `SurfaceCard` whose one content is a Grammar `Form` holding a Grammar `Button type="submit"` is the site's request (a contact, sign-up or quote request beside its pitch) and is no longer refused. A console form, a site form that sends nothing, a lone field, a `Fieldset`, a `Section` around the form and every collection stay refused, on the site too.
- The public site (`lib/site-scope`, read by `card-is-object` and `site-type-role`) now includes a `Site…` or `Marketing…` owner of the app's UI package (`fe.package.ui`, the folder under its layer folder: `packages/app-ui/src/leaves/SiteCompanyForm`), the site's renderers shared by its apps.
- `same-line-size`: a smaller `Text` beside or inside a `figure` or `display.figure` Text is reported with the new message `unit`, which names the figure's own `Text unit` (`@starci/grammar` 0.64.79); a `unit` on a `Text` whose literal role is not a figure role is refused (message `unitRole`). Grammar-laws SAME-LINE-SIZE case-2 and CARD-OBJECT case-2 added. Rule ids and levels unchanged.

## 0.64.1 - 2026-12-17

- Common is now the base: the package depends on neither lint canon. The shared source readers (`ast`, `bindings`, `scope`, `hfs`, `owner-source`, `root-page`, `page-body`, `fe-stack`, `class-text`, `typed-class-values`, `drawing-scope`, `rule`, `eslint-boundary`, the lint scope of `config-scope`) and the Fragment region detection (`fragment`: `isGrammarFragment`, `fragmentContext`, `exemptFragment`, the same-file helper and constant exemption) moved here from `@starci/eslint-canon-fe` and are exported as `@starci/eslint-grammar-common/lib/<name>.mjs`; the canon peers this package and re-exports them.
- New `@starci/eslint-grammar-common/families`: the family registry (families, entries, token prefixes, class namespaces, stamps), a dependency-free module read by the Fragment region detection and by `@starci/stylelint-canon`. A spec proves it against the `@starci/grammar` source folders.
- No rule, level or id changed: the config-diff spec still resolves the factories to the rule levels of 0.64.0.

## 0.64.0 - 2026-12-17

- New package: the lint of the Common layer of the Grammar. Common owns every renderer, prop and anatomy, the spacing rhythm, the size ladder, the presentation states and the Fragment law, so every rule of `@starci/eslint-grammar-core` 0.64.12 moved here unchanged (same rule ids under `starci-grammar/`, same levels, same counting cohort, specs, docs, fixtures and runtime): none of them judged one grammar's paint.
- `commonGrammarConfig` and `commonGrammarPackagesConfig` take the selected family (`core` or `offset-pop`); `@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` extend this package by selecting theirs.
- The Fragment law is whole here: `starci-grammar/fragment-only-library` and `starci-grammar/fragment-css-import` arrive from `@starci/eslint-canon-fe` (9.22.14, `starci-fe/` namespace) beside `fragment-has-reason` and the inventory; bodies, findings and error level are unchanged.
- A config-diff spec resolves the factories over a representative file set and proves the rule levels equal those of 0.64.12, plus the two moved rules.
