# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.68.1 - 2027-01-02

- Fixed: `brand-values` lets a component take `style` with the name of a variant (`<RelativeTime style="compact" />`). It read the word as CSS. App follow-up: remove the exception an app wrote for it.
- Changed: `section-head-action` refuses `startGlyph` on the button of a section's head too, now that a border button may have a plus elsewhere. App follow-up: none.

## 0.68.0 - 2027-01-01

- The line follows `@starci/grammar` 0.68. No rule changed. App follow-up: raise both in one change.

## 0.67.1 - 2027-01-01

- The peer range follows `@starci/hfs` 6.20. App follow-up: raise both in one change.

## 0.67.0 - 2027-01-01

- Fixed: `gap-proximity` reads `Grid kind="cards"` at the gap it draws (16 or wider; 8 only with `gap="inline"`), and leaves three places alone: what stands in a `Cluster justify="between"`, whose ends the free room parts; a `Grid` of cards with the card gap inside another layout; and the one body (`row` or `section`) under the title of a `Stack gap="inline"`, where the 8 is title to body. App follow-up: none.
- `card-is-object`: its words send a sign-in form straight into the `EntryFrame`, with no card, as Grammar 0.67.0 draws it. What it refuses is unchanged. App follow-up: none.

## 0.66.1 - 2027-01-01

- `rows-in-card`: a `DescriptionList density="compact"` that follows other content in its container is the facts under the words of a card and needs no `Section` of its own; `gap-proximity` refuses one there. App follow-up: none.

## 0.66.0 - 2027-01-01

- `gap-proximity`: a `Stack` with two fields or more and a gap wider than `row` is an error, in a Dialog too: the fields of a form stand 16 apart. `Form`, `Fieldset` and `Grid kind="form"` are row; a `Form` or a `Stack` that holds `Fieldset`s or `Section`s spaces groups and may be section. App follow-up: write `gap="row"`. A `Section` of `items` with no head is one block and may stand in a row stack.
- Inside a `<Fragment>` a `style` that holds only `--name` keys is taken: a measured place goes to the sheet as custom properties.
- A prop `style` whose type is a union of words is a variant of the component, no look. App follow-up: none.

## 0.65.1 - 2027-01-01

- Fixed: the lockfile holds `@starci/seed` 0.4.0 as npm serves it. App follow-up: none.

## 0.65.0 - 2027-01-01

- Joined: `no-native-form-control`, `no-native-anchor`, `no-raw-media` into `no-raw-structural-element`; `control-height`, `navbar-control-size` into `one-control-size`; `no-raw-font` into `no-raw-type-size`; `no-fractional-step` into `no-arbitrary-value`; `no-app-inline-style`, `brand-theme-props` into `no-raw-brand-value`; `card-one-content` into `card-is-object`; `no-label-description` into `no-card-lead-description`; `page-tabs-in-header` into `tabs-in-well`; `fragment-has-reason` into `fragment-reason-form`; `slot-status-through-slotview` into `starci-fe/region-reads-through-slot`.
- Changed: `no-raw-brand-value` judges a `style`, a hex and a colour function inside a `<Fragment>` too; `no-arbitrary-value` judges sizes only.
- Removed: the folder `docs/` and the citations in `meta.docs`; the message of a rule and `why` say it. App follow-up: none.
- Removed: `image-has-size`, `illustration-asset-slot-required`, `link-look`, `no-raw-spacing-style`; the exports `fragmentInventory`, `fragmentUsesOf`, `formatFragmentInventory`, `isFragmentStylesheet`.
- Removed: `no-raised-surface-in-surface` (the Grammar throws it), `pane-grid-children` and the child half of `pane-grid-page` (the Grammar throws them), `no-placeholder-as-data`. App follow-up: delete the three rule names from any config or comment.
- Changed: one fact, one finding. A rule is silent where another rule names the same line: `button-arrow`, `section-head-action`, `no-nested-label`, `surface-in-surface`, `table-cell-type`, `type-nesting`, `no-inline-class-name`, `cn-arguments-are-single-tokens`, `no-raw-type-size`, `no-raw-brand-value`, `no-grammar-internals`, `no-arbitrary-value`, `no-hand-skeleton`. App follow-up: none.
- Changed: `no-raw-structural-element` judges an `<a>` like any raw tag, whatever its `href`, but an address that leaves the app; `no-raw-scroll` also reads class constants. App follow-up: write `Link`, and move an `overflow-*` class of a `classNames.ts` to a Grammar scroller.
- Changed: the spacing scale and the type roles are read from the Grammar; `no-spacing-utility` now names the role of the step (`gap-4` is `row`, `gap-8` is `section`). App follow-up: none.
- Changed: `why` holds the failure code alone. App follow-up: none.
- Changed: three parts. `common` holds for every Grammar and forbids the raw elements a component stands for; `core` and `offset-pop` extend it and add their own. The entry an app imports is the same.
- Added: the rules over elements, classes, tokens and looks that lay in `@starci/eslint-canon-fe`. App follow-up: name them `starci-grammar/<rule>` where a comment names one.

