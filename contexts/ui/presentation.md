# Presentation

Presentation resolves values on boundaries the **app** owns, after composition chose the tree and the
components. Inside a grammar component every value is the grammar's. This file holds the relations between
space, type, paint and room; the values themselves are tokens and roles named by the grammar contract
([../grammar/contract.md](../grammar/contract.md)) and set by each grammar.

| The app may | The app must not |
| --- | --- |
| name the relation between blocks it places, through a role prop (`Stack`/`Cluster` `gap`, `Grid` `kind`, `PaneSection`, `Page` `chrome`) | choose or rebuild a component, its layout or its anatomy |
| set the measure, column count and order of its own content through the props that carry them | write any spacing value: a padding, margin, gap or space utility, an arbitrary value, a `style` |
| choose `Text` / `Heading` rank and tone props from the information rank | reach into a component with a selector or a passed class |
| resolve wrapping and overflow of its own content | write a colour, a px length or an arbitrary value |

Lint: `starci-fe/no-spacing-utility`, `starci-fe/no-arbitrary-value`, `starci-fe/no-raw-brand-value`,
`starci-fe/no-app-surface-paint`, `starci-fe/no-grammar-internal-selector`, `starci-fe/class-names-in-colocated-file`.

## Space

The grammar owns every distance, through tokens and the anatomy of its components. The app only names the relation between two blocks it placed side by side, because only
the app knows whether they belong together. Which lengths exist, which inset a box takes and where a margin may stand are the Grammar's own truths:
[Spacing](../grammar/common.md#spacing-one-scale-roles-for-gaps-and-levels-for-insets).

### The gap roles

Choice `space.choose.gap`: the relation between two siblings picks the role. The first row that applies wins, and the proximity law below caps it by the container. A flex
that holds two relations is two Stacks, one inside the other.

| Relation | Role as a gap (`GapRole`) | Rule id |
| --- | --- | --- |
| a separator or joined faces already divide the two | seam: no gap | GAP-0 |
| two lines read as one cluster (title and qualifier, field and help, value and unit) | `identity` | GAP-1 |
| companions inside one unit (glyph and label, a label and its control, chips of one set, a decision and its way out) | `inline` | GAP-2 |
| peers of one row or group, each read on its own (bands of a card, rows of a rail, the head, filter and body of one `Section`) | `row` | GAP-3 |
| independent blocks of one region, each with its own heading or edge (the groups of a rail, the sections of a `Grid kind="sections"`, the fields of a form) | `section` | GAP-4 |
| page regions with their own heading (summary above history, main and rail, header and body) | `region` | GAP-5 |

GAP-6 (a named major transition) takes the region step: the scale holds nothing above it.

### Laws

- **G1 Gap owns sibling distance**, never a margin or a child's padding (`DOUBLE_OWNER` otherwise). Equal peers get equal gaps.
- **G3 One relation per axis.** A wrapping chip or filter set takes inline on both axes (a wrapped line is the same set); a toolbar takes inline inside a group and
  section between groups; main and rail take region on both axes when they stack.
- **G4 Heading to content.** Title and its supporting line: identity. A section header and its content: row (G6). A page header and its body: region, or none when the
  body is a pane grid (`Page chrome="panes"`).
- **G5 Rows and messages.** Rows divided by lines: seam. A pill list: identity, so two hover fills never touch. Chat bubbles of one sender: identity; a sender change: row; a
  day divider: section.
- **G6 The proximity law.** Inside any container, its children stand at least one step closer than the container stands to its siblings, so a nested layout takes a role below
  its parent's, and a reader never sees a group whose inside is as loose as its outside. The defaults of the Grammar hold it; the author's `Stack` and `Cluster` follow the
  same ladder. Three exemptions: the region step is the ceiling; a box with its own edge (a card surface, an overlay) groups by that edge, so the comparison starts again
  inside it; and a stack of fields directly in a `Form` or `Fieldset` keeps the rhythm of [field](components/field.md) FIELD-3. Measure: lint
  `starci-grammar/gap-proximity` (the literal roles of nested layout elements in one file), and the DOM audit `node packages/grammar/scripts/audit-gap.mts <url>...
  [--storage-state file] [--json out]` (every container of a rendered page; it is not yet a step of `app check`).

A page body with nothing but one block takes no gap at all, and a `PaneSection` keeps its own unless the band is alone in its pane.

### Text edge

The page title, the tab labels and the section headings share one text edge with the card or pane box below them:
every tab bar, page, region or filter, starts on the content edge, with its first label or with its track as the family draws it
([core](../grammar/core/look.md#tabs-and-navigation), [offset-pop](../grammar/offset-pop/look.md#tabs-and-navigation)). The inset of a card is the one step between that edge and content.

### Padding ids

The `PADDING-*` ids name the clearance a boundary needs, not a step ([space.inset](../grammar/rule/space/space.inset.yaml) gives the step): PADDING-0 none (a child or the
content owns the edge: grouping containers, flush bands, lists in panels); PADDING-1 minimal (a marker over a canvas, the focus
clearance of a scroll region); PADDING-2 compact (an auxiliary strip); PADDING-3 the container inset (a card, a pane,
an overlay, a side facing a separator); PADDING-4 readable content, which takes the same container inset (reading
comfort is measure); PADDING-5 a page-level tab frame; PADDING-6 a low-density region; PADDING-7..9
responsive, indent and routed block inset (subordinate content indents at the inline start only, so the
reading measure stays). `MARGIN-0..6` are the same steps used as a named placement exception ([space.margin](../grammar/rule/space/space.margin.yaml)).

### Who writes what

| Owner | Writes |
| --- | --- |
| grammar | every number: the role tokens, the insets of every component, the bleed API, the row and bubble rhythm, and the `data-contract` stamps (`PADDING-*`, `GAP-*`) on each part |
| app | structure and relation names: `Stack gap`, `Cluster gap` (a wrapping set, one role on both axes), `Grid kind`, `PaneGrid` and `PaneSection`, `Page chrome`; measure and columns through props; everywhere else nothing |
| lint | `starci-fe/no-spacing-utility` (app class strings, R350), `starci-grammar/gap-proximity` (G6), `starci-grammar/surface-in-surface` (BOUNDARY-7), `starci-grammar/field-label` (FIELD-1), `starci-grammar/same-line-size` (FONT-8), `starci-grammar/table-cell-type` (FONT-9); proof TASTE-4 measures the rhythm on the live page |

## Type

The app chooses an **information rank**; the grammar realises it with a type role. Which role a text takes, its weight and how deep type nests are the Grammar's truths:
[Type](../grammar/common.md#type).

| Id | Rank | Type role |
| --- | --- | --- |
| FONT-1 | lowest supporting: small names (meta, badges, chips, counts, timestamps) | `caption`, `badge` |
| FONT-2 | supporting reading: a full supporting line | `body`, muted |
| FONT-3 | ordinary reading | `body` |
| FONT-4 | page heading: one per document | `title.page`, `Heading` level 1 |
| FONT-5 | leading value: the principal figure of a region | `figure` |
| FONT-6 | display: a landing introduction | `display.hero` |

- **FONT-7 One role, one size, one weight** everywhere it appears. Hierarchy comes from weight and tone, and structure must hold with both removed: weight refines a rank, never creates one.
- **FONT-8 One line, one size.** Words that stand side by side on one line share one size. A chip or `Badge` beside the words is below the ramp and exempt. A figure's lighter
  unit is not a second size on the line: it is the figure's own `unit` (DISCIPLINE-2). Lint: `starci-grammar/same-line-size` (no mixed `Text` steps among the direct children
  of one `Cluster`). Measure: `check:type`.
- **FONT-9 A table cell and a list row are read in a column of equals.** Their text takes the size of body copy, and the small one for a small name; a figure, a `Heading` or an
  `h1`-`h6` there is a heading drawn in a list. Lint: `starci-grammar/table-cell-type`. Measure: `check:type`.
- A heading's level is its document position and sets its size together, so tag and size never drift; levels stop
  at four, because a fifth means the page nested deeper than a reader holds. Lint:
  `starci-grammar/no-raw-structural-element`, `starci-grammar/no-text-heading` (R358).
- Body copy is never shrunk to fit a container; the layout is repaired instead.

App source states no type size of its own: `starci-grammar/no-raw-type-size` (`FE_RAW_TYPE_SIZE`) reports a Tailwind text-size utility, a `fontSize` and a CSS `font-size` in a
string, as a warning in the family's counting cohort. App stylesheets refuse a `font-size` that is not a token (`starci/token-only`) and the Grammar's private type tokens
(`starci/no-grammar-private-token`).

Known gap: no hfs slot marks the public site, so `starci-grammar/site-type-role` takes a file for the site when it is a `Site…` or `Marketing…` owner of
`fe.components` or `fe.feature`, a route under the `(site)` or `(marketing)` group, or a `site…` capability of `fe.modules`.

Type per region (counts: `type.region`, `type.view` in [proof/thresholds.yaml](proof/thresholds.yaml)):

| Region | Ranks it uses |
| --- | --- |
| page header | page heading, one supporting line, one lowest-rank summary line |
| section header | section heading (level 2), optional supporting line |
| card | title (level 3), body (ordinary or supporting), meta (lowest) |
| list row | title (the contract's unread weight when unread), one description line, meta |
| stat cell | leading value, label (supporting, muted), unit lighter than the value |
| landing hero | display heading, ordinary-reading lead line |

**Tone** is the second axis of type, ordered by attention:

| Id | Tone | Use |
| --- | --- | --- |
| TONE-1 | default | ordinary content; both lines of a title and explanation the reader must read |
| TONE-2 | muted | a line that recedes because something beside it carries the meaning; every lowest-rank line; heading level 4 |
| TONE-3 | accent | one short span whose emphasis is already decided; never a paragraph, never repeated across peers |

Status is never a tone choice: success, warning, danger and information belong to the owners that carry them.

Which token a tone paints with is [tone.by-ground](../grammar/rule/paint/tone.by-ground.yaml).

## Paint

### Surface
A surface and its foreground always travel as a pair. Prefer the earliest that works:

| Id | Face | When |
| --- | --- | --- |
| SURFACE-1 | none: inherit the parent face | a layout container whose children own their faces; a page, a pane, a rail, a chat or log scroll region; a board column is not one, it is SURFACE-3's lane |
| SURFACE-2 | surface face + surface foreground | one bounded object (the card face); grammar-painted |
| SURFACE-3 | secondary surface + foreground | a neutral recessed box inside a region (a quote, an inset, inline code), a hover or pressed fill; never the ground of a region, but for a board column: the lane, the one region whose ground is this recessed face |
| SURFACE-4 | accent-soft | a band the product deliberately raises; it still says in words why |
| SURFACE-5 | success-soft | a band whose outcome authority settled; before settlement it stays SURFACE-3 |
| SURFACE-6 | full accent, no foreground | a decorative slab carrying no copy and no control |

Soft faces are translucent, so contrast is measured on the composed pixels, never on the token.

What stands on SURFACE-4 and SURFACE-5 is painted by [tone.by-ground](../grammar/rule/paint/tone.by-ground.yaml); a tint is never the ground of a large area
([theme.soft-ramp](../grammar/rule/theme/theme.soft-ramp.yaml)).

**The ground is the family's.**
The page stands on `--background`. Words, facts, key figures and a list that is only read stand on that ground ([composition](composition.md) LAYOUT-8);
what the reader presses or changes stands on it as an object of its own. The family paints the ground and the surfaces and decides how regions are told apart,
by raising a surface or by a divider ([core](../grammar/core/look.md#ground-and-surfaces), [offset-pop](../grammar/offset-pop/look.md#ground-and-surfaces)), so no app asks for a tinted page, a tinted well or a painted pane. A page shorter than the window stands on the same ground to the window's end.

**The layer chain** holds on every screen: page ground, then an owning surface, then its nested controls.
What the reader presses or changes stands in a surface; words, facts and page-level marks stand on the ground
([composition](composition.md) LAYOUT-8). A form is one unit: its fields and its actions stand in the same surface. A field takes its look from its host
(a card, a dialog, a drawer, a popover, a list or a table, or the page), so it always parts from what it stands on ([core](../grammar/core/look.md#field), [offset-pop](../grammar/offset-pop/look.md#field)). The app never passes a field variant (the prop types have none)
and never paints a box by hand: Grammar does not know such a box is a surface, and its field would vanish into it.

### Boundary
`separator` draws a line **between** things; `border` outlines **one** thing.

| Id | Edge | Rule |
| --- | --- | --- |
| BOUNDARY-1 | one seam between two bands | a presentation `Divider`, full-bleed |
| BOUNDARY-8 | two areas that meet | a change of ground is the edge where the family draws grounds apart: a hairline stands only between two areas of the same ground. A full-bleed pane reaches the bar below it (or the window's end), with no strip of ground between, at any head height; longer content grows it and the page scrolls once ([core](../grammar/core/look.md#edge-and-shadow), [offset-pop](../grammar/offset-pop/look.md#tabs-and-navigation)) |
| BOUNDARY-2 | per-row trailing lines | the last row drops its line: a set of n rows has n-1 lines |
| BOUNDARY-3 | one parent declaration for a uniform set | no row can miss or add a line |
| BOUNDARY-4 | inline-axis seams | exist only at the width where the columns exist |
| BOUNDARY-5 | an outline | belongs to a grammar object (media frame, code block, a quote's ground) |
| BOUNDARY-6 | a card | every card is the `--surface` fill at the card radius with its family's one edge, a border, a shadow or an outline ([core](../grammar/core/look.md#edge-and-shadow), [offset-pop](../grammar/offset-pop/look.md#edge-and-shadow)); a whole-action card answers hover and press as its family draws it. One depth: a surface never stands in a surface, so no edge is doubled. The overlay (a `Dialog`, `Drawer`, `Popover`) is the one floating layer (`--overlay-shadow`). |
| BOUNDARY-7 | a list of rows, wherever it stands (the page canvas, a card body, a Drawer or Dialog body, a `PaneSection`, a rail) | one look: plain rows on the surface, divided by hairlines (n-1), drawn by `Section kind="list"` with no theme hook; whether the list is bare or stands in one surface is LAYOUT-8 ([composition](composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason)). A row hovers with at most one quiet fill, never a scale or a transform; a selected row is marked by a fill of its own ([contract](../grammar/contract.md#list)). A list is never a card, and a hand-made list (blocks divided by `Divider`) is refused. Lint: `starci-grammar/surface-in-surface` |

Elevation is the family's (contract: the card's edge).

### Radius
Which corner a box takes, by its role. Every corner derives from the one an app sets ([theme.owner](../grammar/rule/theme/theme.owner.yaml)); the multiples are the family's
([core](../grammar/core/look.md#radius), [offset-pop](../grammar/offset-pop/look.md#radius)) over Common's ramp (`@starci/grammar src/common/ramps.css` "CORNERS").

| Id | Role | Token | Box |
| --- | --- | --- | --- |
| RADIUS-1 | round | `--grammar-radius-round` | Avatar, IconTile, IconButton (the row "..." ghost button included), the number tiles, status dots |
| RADIUS-2 | pill | `--grammar-radius-pill` | an action: every Button variant and size, the Switch track and thumb, a suggestion pill, the Button skeleton |
| RADIUS-3 | surface | `--grammar-radius-surface` | every surface (Card of every kind, a Board column, Popover, Menu and dropdown panels, Alert and Banner, Toast, a code block, Image and media, Dropzone) |
| RADIUS-4 | item | `--grammar-radius-item` | a row inside a surface: a sidebar nav item, a menu, list box or select option, a row's hover or selected fill, a skeleton line |
| RADIUS-5 | overlay | `--grammar-radius-overlay` | the Dialog, the Drawer and the phone bottom sheet (its inner corners), the command palette |
| RADIUS-6 | chip | `--grammar-radius-chip` | Chip and Badge, Kbd, inline code, Checkbox; the same in every theme |
| RADIUS-7 | nesting | | an inner corner is the outer corner less the padding between them, and never larger than the outer one |
| RADIUS-8 | kept | | the data bars (Meter, Progress, Funnel, Donut) keep HeroUI ProgressBar's bar radii; a table has no radius role |
| RADIUS-9 | field | `--grammar-radius-field` | every value input or choice (Input, SearchField, Select trigger, ComboBox, the date fields and pickers, Textarea, CopyField, NumberField, every filter dropdown trigger) |

- **A filter is a choice, never a button:** a filter dropdown trigger beside a search field is a Select at the field role, not a pill.
- In the Grammar a corner names a role (R363 `starci-grammar/no-literal`, which also refuses a step, `--radius` itself or a deleted radius token).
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
| MEASURE-8 | one start edge | the page header band's ground is full width and its content takes the page measure, capped and centred like the body, so the title and the body share one start edge at every width; the content of the page body (a report page, and the content of a workspace pane that holds cards, `Pane content="cards"`) is capped at `--grammar-content-max` and centred in the well, the ground filling the whole well; the pane grid and its side panes always span the full width, and a chat, graph or editor pane (`content="full"`) is never capped |

Every region that can receive long content carries a zero minimum width so it can shrink.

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
A phone header that is hand-built wraps a label onto two lines and draws small buttons, so the header is a Grammar component.

| Id | Rule | Held by |
| --- | --- | --- |
| PHONE-1 | At 320, 360 and 390 wide every Button, IconButton, single-line field and menu trigger has its one height ([token.size](../grammar/token/size.yaml)); an app has no prop to shrink it | judgement |
| PHONE-2 | A button label and a header action or link is one line (FLOW-2's control one-line rule): a content-width button never wraps its label | judgement |
| PHONE-3 | A header never overflows sideways. The links and actions that do not fit the row move, whole, into the three-line menu of `TopBar fit` (links first, then the quiet actions, the primary action last); they are never wrapped, scrolled or clipped | judgement |
| PHONE-4 | A site header is `TopBar fit` (`navigationItems`, `actionItems`, `overflowLabel`) for plain links and `SiteHeader` when an entry opens a panel of links (`sidebar.choose.places`), never a hand-built row of links and buttons | lint review; the scaffold SiteShell carries it |

The UI audit's layout lens reads the same four items on full-resolution crops of the first viewport and the header ([../project/gallery.md](../project/gallery.md) PROJECT-GALLERY-8).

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
| a region's gap | its role, against its parent and children (G6) and the inset of its box |
| a region's measure | `min-w-0`, overflow owner, truncation rules of its text |
