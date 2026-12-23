# Presentation

Presentation resolves values on boundaries the **app** owns, after composition chose the tree and the
components. Inside a grammar component every value is the grammar's. This file holds the relations between
space, type, paint and room; the values themselves are tokens and roles named by the grammar contract
([../grammars/contract.md](../grammars/contract.md)) and set by each grammar.

| The app may | The app must not |
| --- | --- |
| name the relation between blocks it places, through a role prop (`Stack`/`Cluster` `gap`, `Grid` `kind`, `PaneSection`, `Page` `chrome`) | choose or rebuild a component, its layout or its anatomy |
| set the measure, column count and order of its own content through the props that carry them | write any spacing value: a padding, margin, gap or space utility, an arbitrary value, a `style` |
| choose `Text` / `Heading` rank and tone props from the information rank | reach into a component with a selector or a passed class |
| resolve wrapping and overflow of its own content | write a colour, a px length or an arbitrary value |

Lint: `starci-fe/no-spacing-utility`, `starci-fe/no-arbitrary-value`, `starci-fe/no-raw-brand-value`,
`starci-fe/no-app-surface-paint`, `starci-fe/no-grammar-internal-selector`, `starci-fe/class-names-in-colocated-file`.

## Space

Every distance on a screen is the grammar's. The grammar owns every value (padding, gap, margin) through tokens and
the anatomy of its components; the app only names the relation between two blocks it placed side by side, because only
the app knows whether they belong together, and the grammar resolves the name to its step. Lint:
`starci-fe/no-spacing-utility` in app class strings, `starci-grammar/spacing-scale` in the grammar's own stylesheets (its `npm test`), `starci/spacing-scale` in app stylesheets (R350).

### The scale

One closed scale, and no value outside it: **0 · 4 · 8 · 12 · 16 · 24 · 32** (px at 16px to the rem; owner:
`@starci/grammar src/common/spacing.ts`, the root tokens of `src/common/styles.css`). The 16 is written once, as the card's inset
(`--grammar-inset-card`); beside the card only a Button with a glyph reads it, as the vendor's inline padding
(`--grammar-button-icon-padding`). It is never a gap, so no `GapRole` names it, and separation beyond the inset
belongs to the parent's gap, never to a larger inset. A measured 6 (a meter gap), 3 (a body offset), 20 or a fluid
`clamp()` is a second, private scale and is refused. A 1px or 2px line is a stroke, not a step.

| Step | Role as a gap (`GapRole`) | Token | Rule id |
| --- | --- | --- | --- |
| 0 | seam: a separator or joined faces already divide the two | none | GAP-0 |
| 4 | identity: two lines read as one cluster (title and qualifier, label and field and help, value and unit) | `--grammar-identity-gap` | GAP-1 |
| 8 | inline: companions inside one unit (glyph and label, chips of one set, a decision and its way out) | `--grammar-inline-gap` | GAP-2 |
| 12 | row: peers of one row or group, each read on its own (bands of a card, rows of a rail, the head, filter and body of one `Section`) | `--grammar-row-gap` | GAP-3 |
| 24 | section: independent blocks of one region, each with its own heading or edge (the groups of a rail, the sections of a `Grid kind="sections"`, a field stack in a form) | `--grammar-section-gap` | GAP-4 |
| 32 | region: page regions with their own heading (summary above history, main and rail, header and body) | `--grammar-region-gap` | GAP-5 |

GAP-6 (a named major transition) takes the region step: the scale holds nothing above it.

Choice `space.choose.gap`: the relation between two siblings picks the role; the first row of the table above that
applies wins, and the proximity law below caps it by the container. A flex that holds two relations is two Stacks, one
inside the other.

### Four inset levels

An inset steps down one level each time a box sits inside another, and an inner inset is never larger than its parent's.

| Level | Box | Inset (the token that owns it) |
| --- | --- | --- |
| 0 frame | the page gutter; the overlay as a floating page | gutter 12, 24 from the medium breakpoint (48rem), 32 from wide (70rem), stepped, never fluid (`--grammar-page-inset`), on `Page chrome="panes"` too, where the outer sides of the first and last panes take the same gutter (`--grammar-pane-outer-inset-inline`); a dialog or drawer 12 on every side (`--grammar-overlay-inset`) |
| 1 surface | a card; a pane | a card 16 on every side (`--grammar-inset-card`, `--grammar-card-padding-*`; its `actions` band the row step on the block sides and 16 inline); a pane 12 (`--grammar-inset`, `--grammar-pane-inset-*`) |
| 2 box in a surface | a notice in a card, a `Quote`, a list option, a table cell's block side (never a card: a surface does not stand in a surface) | 8 (`--grammar-inset-nested`) |
| 3 control | a button, field, tab, chip, badge | the control's height decides the block padding; inline sm 8, md 12, lg 24, one step less on a glyph's side (`--grammar-control-padding-*`) |

The named exceptions above a parent's level are the card's 16 (the one use of that step: a card stands in a page
gutter of 12 on a phone) and a low-density region, an empty state or a drop target, which takes 24 on every side
(`--grammar-inset-open`, PADDING-6).

### Laws

Padding (inline and block chosen apart):

- **P1 Side contact.** Each side of a box takes its inset from what it touches: an outer edge takes its level's inset;
  a side whose child already owns the edge takes 0. A pane's every side, divider-facing or outer, is the same 12. The
  grammar owns the flush-band API: a `Pane` publishes its inset and a `PaneSection` applies it, so a band in a pane
  carries no padding of its own. Lint: `starci-grammar/no-pane-section-padding`.
- **P2 Inline belongs to the container, block to the item.** Every box in one container starts at the same content
  edge (a search field, the first tab label, the selected row, a meter, a chip); the text inside a box keeps the box's
  own padding. Block padding is the density of each band.
- **P3 Nesting steps down.** 32/24/12 → 16 or 12 → 8: an inner inset is smaller than its parent's, or the inner box reads as a
  surface inside a surface. The card's 16 is the one intentional step between the shared edge and the content, and the
  card-inset step is used for nothing else.
- **P4 Closed boxes are symmetric.** A closed box has equal block sides, and its inline and block insets never differ
  by two steps; extra separation belongs to the parent's gap, never to one side of the box. Reading comfort comes from
  measure (MEASURE-4), not from a larger inset, so a card holding a form or prose keeps its 16.
- **P5 Controls are measured by height.** Block padding is derived from the size step (32 / 40 / 48), never chosen;
  inline padding follows the step, one step less on the side a leading or trailing glyph stands on.
