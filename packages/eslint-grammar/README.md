# @starci/eslint-grammar

The Grammar lint: one package for every Grammar family. It holds the Grammar API rules of an app (every renderer, prop and anatomy, the spacing rhythm, the size ladder, the presentation states, the three Button looks, the root mechanics and the Fragment law). A grammar changes paint inside its scope and nothing else (`contexts/grammar/rule`), so every rule holds in every grammar; the family is the one the app's `hfs.json` selects.

Concrete StarCi Grammar component, prop, variant and token contracts belong here under
[code/fe/ownership/placement](../../contexts/code/fe/ownership/placement.yaml).
The package version follows `@starci/grammar`; universal FE laws remain in `@starci/eslint-canon-fe`.

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { grammarConfig } from "@starci/eslint-grammar"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...grammarConfig({ hfs })]
```

Every rule uses the `starci-grammar` namespace and runs at error, with no counting cohort or warn rollout. The factory checks the selected
Grammar and covers the same source files as the universal factory. The shared AST, type, slot and
binding readers live in this package, and the universal canon imports them through its `./lib/*` exports.
Family helpers belong to this package; each rule cites its law in `contexts/` and its `docs/` page explains it offline.

The rule IDs remain stable when their namespace moves. Laws cover the navbar control height,
Grammar-owned structural elements, glyphs and icon sizes, destructive menu entries,
a Button that leads somewhere ending with `endArrow` (no icon arrow; `button-arrow`), no typed arrow character in any rendered text (`no-typed-arrow`), report cards in one axis (`layout-two-axis`), no app-made scroll area (`no-raw-scroll`), no raw type size in app source, only the type roles (`no-raw-type-size`), underline tabs only in the header band (`tabs-in-well`), a Link that takes its look from the line (`link-look`), outline icons only, no solid icon set (`outline-icons-only`), one object per card and no description under a label (`card-one-content`, `no-label-description`), a Section head that holds one Link or one IconButton and never a Button (`section-head-action`), every Button, IconButton and field at the one control size, never `size="sm"` (`one-control-size`; `docs/one-control-size.md`), a `link` Button only in a tight spot, never in a page header's actions or a dialog footer (`link-placement`; `docs/link-placement.md`), row type sizes in a DataTable cell or ListRow, one size per Cluster line, a row title that is plain text when the row opens (`button-arrow`, `table-cell-type`, `same-line-size`, `row-title-link`), every `Illustration` naming its asset slot, the pane grid (a `PaneGrid` of `Pane`s, a `Pane` of `PaneSection`s that carry no padding of their own, mounted as `Page chrome="panes"`), the route page as one `Page` with its tabs in the header, heading and token scales, vendor ownership and slot-status composition, and a surface nested in another surface left subordinate (no forced `depth="top"`). The pill (`Tabs appearance="primary"`) is only the `action` of a `Section` or the value of a row `control`, and a page stacks two underline `Tabs` layers at most (`tabs-switch-zone`, `tabs-depth`; `docs/tabs.md`). Each rule's metadata cites
its behavioral knowledge source and the governing ownership test. The `fe-nested-variant` surface composition
rules (nested control variants, panel-list alignment, layout-only CSS) stay in the universal canon.
`card-is-object` (CARD-OBJECT: a card is one object; a card whose only content is a table, a list, facts, disclosures, a form, a field, an empty notice, markdown or a chart is refused, the message names the flat `Section` form; `docs/card-is-object.md`).
The proximity and composition laws each have a doc: `gap-proximity` (a layout element stands at least one gap step closer than its layout parent), `field-label` (a control is labelled by its own `label` prop), `surface-in-surface` (a hand-made divided row list in a surface is `Section kind="list"`), `fold-shape` (`contexts/ui/structure/fold/`: an `Accordion` item states its `summary` unless the accordion is `kind="faq"`, folding stops at two levels, a danger or warning `Alert` is never folded, a trigger names the thing; `docs/fold-shape.md`), `card-is-object` (a card is one object, never a lone collection) and `page-breadcrumbs` (a console `Page` header states `breadcrumbs`, or `"root"`).

Regression checks live in this ESLint package. The Grammar and consuming app front ends carry no specs.

The source is TypeScript in `src/`; `npm run build` emits `dist/`, which is what the package ships beside `docs/`. A rule module lies in the folder of what it is for, with its spec beside it.

| Path under `src/` | What it holds |
| --- | --- |
| `art/` | icons, media, illustrations, the vendor glyph set and slot status composition |
| `boundary/` | what an app may reach: Grammar elements and internals, vendor imports and the Fragment region |
| `control/` | buttons, links, fields, choice controls and the one control size |
| `layout/` | the page, the app shell, tabs, breadcrumbs, section heads, gaps and scroll |
| `row/` | rows, lists and menu entries |
| `surface/` | cards, panes, surfaces in surfaces, folding, theme props and class tokens |
| `type/` | type sizes, type roles and text |
| `lib/` | what the rules of this package share among themselves, the Fragment inventory and its command line |
| `shared/` | the source readers the universal canon imports too, built to `dist/shared/` and exported as `./lib/*` |
| `types/` | the declarations of the `@starci/hfs` runtime JavaScript the source imports |
| `fixtures/` | app sources the specs read, left out of the build |
| `index.ts`, `families.ts` | the plugin with its factories, and the Grammar family registry (the `.` and `./families` exports) |

`src/vendor.d.ts` types the untyped canon and runtime JavaScript.

## Fragment

`<Fragment reason="...">` is the Grammar's escape hatch: inside it no rule of this plugin reports anything, nor an import whose every use is there (`docs/fragment.md`). `starci-grammar/fragment-has-reason` is the law that judges the element, `starci-grammar/fragment-only-library` keeps motion and graph libraries inside a region, and `starci-grammar/fragment-css-import` says who may import a `*.fragment.css` sheet. `node node_modules/@starci/eslint-grammar/dist/lib/fragment-inventory-cli.js [root] [--json]` (the package `bin`) lists every use for audit and always exits 0.

The region is recognised only when the element is the `Fragment` export of `@starci/grammar`; a file that also needs React's Fragment imports the Grammar's one as `import { Fragment as GrammarFragment } from "@starci/grammar"` and the lint follows the alias. React's Fragment and `<>` open no region.
