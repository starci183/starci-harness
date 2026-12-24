# @starci/eslint-grammar-common

The Common layer's lint. Common owns every renderer, prop and anatomy, the spacing rhythm, the size ladder, the presentation states, the three Button looks, the root mechanics and the Fragment law, and it owns no colour, so every rule here holds in every grammar (`contexts/grammars/common.md`). A grammar changes paint inside its scope and nothing else, so `@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` extend this package and add no rule of their own; a rule that judged one grammar's paint would belong in that grammar's package, and today there is none.

Concrete StarCi Grammar component, prop, variant and token contracts belong here under
[FE-RULE-OWNERSHIP](../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
The package version follows `@starci/grammar`; universal FE laws remain in `@starci/eslint-canon-fe`.

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { commonGrammarConfig } from "@starci/eslint-grammar-common"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...commonGrammarConfig({ hfs })]
```

Every rule uses the `starci-grammar` namespace and runs at error, with no counting cohort or warn rollout. The factory checks the selected
Grammar and covers the same source files as the universal factory. Shared AST, type, slot and
binding readers are imported from the universal package's explicit infrastructure exports.
Family helpers and the generated runtime closure belong to this package.

The rule IDs remain stable when their namespace moves. Laws cover the navbar control height,
Grammar-owned structural elements, glyphs and icon sizes, destructive menu entries,
a Button that leads somewhere ending with `endArrow` (no icon arrow; `button-arrow`), no typed arrow character in any rendered text (`no-typed-arrow`), report cards in one axis (`layout-two-axis`), no app-made scroll area (`no-raw-scroll`), no raw type size in app source, only the type roles (`no-raw-type-size`), underline tabs only in the header band (`tabs-in-well`), a Link that takes its look from the line (`link-look`), outline icons only, no solid icon set (`outline-icons-only`), one object per card and no description under a label (`card-one-content`, `no-label-description`), a Section head that holds one Link or one IconButton and never a Button (`section-head-action`), every Button, IconButton and field at the one control size, never `size="sm"` (`one-control-size`; `docs/one-control-size.md`), a `link` Button only in a tight spot, never in a page header's actions or a dialog footer (`link-placement`; `docs/link-placement.md`), row type sizes in a DataTable cell or ListRow, one size per Cluster line, a row title that is plain text when the row opens (`button-arrow`, `table-cell-type`, `same-line-size`, `row-title-link`), every `Illustration` naming its asset slot, the pane grid (a `PaneGrid` of `Pane`s, a `Pane` of `PaneSection`s that carry no padding of their own, mounted as `Page chrome="panes"`), the route page as one `Page` with its tabs in the header, heading and token scales, vendor ownership and slot-status composition, and a surface nested in another surface left subordinate (no forced `depth="top"`). The pill (`Tabs appearance="primary"`) is only the `action` of a `Section` or the value of a row `control`, and a page stacks two underline `Tabs` layers at most (`tabs-switch-zone`, `tabs-depth`; `docs/tabs.md`). Each rule's metadata cites
its behavioral knowledge source and the governing ownership test. The R318 surface composition
rules (nested control variants, panel-list alignment, layout-only CSS) stay in the universal canon.
`card-is-object` (CARD-OBJECT: a card is one object; a card whose only content is a table, a list, facts, disclosures, a form, a field, an empty notice, markdown or a chart is refused, the message names the flat `Section` form; `docs/card-is-object.md`).
The proximity and composition laws each have a doc: `gap-proximity` (a layout element stands at least one gap step closer than its layout parent), `field-label` (a control is labelled by its own `label` prop), `surface-in-surface` (a hand-made divided row list in a surface is `Section kind="list"`), `fold-shape` (LAYOUT-7: an `Accordion` item states its `summary` unless the accordion is `kind="faq"`, folding stops at two levels, a danger or warning `Alert` is never folded, a trigger names the thing; `docs/fold-shape.md`), `card-is-object` (a card is one object, never a lone collection) and `page-breadcrumbs` (a console `Page` header states `breadcrumbs`, or `"root"`).

## Migrating from @starci/eslint-canon-fe 8.x

The pinned canon-fe release moved rules here. Their IDs, finding codes and error severity are unchanged;
only the namespace changes from `starci-fe/` to `starci-grammar/`: `navbar-control-size`,
`no-raw-structural-element`,
`vendor-primitive-has-named-owner`,
`no-vendor-icon-outside-icon-leaf`, `heroicons-is-the-glyph-vendor`,
`no-icon-size-class`, `destructive-menu-entry-needs-danger-tone`,
`no-inline-svg-outside-brand-mark-leaf`, `no-fractional-step`,
`no-unresolved-token-class`, `slot-status-through-slotview`, and the text laws `text-inline-only` (R357),
`no-text-heading` (R358) and `one-highlight-per-render` (R359).

1. Set `sides.fe.grammar` to `core` in `hfs.json`; no family is inferred.
2. Install the family package (`@starci/eslint-grammar-core`, which brings this one as a peer, pinned beside it) at its canon-pins version beside `@starci/eslint-canon-fe` 9 in the app
   root `devDependencies`; without it the Grammar component rules do not run.
3. Compose the universal factory first and this one second, with the same HFS view (the block
   above). The managed templates render that managed `fe/eslint.config.mjs`.
4. Rename references to the moved rules from `starci-fe/` to `starci-grammar/`.

Consuming apps migrate in their own release.

`@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` are the family entries: each is `commonGrammarConfig` with its family selected, and re-exports this package's rules, so a rule id and its level are the same in every grammar.

Regression checks live in this ESLint package. The Grammar and consuming app front ends carry no specs.

The source is TypeScript in `src/` (`src/lib/` holds the shared readers, `src/vendor.d.ts` types the untyped canon and runtime
JavaScript it imports); `npm run build` emits `dist/`, which is what the package ships beside `runtime/` and `docs/`.

## Fragment

`<Fragment reason="...">` is the Grammar's escape hatch: inside it no rule of this plugin reports anything, nor an import whose every use is there (`docs/fragment.md`). `starci-grammar/fragment-has-reason` is the law that judges the element, `starci-grammar/fragment-only-library` keeps motion and graph libraries inside a region, and `starci-grammar/fragment-css-import` says who may import a `*.fragment.css` sheet (all three moved here from the canon and the core package: Fragment is Common's). `node node_modules/@starci/eslint-grammar-common/dist/lib/fragment-inventory-cli.js [root] [--json]` (the package `bin`) lists every use for audit and always exits 0.

The region is recognised only when the element is the `Fragment` export of `@starci/grammar`; a file that also needs React's Fragment imports the Grammar's one as `import { Fragment as GrammarFragment } from "@starci/grammar"` and the lint follows the alias. React's Fragment and `<>` open no region.