- **P6 Optical anatomy stays inside components.** A large figure or heading keeps its own leading; a one-line row is
  8 + 24 + 8 = 40 at `md`, and a two-line row keeps 8 and grows by its content.
- **P7 No invisible hit area.** A control is the size it is drawn, Button md 40 and sm 32.
- **P8 Responsive only at the gutter and the header's top.** Surfaces, panes and divider-facing sides keep one value
  at every breakpoint. The page container owns the page's inline inset; routed content owns only its block inset.

Gap (row and column chosen apart):

- **G1 Gap owns sibling distance**, never a margin or a child's padding (`DOUBLE_OWNER` otherwise).
- **G2 Rhythm is monotonic**: region > section > row > inline > identity > seam, and equal peers get equal gaps
  (`DNA-COMMON-RHYTHM-MONOTONIC`; proof TASTE-4).
- **G3 One relation per axis.** A wrapping chip or filter set takes inline on both axes (a wrapped line is the same
  set); a toolbar takes inline inside a group and section between groups; a card or tile grid takes inline on both axes and sits a row step under its heading; a
  two-column form takes the section step on both axes (the Field rule, FIELD-3); main and rail take region on both axes when they stack.
- **G4 Heading to content.** Title and its supporting line: identity. A section header and its content: row (G6). A page
  header and its body: region, or 0 when the body is a pane grid (`Page chrome="panes"`).
- **G5 Rows and messages.** Rows divided by lines: seam. A pill list: identity, so two hover fills never touch. Chat
  bubbles of one sender: identity; a sender change: row; a day divider: section.