## 0.64.29 - 2026-12-31

- Changed: the specs share one reading of the Grammar's sources; no rule changed. App follow-up: none.
## 0.64.29 - 2027-01-01

- Fixed: `gap-proximity` accepts a `Grid` of kind `pair`, `sections` or `featured` directly in a `PaneSection gap="section"`: its portions are sections of the pane. Its message asks only for a gap the component's type takes, and names the scale as it is (4, 8, 16, 32, 48).
  App follow-up: none.

## 0.64.28 - 2026-12-31

- Added: `fragment-reason-form` also accepts `own: <the thing only this page has>`, once a page.
- Changed: `no-label-description` reads labelled cards only; a `Section` takes a `description` again, the line read before its body.
- Removed: `layout-two-axis`, `no-primary-tabs-misuse`, `pane-children`, `no-pane-section-padding`, `no-label-in-grid`, `surface-card-kind`; how a screen is arranged is free.
  App follow-up: find `git grep -nE "starci-grammar/(layout-two-axis|no-primary-tabs-misuse|pane-children|no-pane-section-padding|no-label-in-grid|surface-card-kind)"` and delete the mentions. No command mends it.

## 0.64.27 - 2026-12-31

- Look: unchanged in both families at every width and in both modes.
  App follow-up: none.

- Added: none.
  App follow-up: none.

- Fixed: the theme tokens a rule reads are read again when the stylesheet changes, so a resident lint worker no longer passes a removed token or refuses a new one.
  App follow-up: none.

## 0.64.26 - 2026-12-30

- Look: unchanged in both families at every width and in both modes.
- Added: none.
- Fixed: The rules lie in folders by what they are for, each with its spec beside it; each law publishes its rules already leaving Fragment regions alone, so the spec of one rule loads that rule alone. Rule names, levels and findings are as they were.
  App follow-up: none.

## 0.64.25 - 2026-12-30

- Look: unchanged in both families at every width and in both modes.
- Added: none.
- Fixed: The lint documentation and links identify HFS rules by name.
  App follow-up: none.

## 0.64.24 - 2026-12-30

- `gap-proximity`: `Grid kind="form"` with a `gap` counts as that role and can be stepped; without one it is `section`, as before. App follow-up: none.
- `route-page-is-one-page`: a segment `layout` whose `Page` hands `children` to a `Pane` (a list beside its open item) is the one `Page` of the routes under it, as a tabbed one is; a second `Page` under it stays a finding. App follow-up: none.
- `tabs-in-well`: the views of a pane, `Tabs` (`kind="views"` or none) directly after its `PaneHeader` in the same `PaneSection`, are no finding. App follow-up: none.

## 0.64.23 - 2026-12-30

- `gap-proximity` reads the space scale of `@starci/grammar` 0.64.141: identity 4, inline 8, row 16, section 32, region 48. Findings name these sizes; which nestings are refused is unchanged. App follow-up: none.

## 0.64.22 - 2026-12-29

- Every rule writes down which other files it read, so the lint cache judges it again only when one of them moved. Findings unchanged. App follow-up: none.

## 0.64.21 - 2026-12-27

- The unresolved token rule reads the current app's theme only when it encounters a token. It declares both possible theme files even when they are missing. App follow-up: none.