- **G6 The proximity law.** Inside any container, its children stand at least one step closer than the container stands to
  its siblings: the gap roles rise strictly (identity 4, inline 8, row 12, section 24, region 32), so a nested layout takes a role
  below its parent's, and a reader never sees a group whose inside is as loose as its outside. The grammar's defaults already
  hold it: a `Section` spaces its head, filter and body by the row step (12, GAP-3) because the page body stands its
  sections a region step (32) apart (a heading with no action is as tall as its words, so the 12 is seen as 12); a `PaneSection` defaults to `gap="inline"` (8) because bands stand 12 apart (a band alone
  in its pane may take `row` or `section`); a `SurfaceCard` label stands 8 above its surface (4 in a cards `Grid`); `Grid`
  kinds `cards`, `week` and `week-summary` 8, `sections`, `pair`, `featured` 24, `main-rail` 32; a `Board` column's cards 8; the
  `Footer` 32 (main and legal), 24 (brand and directory), 12 (groups), 8 (links; the links are `Link variant="plain"`, foreground colour, never the accent: accent budget; `linkTone="muted"` draws them in the muted colour and brings the foreground back on hover, `columns` (2 to 6) sets the directory's columns at the full width, stepping down to 3 from 48rem and to 2 on a phone, and `brandPlacement="last"` stands the brand block under the directory after a hairline, the source order unchanged: 0.64.80). The author's `Stack`/`Cluster` `gap` follows
  the same ladder. Three exemptions: the region step is the ceiling (nothing above 32 exists to be compared); a box with its
  own edge (a card surface, an overlay) groups by that edge, so the comparison starts again inside it;
  and a field stack (`Stack gap="section"` of controls, 24) directly in a `Form` or `Fieldset` is the Field rule's rhythm
  ([field](components/field.md) FIELD-3), not a layout gap. Measure: lint `starci-grammar/gap-proximity` (the literal
  roles of nested Grammar layout elements in a file), and the DOM audit `node packages/grammar/scripts/audit-gap.mts <url>...
  [--storage-state file] [--json out]` (every container in a rendered page whose gap is not below its spacing ancestor's;
  it is not yet a step of `app check`).

Padding and gap together:

- **R1 A closed box's content sits 12 apart inside its inset**, and the blocks under a heading stand a row step apart (G6:
  children closer than the container's siblings); a card or tile grid is closer still, its siblings 8 apart under a heading
  12 above.
- **R2 Touching panes take 0 and a divider; floating cards take the grid step of their kind.** The two never mix.
- **R3 A divider is full-bleed**: it spans the full width of its card, pane or list; padding sits on the bands beside it, never on an ancestor of the divider.

Margin:

- **M1 No margin in layout.** Only the grammar writes one, in three named cases: `MARGIN-AUTO` centring a capped
  container (a form, a reading measure, the page body and the workspace main pane: MEASURE-8), an absolutely placed marker (a badge on an avatar), and a vendor part's
  internal offset kept for parity.
- **M2 Bleed is an API, never a negative margin**: `PaneSection bleed="inline"` (a horizontal chip row reaching both
  pane edges, the inset becoming its scroll padding) and the `actions` band of a `SurfaceCard` (its hairline to the card edge).

### Text edge

The page title, the tab labels and the section headings share one text edge with the card or pane box below them:
every tab bar, page, region or filter, starts on the content edge, with its first label or with its track as the family draws it
([core](../grammars/core/look.md#tabs-and-navigation), [offset-pop](../grammars/offset-pop/look.md#tabs-and-navigation)); a mode or period switch is `Tabs appearance="primary"` ([tabs](components/tabs.md) `tabs.choose.role:switch`). The card's inner inset at 16 is the one intentional step.

### The table (the grammar's decision per component)

Choice `space.choose.component`: who decides the distance of a situation, and what the author writes. Values in px at the default
tokens; each is a token or the anatomy of the component that names it. The last column is everything the author writes for
the spacing of that row: a role prop or nothing, never a gap, margin, padding or px.

| Situation | Gap | Padding | Margin | The author writes |
| --- | --- | --- | --- | --- |
| Page body | main and rail region; header to body region (0 under `chrome="panes"`) | gutter 12 / 24 / 32 | none | `Page` `chrome`, `Grid kind="main-rail"` |
| Page header | title to description identity, copy to tabs row | gutter, 12 under `chrome="panes"`; top section, bottom 0 over tabs | none | `header` data |
| Page tabs (underline) | labels 24 apart; row 2 of the `header.tabs` tuple compact (32 high, 8 per side) on the toolbar tier, no line of its own | first label 0, 12 per side | none | `header.tabs` (`subTabs` deprecated) |
| Sidebar item and rail | items identity, groups section | item 12 by derived 40; collapsed rail 12 | none | `groups` data |
| `Section` | head, filter and content one row step (12) apart (G6); title to count identity; the action slot's text at `md` | none: the section adds none | none | `title`, `kind` |
| `SurfaceCard` `body` | label 8 above the surface (4 in a cards `Grid`); label to fact inline; title to meta identity; the `actions` band under a full-bleed hairline | 16 on every side; the `actions` band 12 block, 16 inline | none | `kind`, `label`, `fact`, `actions` |
| `kind="list"` rows | rows divided by lines (n-1, seam 0) or by gap, never both | the one row box (`--grammar-nav-item-*`, 0.64.48): min 40 (the one control size, 0.64.49), 4 block (a one-line row stays exactly 40: its 40 actions take the 4 back with margin-block -4; 0.64.52), 8 inline; in a card, popover, dialog or drawer no inline inset (BOUNDARY-7) | none | `items` |
| `Section kind="figures"` | cells touching (0) with a line between cells and rows; label to figure to meta identity | cell 14 block, 20 inline | none | `items` |
| `kind="tile"` | mark to name inline; status and action at the bottom row | 12 | none | `name`, `mark`, `badge`, `action` |
| Card or tile grid (`Grid kind="cards"`), `week`, `week-summary` | inline (8) on both axes; the title to the grid row (12), because siblings sit closer than their heading | none | none | `kind` |
| `Grid kind="sections"`, `pair`, `featured` | section (24) on both axes | none | none | `kind` |
| Pane (`PaneGrid`) | 0 and a divider; the bands of a `PaneSection` inline (8) by default, 12 apart as bands (`gap` `row` or `section` only for a band alone in its pane) | 12 on every side | none | `areas`, `columns`, `rows` |
| Dialog, Drawer | header, body and footer row; footer actions inline; a field stack in the body section (24, the Field rule) | 12 | none | `title`, `body`, `footer` |
| `Footer` | main and legal region (32), brand and directory section (24), groups row (12), links inline (8) | none | none | `Footer` data |
| `Board` | a column's cards inline (8); columns a section step apart (24) | 8 in the lane (the column's ground is SURFACE-3) | none | `columns` |
| Box in a surface (a notice, a `Quote`) | identity | 8 | none | the component |
| `ListBox` option | avatar to text row; title to description identity | 8 (h 40) | none | `items` |
| Table | seam | cells 12 inline, 8 block (h 40) | none | `columns`, `rows` |
| `Alert`, `Toast` | glyph to text inline; identity | 12 (8 in a surface); the toast's close side 8 | none | `title`, `description`, `action` |
| `EmptyNotice`, `FileDropzone` | line to action row | 24 on every side | none | `title`, `action` |
| `MessageBubble` | avatar to bubble inline; one sender identity, a sender change row, a day divider section (G5) | 12 inline, 8 block | none | the thread's order |
| `Meter` | label to value inline; header to bar identity | 0 | none | `value` |
| `Button` sm / md / lg | glyph to label inline | 8 / 12 / 24; with a glyph 12 / 16 / 16 on both sides, the vendor's measure ([button](components/button.md#icon-measures)) (h 32 / 40 / 48) | none | `size` at most |
| Field (every control) | label to control inline (8); control to help, error or counter identity (4); field to field section (24), set by the `Form` or field stack, never by a field; `Fieldset` legend to fields 8, fields to actions 24 | 12 (h 40) | none | `label`, `description` ([field](components/field.md)) |
| `Chip`, `Tag` | inline in a set; inline when it wraps | vendor 8, derived block | none | the set |
| `Badge` | dot to text identity | vendor 8, block 0 | none | `children` |
| A wrapping set | one role on both axes (G3) | none | none | `Cluster gap` |
| A stack of blocks | one role between neighbours | none | none | `Stack gap` |

A margin appears nowhere in the author's column: M1 names the three cases the grammar writes one itself.

### Padding ids

The `PADDING-*` ids name the clearance a boundary needs, not a step: PADDING-0 none (a child or the content owns the
edge: grouping containers, flush bands, lists in panels); PADDING-1 minimal (a marker over a canvas, the focus
clearance of a scroll region); PADDING-2 compact (an auxiliary strip); PADDING-3 the container inset (a card, a pane,
an overlay, a side facing a separator); PADDING-4 readable content, which takes the same container inset (reading
comfort is measure); PADDING-5 a page-level tab frame; PADDING-6 a low-density region (the open step); PADDING-7..9
responsive, indent and routed block inset (P8, and subordinate content indents at the inline start only, so the
reading measure stays). `MARGIN-0..6` are the same steps used as a named placement exception (M1).

### Who writes what

| Owner | Writes |
| --- | --- |
| grammar | every number: the role tokens, the insets of every component, the divider-facing sides, the bleed API, the row and bubble rhythm, and the `data-contract` stamps (`PADDING-*`, `GAP-*`) on each part |
| app | structure and relation names: `<Stack gap="region \| section \| row \| inline \| identity">`, `<Cluster gap>` (a wrapping set, one role on both axes), `<Grid kind="cards \| form \| main-rail">`, `PaneGrid`/`PaneSection`, `Page chrome`; measure and columns through props; no spacing class |
| lint | `starci-fe/no-spacing-utility` (app class strings, R350), `starci-grammar/spacing-scale` (grammar stylesheets, the package's `npm test`), `starci/spacing-scale` (app stylesheets, R350), `no-pane-section-padding`, `starci-grammar/gap-proximity` (G6), `starci-grammar/surface-in-surface` (BOUNDARY-7), `starci-grammar/field-label` (FIELD-1), `starci-grammar/same-line-size` (FONT-8), `starci-grammar/table-cell-type` (FONT-9); proof TASTE-4 measures the rhythm on the live page, and `packages/grammar/scripts/audit-gap.mts` measures G6 in the DOM |

## Type

The app chooses an **information rank**; the grammar realises it. Ranks (contract: text sizes, heading levels,
weights):

| Id | Rank | Carrier |
| --- | --- | --- |
| FONT-1 | lowest supporting: small names (meta, badges, chips, counts, timestamps) | `Text size="xs"` 12 (always muted) |
| FONT-2 | supporting reading: a full supporting line | `Text size="sm"` 14 muted (`sm` is kept as a name and equals `md`; there is no 13) |
| FONT-3 | ordinary reading | `Text` default `md` 14 |
| FONT-4 | page heading: one per document | `Heading` level 1, xl 18 (a display size) |
| FONT-5 | leading value: the principal figure of a region | the value of a `kind="figures"` item, `Text size="figure"` 20 (a display size) |
| FONT-6 | display: a landing introduction | `Heading scale="display"`, (an opt-in display size) |

- **FONT-7 The type scale.** One role, one size, one weight everywhere it appears. Measure: `check:type` (`packages/grammar/scripts/check-type-roles.mts`).
  - **14px for ALL UI text**: body, labels, section and card titles, row titles, tabs, buttons, links
    (including `Section.action`), inputs, descriptions, captions, hints, filter-row text, and the figure labels and meta of
    `figures` cells.
  - **12px only for small names**: meta lines, badges, chips, counts, timestamps, breadcrumb separators.
  - **No 13 anywhere.** `Text size="sm"` and `--grammar-text-sm` are 14; `sm` stays as a name and equals `md`.
  - **Hierarchy only from weight and tone**: titles are semibold 600 (page, section and card titles, `Heading` levels 1 to 3);
    row and selected names are medium 500 (`Text isStrong`, list row names, the table row header, the selected tab); secondary
    text is muted.
  - **Display sizes are flagged as such**: the page title 18 (xl) and a big figure value 20 (`Text size="figure"`, figures
    cells). Two opt-in display headings stay as they were: `PageHeader titleScale="title"` / `Heading scale="title"` (24) and
    `Heading scale="display"`; Markdown article headings keep their prose scale.

  | Role | Size and weight | Carrier |
  | --- | --- | --- |
  | page title (display) | xl 18 / 600, unless the family draws it larger ([core](../grammars/core/look.md#type), [offset-pop](../grammars/offset-pop/look.md#type)) | `Page` `header.title`, `Heading` level 1 |
  | card or section title | md 14 / 600 | a card `label`, a `Section` `title`, `Heading` levels 2 and 3 |
  | row or table primary text, a selected name | md 14 / 500 | `<Text isStrong>`, a list row name |
  | body, a field label, table cells, buttons, links, inputs, the section action's text | md 14 / 400 | `Text`, a control's `label`, `Button`, `Link` |
  | row secondary text, descriptions, captions, hints | md 14 muted | `<Text tone="muted">` (or `size="sm"`, the same step), a card head `description` |
  | big figure value (display) | figure 20 | `Text size="figure"`, the value of a figures cell |
  | meta, badges, chips, counts, timestamps | xs 12 muted | meta lines, `Badge`, `Chip` |
  | every tab (page, region, filter) | md 14 / 400, the selected one 500 plus the underline; 40 high | `Tabs` ([tabs](components/tabs.md) Size) |
  | bar labels and their counts (a selection bar "20 / 72 selected", a filter caption, a toolbar note) and a bar hint | md 14 (a hint muted) | any `Text` in a `Section filter` row or a board header: the row sets 14, whatever size the `Text` names |
  | the one caption under a lone table, list or chart | md 14 muted | `Section caption` ([composition](composition.md) COLLECTION-4) |
  | table header | md 14 / 500 muted | the table's own header |

- **FONT-7a Label over content.** In a list body, a settings row and a description list the LABEL (a row title, a key, a settings title) is 16 / 400 in the primary colour and the CONTENT under it (a description, a value, a hint) is 14 in the secondary colour. The full scale: page title 18 / 500; section title and empty-state title 16 / 500; label 16 / 400; content 14 / 400 secondary (values, descriptions, hints, the page subtitle, nav items, buttons); meta 12 / 400 secondary (breadcrumbs, timestamps, chip counts, sidebar group labels, captions, badges). Laws `DNA-COMMON-LABEL-16`, `DNA-COMMON-CONTENT-14-SECONDARY`, `DNA-COMMON-SECTION-TITLE-SIZE`. This amends FONT-7 (14 for all UI text) and FONT-9 (a list row is 14 only) for these three places.
- **FONT-7b The console scale.** Five roles in Inter, size / line height / weight: title 18 / 26 / 500; heading 16 / 24 / 500; label 16 / 24 / 400 primary; body 14 / 20 / 400 (primary alone, secondary under a label); meta 12 / 16 / 400 secondary (table column headers included). Only 400 and 500: 500 is for title, heading, the primary button, big KPI figures and a person's name inside a sentence. The one exception (owner 2026-12-22): a family may draw the current place's name in the `BottomNav` at 600, because every name in the bar is 500 already and the current one must read without colour. Tertiary colour is for placeholders, disabled text and empty words; labels and titles are never muted. No italic in the UI, tone colours only for status words and inline field errors, mono only for code, tabular numerals in tables, KPIs and Credit, sentence case with no ALL CAPS, a label is one line with an ellipsis. The marketing site has its own roles, the site group (see "The site group"). Open (not yet enforced in Grammar or lint): the rest of the 600 / 700 weights in components, the body clamp to two lines with "Xem thêm". The app-side ban on raw font utilities is `starci-grammar/no-raw-type-size` (see "The type roles").
- **FONT-8 One line, one size.** Words that stand side by side on one line share one size step: 14 (`md`, and `sm`, which is
  the same step), 12 (`xs`) or a display size (`figure`). A chip or `Badge` beside the words is below the ramp and exempt.
  Lint: `starci-grammar/same-line-size` (no mixed `Text` steps among the direct children of one `Cluster`; `sm` next to `md`
  is valid, `xs` next to `md` is a finding). A figure's lighter unit (a price's "/tháng") is not a second size on the line: it is
  the figure's own `Text unit` (DISCIPLINE-2), and `unit` is for the `figure` and `display.figure` roles only. Measure: `check:type`.
- **FONT-9 A table cell and a list row are read in a column of equals.** Their text is 14 only (primary 14 / 500, secondary 14
  muted) and 12 for a small name; a larger `Text` (`figure`), a `Heading` or an `h1`-`h6` there is a heading drawn
  in a list. The `DataTable` header is 14 / 500 muted, cells 14 / 400, the row header 14 / 500. Lint:
  `starci-grammar/table-cell-type` (a `DataTable` cell and a `ListRow` title or description). Measure: `check:type`.
- A heading's level is its document position and sets its size together, so tag and size never drift; levels stop
  at four, because a fifth means the page nested deeper than a reader holds. Lint:
  `starci-grammar/no-raw-structural-element`, `starci-grammar/no-text-heading` (R358).
- **Weight refines a rank, never creates one**; structure must hold with weight and colour removed.
- Body copy is never shrunk to fit a container; the layout is repaired instead.

### The type roles

The type scale below is final. There are ten roles, and each one has a size,
a line height and a weight. Weights are 400 and 500 only, with one named exception (FONT-7b). The Grammar keeps each role in `ramps.css` as
`--grammar-type-<role>-size|line|weight`, with dots as dashes. `<Text role="…">` draws a role (the role names are a typed
union, `TextRole`), and an element of the app's own wears the public class `starci-type-<role>`, for example
`starci-type-label-item` or `starci-type-title-page`. An app therefore migrates by swapping a raw size utility for the class,
with no change to its JSX structure. Size text with `role`, not `Text size`.

| Role | Size | Line height | Weight | Colour | Grammar parts that draw it |
| --- | --- | --- | --- | --- | --- |
| `figure` | 24 | 32 | 500 | | a stat cell's value (`kind="figures"`, the stat strip) |
| `title.page` | 22 | 28 | 500 | | `<Text role="title.page">` (the Page header title keeps FONT-4 for now) |
| `title.section` | 16 | 24 | 500 | | a `Section` title, a card or panel `label`, a pane (side panel) header title |
| `label.item` | 14 | 20 | 500 | | a `ListRow` title, a keyValue row key |
| `body` | 14 | 22 | 400 | | running copy; a field label at 14 / 20 / 400 in the foreground (plain text, never muted) |
| `label.field` | 13 | 18 | 500 | muted | a `DataTable` column header |
| `label.group` | 12 | 16 | 500 | muted | a stat cell's label |
| `caption` | 12 | 16 | 400 | muted | a `ListRow` meta line, a field's helper and description text |
| `badge` | 12 | 16 | 400 | the badge's tone | `Badge` |
| `code` | 12 | 18 | 400 | mono stack | |

`Button` keeps its own type. The owner's table gives `code` no weight, so it takes the regular 400. **The line-height floor:**
Vietnamese diacritics want a line height of at least 1.33 times the size. Every role meets it except `title.page`: 28 / 22 is
1.27. The owner's numbers stand, and this is the one recorded conflict. The 12 / 16 roles sit exactly at 1.33.

App source states no type size of its own. `starci-grammar/no-raw-type-size` (`@starci/eslint-grammar-common`, finding
`FE_RAW_TYPE_SIZE`) reports a Tailwind text-size utility (`text-xs` through `text-2xl` and larger, and arbitrary lengths such
as `text-[13px]`), a `fontSize` and a CSS `font-size` in a string. It is a warning for now, in the family's counting cohort.
**To make it blocking** after both apps migrate, delete its entry from `COUNTING` in `packages/eslint-grammar-common/src/index.ts`
(a Grammar family minor). App stylesheets already refuse a `font-size` that is not a token (`starci/token-only`), and they
refuse the Grammar's private type tokens (`starci/no-grammar-private-token`). Measure: `check:type`, and the laws
`DNA-COMMON-SECTION-TITLE-SIZE`, `DNA-COMMON-TYPE-ROW-TITLE`, `DNA-COMMON-TYPE-FIELD-LABEL` and `DNA-COMMON-TYPE-STAT`.
Where the rows above disagree with this table (FONT-7, FONT-7a, FONT-7b and FONT-9 on row titles, section titles, table
headers and figures), this table wins.

### Nesting and siblings

Type steps down, or stays equal, each time a block sits inside another, the way an inset does ("Four inset levels"). A block is a
part that owns a heading: the page (its header title), a `Section`, a `SurfaceCard`, an `Accordion` item and a `Disclosure`.

| Level | Block | Its heading |
| --- | --- | --- |
| 0 page | the page header and what stands directly on the page | the page title, 18 / 500 (`Heading` level 1) |
| 1 section | a `Section`, a card, a bare `Heading` level 2 | `title.section`, 16 / 24 / 500 |
| 2 sub-block | a `Section` or card inside one, an `Accordion` item whose title is a section's part | `title.section` 16 / 500 (a sub-section), or `label.item` 14 / 500 (an item) |
| 3 part | the named parts inside an item, a `Disclosure` | `label.item` 14 / 500, or the disclosure's own 14 |

Laws (owner 2026-11-28: "phông chữ label lúc nhỏ lúc to, audit lại font chữ toàn bộ sao cho đồng nhất"):

- **T1 Nesting steps down or stays equal** (`DNA-COMMON-TYPE-NESTED-NOT-LARGER`). Text inside a block is never larger than that
  block's own heading, in font size or in weight, at any depth: a 17 reading line under a 16 section title, or a 16 `Quote` under a
  14 item title, reads as the heading of its own block. Repair it by raising the block's heading to the role its rank owns
  (`title.section` for a sub-section) or by drawing the line in `body`; never by shrinking a heading below its role.
- **T2 Siblings share the type** (`DNA-COMMON-TYPE-SIBLINGS-SAME`). Blocks of one level (the sections of a page, the cards of a
  list, the parts of a case) draw their heading, and each role of their own lines, in one size and weight. `Heading` levels 2 and
  3 are the `title.section` role, the type of a `Section` title, so a bare heading never stands smaller than the Section beside it.
- **T3 The reading and lead sizes are the page's own** (`DNA-COMMON-TYPE-LEAD-PAGE-ONLY`). `reading.body`, `reading.title` and
  `lead` are for the narration of the page itself, standing directly on the page (a lesson's hook, the landing's line under its
  hero); inside a `Section`, a card, an item or a disclosure the copy is `body`. A label above a list is `label.item`, never a
  `caption`, which is a meta line.

- **T4 At most four type levels** (owner 2026-11-28, option D "chọn D carbon"). A view shows at most four type levels; a heading that
  repeats the tab or page title is dropped to a caption, never given its own level. At the deepest level a heading and its body share
  the size and differ by weight (as Carbon heading-01/body-01, M3 Title Small/Body Medium). A lesson's case page: the page title, the
  case title (`title.section` 16 / 500), its parts (`label.item` 14 / 500), everything inside a part in `body` (14 / 400).
- **A nested block `Quote` speaks at the body.** A `Quote variant="block"` inside an `Accordion` or `Disclosure` body, a `Section`
  within a `Section` or a `SurfaceCard` draws its words in `body` (its size, line and weight), prominent by its accent rule and quote
  mark; on the page itself it keeps `lg`. The CSS reads the context, so no prop asks for it.

Who enforces them: `starci-grammar/type-nesting` (`FE_TYPE_NESTING`) refuses what one file states (a reading role inside a headed
block, a nested block whose `headingLevel` is not deeper); the drawn sizes, which cross files, are the DNA laws above, and an app's
lesson pages are measured whole by its lesson type probe (starci-next `scripts/integration/lesson-type-probe.mjs`). Where FONT-7's
table names "card or section title md 14 / 600" for `Heading` levels 2 and 3, this subsection and "The type roles" win.

### The site group

The display group is for the public marketing site
only, never the console. Its values are held to these ranges: a hero of about 40
to 48, a section heading of about 28 to 32, and a lead of about 18. Weights stay 400 and 500, and every line height is at least
1.33 times its size for Vietnamese diacritics.

| Role | 390 | from 48rem | from 64rem | Weight | Tracking | Site element |
| --- | --- | --- | --- | --- | --- | --- |
| `display.hero` | 36 / 48 | 40 / 54 | 48 / 64 | 500 | -0.02em | the page heading of a hero, a closing band heading |
| `display.section` | 28 / 38 | 28 / 38 | 32 / 44 | 500 | -0.02em | a section heading (`SiteHead` level 2), a 24-to-30 heading |
| `display.figure` | 36 / 48 | 48 / 64 | 56 / 76 | 500 | -0.02em | a big number or a price, tabular figures |
| `lead` | 16 / 26 | 16 / 26 | 18 / 28 | 400 | | the line under a heading; its tone stays on the element |
| `title.card` | 18 / 28 | 18 / 28 | 18 / 28 | 500 | | a card or tile title of the site |

The steps live in the tokens, `--grammar-type-<role>-size|line|weight|tracking` in `ramps.css`, which two `@media` blocks redefine
from 48rem and 64rem. The app writes `<Text role="display.hero">` or the class `starci-type-display-hero` and never a breakpoint.
`starci-grammar/site-type-role` (`FE_SITE_TYPE_ROLE`) refuses the group outside the site. No hfs slot marks the public site yet:
the proposed slot is `fe.site`, and until it exists a file is the site when it is a `Site…` or `Marketing…` owner of
`fe.components` or `fe.feature`, a route under the `(site)` or `(marketing)` group, or a `site…` capability of `fe.modules`.
Measure: `check:type`.

Type per region (counts: `type.region`, `type.view` in [proof/thresholds.yaml](proof/thresholds.yaml)):

| Region | Ranks it uses |
| --- | --- |
| page header | page heading (xl 18 / 500), one supporting line, one lowest-rank summary line |
| section header | section heading (level 2), optional supporting line |
| card | title (level 3, 14 / 600), body (ordinary or supporting, 14), meta (lowest, 12) |
| list row | title (md 14 / 500, the contract's unread weight when unread), one description line (14, muted), meta (xs 12) |
| stat cell | leading value, label (supporting, muted), unit lighter than the value |
| landing hero | display heading, ordinary-reading lead line |

**Tone** is the second axis of type, ordered by attention:

| Id | Tone | Use |
| --- | --- | --- |
| TONE-1 | default | ordinary content; both lines of a title and explanation the reader must read |
| TONE-2 | muted | a line that recedes because something beside it carries the meaning; every lowest-rank line; heading level 4 |
| TONE-3 | accent | one short span whose emphasis is already decided; never a paragraph, never repeated across peers |

Status is never a tone choice: success, warning, danger and information belong to the owners that carry them. What sits
behind a mark picks its colour token, by name, in every theme.

Choice `tone.choose.pair`: which token a status tone x paints with. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| on-tint | the content sits on a background of the tone: a tint, a tinted tile, a tinted band | the pair `x-soft` (the ground) with `x-soft-foreground` (the content) | story `status-pair--bare-marks` |
| solid | the content sits on a solid fill of the tone | the fill `x` with `x-foreground` | judgement |
| alone | a mark stands alone: no background of the tone behind it (a bare glyph, a count, a title on the page or on a neutral surface) | `x` itself | judgement |
| accent | the accent painted as text, on the page or on its tint | `--accent` alone, where the family lets its accent be text ([core](../grammars/core/README.md#material-and-why), [offset-pop](../grammars/offset-pop/look.md#type)); else, and on its tint, `--accent-soft-foreground` | judgement |

The app sets the values of `x`, `x-soft` and `x-foreground` in its own CSS and no gate judges them;
a family's default tones are proved at `contrast.statusSoft` and `contrast.text` in the package's stories. A family may
name an exception for a bare mark ([core](../grammars/core/look.md#chip-and-status), [offset-pop](../grammars/offset-pop/look.md#chip-and-status)).

## Paint

### Surface
A surface and its foreground always travel as a pair. Prefer the earliest that works:

| Id | Face | When |
| --- | --- | --- |
| SURFACE-1 | none: inherit the parent face | a layout container whose children own their faces; a page, a pane, a rail, a chat or log scroll region; a board column is not one, it is SURFACE-3's lane |
| SURFACE-2 | surface face + surface foreground | one bounded object (the card face); grammar-painted |
| SURFACE-3 | secondary surface + foreground | a neutral recessed box inside a region (a quote, an inset, inline code), a hover or pressed fill; never the ground of a region, but for a board column: the lane (owner 2026-12-02), the one region whose ground is this recessed face |
| SURFACE-4 | accent-soft + its soft accent text | a band the product deliberately raises; it still says in words why |
| SURFACE-5 | success-soft under the neutral foreground | a band whose outcome authority settled; before settlement it stays SURFACE-3 |
| SURFACE-6 | full accent, no foreground | a decorative slab carrying no copy and no control |

Soft faces are translucent, so contrast is measured on the composed pixels, never on the token.

**Soft ramps are for marks.** The `--grammar-soft-<hue>-<step>` ramps (the tone-soft pairs) paint chips, badges, tone dots and tone marks
only, never a ground: a surface, card, tile, figure, pane, panel or any large area takes the app palette's semantic surface tokens
(SURFACE-1 to SURFACE-3: `--surface`, `--surface-secondary`, `--default`) with their foreground pair, the label `--muted`, a figure's value
`--foreground`. A tone never tints a figure's digits; a figure that signals carries a soft flag chip under its value (no dot), and its change a soft delta chip after its value; the figures themselves stand on no ground of their own (`DNA-COMMON-FIGURES-FLAT`). Why: the
soft ramps carry a hue, the neutral one too, while an app's palette neutrals may carry none, so a soft ground tints a whole region
off the palette. Enforced by `starci-grammar/soft-ground` (`@starci/grammar scripts/lint/stylelint-plugin.mts`) on the Grammar's own sheets.

**The ground is the family's.**
The page stands on `--background`. Words, facts, key figures and a list that is only read stand on that ground ([composition](composition.md) LAYOUT-8);
what the reader presses or changes stands on it as an object of its own. The family paints the ground and the surfaces and decides how regions are told apart,
by raising a surface or by a divider ([core](../grammars/core/look.md#ground-and-surfaces), [offset-pop](../grammars/offset-pop/look.md#ground-and-surfaces)), so no app asks for a tinted page, a tinted well or a painted pane. A page shorter than the window stands on the same ground to the window's end.

**The board column lane (owner 2026-12-02).** Every column of a `Board`, in every grammar, stands on SURFACE-3, the neutral recessed ground
(SURFACE-3 at its family's value, never a decision colour: [core](../grammars/core/look.md#data-views), [offset-pop](../grammars/offset-pop/look.md#data-views)), at the card radius of the
surface role (`--grammar-radius-surface`, RADIUS-3), inset by the inline step (8), with its title and count chip (which parts from the
lane) above its cards. The cards stand on it as surfaces with their own edge (BOUNDARY-6), so each stage reads as one lane and the
columns are told apart by the ground and by the section-step gap (`DNA-COMMON-BOARD-ONE-WIDTH` keeps them one width). Why the lane is
not a card: the ground is recessed, with no edge and no shadow, so it is not a raised surface and a card on it breaks neither
BOUNDARY-6 nor `DNA-COMMON-NO-RAISED-SURFACE-IN-SURFACE` (that law counts `data-grammar-surface-card`, which a column is not); it is
the one region whose ground is not the page's, because a stage is a container you drop cards into and the lane's ground is what shows its extent
and its drop target (`DNA-CORE-BOARD-COLUMN-GROUND`). No app paints it.

**The layer chain** holds on every screen: page ground, then an owning surface, then its nested controls.
What the reader presses or changes stands in a surface; words, facts and page-level marks stand on the ground
([composition](composition.md) LAYOUT-8). A form is one unit: its fields and its actions stand in the same surface. A field takes its look from its host
(a card, a dialog, a drawer, a popover, a list or a table, or the page), so it always parts from what it stands on ([core](../grammars/core/look.md#field), [offset-pop](../grammars/offset-pop/look.md#field)). The app never passes a field variant (the prop types have none)
and never paints a box by hand: Grammar does not know such a box is a surface, and its field would vanish into it.

### Boundary
`separator` draws a line **between** things; `border` outlines **one** thing.

| Id | Edge | Rule |
| --- | --- | --- |
| BOUNDARY-1 | one seam between two bands | a presentation `Divider`, full-bleed |
| BOUNDARY-8 | two areas that meet | a change of ground is the edge where the family draws grounds apart: a hairline stands only between two areas of the same ground. A full-bleed pane reaches the bar below it (or the window's end), with no strip of ground between, at any head height; longer content grows it and the page scrolls once ([core](../grammars/core/look.md#edge-and-shadow), [offset-pop](../grammars/offset-pop/look.md#tabs-and-navigation)) |
| BOUNDARY-2 | per-row trailing lines | the last row drops its line: a set of n rows has n-1 lines |
| BOUNDARY-3 | one parent declaration for a uniform set | no row can miss or add a line |
| BOUNDARY-4 | inline-axis seams | exist only at the width where the columns exist |
| BOUNDARY-5 | an outline | belongs to a grammar object (media frame, code block, a quote's ground) |
| BOUNDARY-6 | a card | every card is the `--surface` fill at the card radius with its family's one edge, a border, a shadow or an outline ([core](../grammars/core/look.md#edge-and-shadow), [offset-pop](../grammars/offset-pop/look.md#edge-and-shadow)); a whole-action card answers hover and press as its family draws it. One depth: a surface never stands in a surface, so no edge is doubled. The overlay (a `Dialog`, `Drawer`, `Popover`) is the one floating layer (`--overlay-shadow`). `DNA-CORE-EDGE-TOP` |
| BOUNDARY-7 | a list of rows, wherever it stands (the page canvas, a card body, a Drawer or Dialog body, a `PaneSection`, a rail) | one look: plain rows on the surface, divided by hairlines (n-1), the rows indented under the section title (list body only), each a band with px-4 and p-4 where it touches the list's edge (the first row's top, the last row's bottom) or p-3 where it touches a divider, the divider and the hover fill running from the title's edge to the list's end (so longer than the text), no border around the list, no frame, fill, radius or shadow of its own, by default and with no theme hook; a family may stand a pressable `Section` list on the page in one surface ([core](../grammars/core/look.md#list-and-table), [offset-pop](../grammars/offset-pop/look.md#list-and-table)); `Section kind="list"` draws it by itself (`layout="settings"` keeps the rows flush with the title, with a control at the end). A row of a list or a table hovers with at most one quiet fill (the family's), never a scale or a transform; a selected row is marked by a fill of its own, as the contract's "Selected and hover" says ([contract](../grammars/contract.md#list)). A list is never a card, and a hand-made list (blocks divided by `Divider`) is refused. Lint: `starci-grammar/surface-in-surface`; `DNA-COMMON-LIST-ONE-LOOK` |

Elevation is the family's (contract: the card's edge).

### Radius
Seven corner roles and one knob. An app tunes only HeroUI's `--radius` in its brand.css; every corner of the Grammar is one of seven
roles, derived from it (owner: `@starci/grammar src/common/ramps.css` "CORNERS"). The values below are Common's at `--radius` 8px; a
family may bind a role to its own multiple of the same `--radius` ([core](../grammars/core/look.md#radius), [offset-pop](../grammars/offset-pop/look.md#radius)).

| Id | Role | Token | At 8 | Box |
| --- | --- | --- | --- | --- |
| RADIUS-1 | round | `--grammar-radius-round` | 50% | Avatar, IconTile, IconButton (the row "..." ghost button included), the number tiles, status dots |
| RADIUS-2 | pill | `--grammar-radius-pill` | 999px | an action: every Button variant and size, the Switch track and thumb, a suggestion pill, the Button skeleton |
| RADIUS-3 | surface | `--grammar-radius-surface` | 1.5 x radius = 12 | every surface (Card of every kind, a Board column, Popover, Menu and dropdown panels, Alert and Banner, Toast, a code block, Image and media, Dropzone) |
| RADIUS-4 | item | `--grammar-radius-item` | 1 x radius = 8 | a row inside a surface: a sidebar nav item, a menu, list box or select option, a row's hover or selected fill, a skeleton line |
| RADIUS-5 | overlay | `--grammar-radius-overlay` | 2 x radius = 16 | the Dialog, the Drawer and the phone bottom sheet (its inner corners), the command palette |
| RADIUS-6 | chip | `--grammar-radius-chip` | 6px, fixed | Chip and Badge, Kbd, inline code, Checkbox |
| RADIUS-7 | nesting | | | an inner corner is the outer corner less the padding between them, and never larger than the outer one: a 12 panel with 4 padding holds 8 options |
| RADIUS-9 | field | `--grammar-radius-field` | the surface corner = 12 | every value input or choice (Input, SearchField, Select trigger, ComboBox, the date fields and pickers, Textarea, CopyField, NumberField, every filter dropdown trigger) |
| RADIUS-8 | kept | | | the data bars (Meter, Progress, Funnel, Donut) keep HeroUI ProgressBar's bar radii; a table has no radius role; the corners a family keeps for itself are on its look page ([core](../grammars/core/look.md#radius), [offset-pop](../grammars/offset-pop/look.md#radius)) |

- **A filter is a choice, never a button:** a filter dropdown trigger beside a search field is a Select at the field role, not a pill.
- **One knob:** an app writes `--radius` and nothing else about corners: no literal `border-radius` in px or rem, no Grammar radius token and no
  `--field-radius` (`@starci/stylelint-canon` `starci/radius-role`). In the Grammar a corner names a role
  (`starci-grammar/no-literal`, which also refuses a step, `--radius` itself or a deleted radius token).
- A rounded surface that paints or lays out children also clips them.

## Room

### Measure
Prefer **fluid, then fitted, then capped; never fixed.**

| Id | Kind | Rule |
| --- | --- | --- |
| MEASURE-1 | page measure | a routed page adopts the page container's measure (default, reading, full); it never caps a region |
| MEASURE-2 | fluid | the region takes its host's width |
| MEASURE-3 | fitted | follows its content, always with a full-width cap |
| MEASURE-4 | capped | one step of the contract's width scale; prose caps at the reading measure; a form, auth panel or single-task region caps itself (a `formCompact` card for the one form with no page around it, or a capped centred region), never left-aligned in a wide column |
| MEASURE-5 | minimum height | a stable floor that still grows; the same floor in empty and populated states |
| MEASURE-6 | inherited height | fills a definite host height |
| MEASURE-7 | capped height | travels with a scroll owner; a cap without one clips silently |
| MEASURE-8 | one start edge | the page header band's ground is full width and its content takes the page measure, capped and centred like the body, so the title and the body share one start edge at every width; the content of the page body (a report page, and the content of a workspace pane that holds cards, `Pane content="cards"`) is capped at `--grammar-content-max` (80rem) and centred in the well, the ground filling the whole well; the pane grid and its side panes always span the full width, and a chat, graph or editor pane (`content="full"`) is never capped |

Every region that can receive long content carries a zero minimum width so it can shrink.

### Page tiers
Three viewport tiers, owned by Grammar and never written by an app ([composition](composition.md#responsive-5-the-page-tiers)): desktop from
1280 (page inset 32), tablet 768 to 1279 (24), phone below 768 (16). The gap between a report page's cards is 24, 16 on a phone (12 until the scale gains a 16 step); the
content is at most 1280 wide; the type stays 14 and 12 at every tier.

### Overflow
One owner per axis; two nested scrollers on one axis trap the reader.

| Id | Behaviour | When |
| --- | --- | --- |
| OVERFLOW-1 | visible | a child's ring, shadow or badge must cross the edge |
| OVERFLOW-2 | clipped | rounded surfaces, media crops, decorative regions; never text the reader needs |
| OVERFLOW-3 | scrolls one axis | content always exceeds it (a scroll region, a rail body) |
| OVERFLOW-4 | scrolls when needed | content sometimes exceeds it (wide tables, long code, chip rows with edge carets) |
| OVERFLOW-5 | contained | panels, drawers and overlays stop scroll chaining; never the page's own scroller |
| OVERFLOW-6 | no scrollbar | Grammar never shows scrollbars: every scroll area (pane, `PaneSection scroll`, drawer and modal body, ListBox, chat thread, tab strip, DataTable overflow) hides the bar and fades its edge where content continues (HeroUI ScrollShadow; a strip that scrolls only sideways takes its fade from its inline scroll); wheel, touch and keyboard still scroll; an app element with `overflow-y-auto` / `overflow-auto` is refused (lint `no-raw-scroll`) |

### Controls and headers on a phone
A phone header that is hand-built wraps a label onto two lines and draws buttons under 40px, so the floor is a law, measured on the rendered stories at the phone widths, and the header is a Grammar component.

| Id | Rule | Held by |
| --- | --- | --- |
| PHONE-1 | At 320, 360 and 390 wide every Button, IconButton, single-line field and menu trigger is at least 40px tall. Only an explicit `sm` control nested in an item or a dense toolbar sits below it; in a bar it draws at 40 as well, whatever size was passed. An app cannot shrink a control: there is no height prop, only the step | `DNA-COMMON-CONTROLS-PHONE-40`, `DNA-COMMON-HEADER-CONTROLS-40` |
| PHONE-2 | A button label and a header action or link is one line (FLOW-2's control one-line rule): a content-width button never wraps its label | `DNA-COMMON-BUTTON-ONE-LINE`, `DNA-COMMON-HEADER-FIT-ONE-LINE` |
| PHONE-3 | A header never overflows sideways. The links and actions that do not fit the row move, whole, into the three-line menu of `TopBar fit` (links first, then the quiet actions, the primary action last); they are never wrapped, scrolled or clipped | `DNA-COMMON-HEADER-NO-OVERFLOW` |
| PHONE-4 | A site header is `TopBar fit` (`navigationItems`, `actionItems`, `overflowLabel`), never a hand-built row of links and buttons | lint review; the scaffold SiteShell carries it |

The laws run on the stories at 320, 360 and 390 (`context.widths` of a measured law, [../grammars/contract.yaml](../grammars/contract.yaml)); the UI audit's layout lens reads the same four items on full-resolution crops of the first viewport and the header ([../project/gallery.md](../project/gallery.md) PROJECT-GALLERY-8).

### Text flow
The default (start-aligned, wrapping) is right far more often than any rule here.

| Id | Rule |
| --- | --- |
| FLOW-1 | start alignment; numeric columns compared down a column align end; centring only a single short line in a symmetric region; never justified |
| FLOW-2 | text wraps; no `nowrap` on translated or user text; controls, badges and tabs keep their own one-line rule |
| FLOW-3 | strings that can hold a URL, token or pasted value break inside words |
| FLOW-4 | one-line truncation only when the full value is reachable elsewhere and the accessible name stays whole; never on a value the reader acts on (price, status, error, deadline) |
| FLOW-5 | multi-line clamping only with an affordance that reveals the rest |

## Relations at a glance

| When you change | Check |
| --- | --- |
| a control's step | its corner role, glyph, label rank and the row's other controls ([scale.md](scale.md)) |
| a surface's face | the paired foreground, contrast on composed pixels, the controls' treatment |
| a card's `actions` band | separator count (`budgets.hairlinesPerCard`), its padding, the full-bleed hairline |
| a region's gap | its role (G2: monotonic against its parent and children), R1 against the inset of its box |
| a region's measure | `min-w-0`, overflow owner, truncation rules of its text |
