# List and table

Contract: [List](../../grammar/contract.md#list), [Section](../../grammar/contract.md#section), [Data views](../../grammar/contract.md#data-views). Vendor: [ListBox, Table](../../grammar/heroui.md#table). How they are drawn: [core](../../grammar/core/look.md#list-and-table), [offset-pop](../../grammar/offset-pop/look.md#list-and-table).

## Job
Show several of one kind of thing in a page section, with equal rows the reader can scan and compare (COLLECTION-1).

## Choose

Which component: [pick/scan/list-table.role](../pick/scan/list-table.role.yaml) `list-table.choose.role`. Bare, one surface, a card each or a table: `list-table.choose.surface`.
The stages of one process: [pick/state/state.progress](../pick/state/state.progress.yaml) `state.choose.progress`.

- **List.** The rows draw their own lines and, where LAYOUT-8 gives them one, their surface; a list of blocks divided by `Divider` is never made by hand.
- **Catalog.** The toolbar stands between the region's head and its groups. When the page title already names the catalog the region is headless (`ariaLabel`): never a second visible title that repeats the page.
- **Timeline.** Numbered steps that are only read are a `StepSequence` ([identity-mark](identity-mark.md) `step-sequence`). An entry of a run states its `status`; an entry with neither `status` nor `state` claims no outcome.
  A failed step or a pending approval takes `isAttention`. The title names the step and one meta line follows; no status word repeats the mark, and a step not reached yet has no meta.
- **Stepper.** One failed stage takes the error state. It names every stage while the names fit and only the current one otherwise, so no name is shortened for it.
- **ListBox.** An item is either selectable or a link: a list whose items go somewhere (a Data nav, mail rows) is `selectionMode="none"` with an `href` on each.
- **CheckList.** It only tells and takes no press; checks the reader ticks are a `CheckboxGroup`. Never a hand-styled `<ul>` with raw check icons.
- **Key figures** are `Section kind="figures"`. A strip under a heading uses `ariaLabel`; one that owns its heading uses `title`. A figure that leads somewhere takes `href`.

## Section head
A `Section` head is one row: the label and an optional count or fact at the start, at most ONE thing at the end. Only a count that is work waiting (`isAttention`) is a chip; any other is words (`chip.choose.repeat`).

The one thing at the end is the pill that shows the section's data another way (`tabs.choose.role:switch`), a `Link variant="head"` to where the section leads, an info `IconButton`, or a `border` `Button` without an
icon ("Gắn thêm provider" at the end of "Provider đã gắn 2"). Never the commit: lint `starci-grammar/section-head-action`.

No description stands under the label. A `caption` says what is above it (its source, its period) and stands below the list or table. An instruction is read before what it explains, so it is never a caption: it stands above, as the first
`Text` of the section or in the form's own field descriptions.

## Filter row
A section's `filter` is one row in the order given: `Tabs kind="filter"`, then the `SearchField`, then its `Select`s, which are `compact`. The row lays them out and wraps them itself, so an app wraps them in no `Cluster` or `Grid` and
gives them no width. This row is where a `Tabs kind="filter"` stands in a page or pane body (lint `starci-grammar/tabs-in-well`). Story `Surfaces/Section filter row (0.43.1)`.

## Rows
**A row carries its own facts, no card.** A row that is one thing among many (a thread, a run, a connection) holds a detail line (`description`), a trailing status (`badges`), its time (`meta`) and ONE `border` command (`action`) itself.
The app names the parts; where each stands at each width is the grammar's, and an app hides or moves none with CSS.

| The fact about the row | What says it |
| --- | --- |
| it opens something | `href`, or `onPress` for a drawer; `onFollow` beside an `href` closes its owning popover. No "Xem" button |
| its rows end in a time, a chip and a command that should line up down the list | `trail="aligned"` on the list |
| it is the page on screen, in a list that navigates (docs, guides) | `isCurrent`, never `state` |
| it waits for the reader, or leads its list | `edgeTone`; the words stay in a badge or the `meta`, because a bar is never the only signal, and it is no status |
| it reports an outcome | `verdict`; `edgeTone` wins when both are set |
| the person has not read it | `emphasis: "unread"` with `unreadLabel`, the word a screen reader hears. Reading it changes this and nothing else |
| it names an AI agent | `isAgent` ([identity-mark](identity-mark.md) "The AI Chip") |
| its card is read before its one command (a Board card) | `actionPlacement="foot"` |
| its command and menu are secondary to its own press (a Board card's "take the lead") | `actionsAtRest: "hidden"`. A row's only way to its command stays visible |
| it is shown, not used (a demo, a reel, a design board, a phone menu whose whole row is the press) | `actionsInert`. A command that exists but is unavailable is `isDisabled`, a different fact |
| it is one line of a version diff | `diff` (`added`, `removed`, `changed`) with `diffLabel` in the app's words ("Đang dùng", "Sau khi duyệt"); a changed row's `change: { from, to }` |

A `description` may be a node: inline text with small marks ("@chatbot · [logo] Email · [logo] Chat").

**A row of facts** is `layout="keyValue"`: `title` is the key, `value` the content. It is for facts of one thing that carry a state or a command at their end; facts that are only read are a `DescriptionList` (COLLECTION-4). Never title and
subtitle for facts. **A row of settings** is `layout="settings"`, its control in `control`.

**While it loads** a list with no row to measure draws placeholder rows of its layout by itself. A block that knows more passes placeholder rows of the same shape as `items`, with the real label of an `action` and the state it expects, never a blank.

## Table
A table is flat in a `Section` (title, count, one action), its filters in the section's `filter`, the source or the period in its `caption`; the figures that summarise it are a `Section kind="figures"` above. Never in a card (COLLECTION-4, R351).

- **Sorting.** `allowsSorting` on a column; `sort` and `onSortChange` on the table hold the state, and the app orders the rows. A standing order the reader always wants (overdue first) is the default, not a press.
- **Pager.** The `footer` slot holds a `Pagination` with its `summary` ("1-4 of 8 results").
- **Empty.** A filter that matches nothing adds its clear-filter command.
- **Opening a row.** `href` (middle-click, a new tab and Enter work), or `onRowAction` when it opens a drawer. A value edited in place takes the column `editor`.
- **Columns.** By default the first text column fills and numeric ones fit. `width: "fill"` takes the rest, `"fit"` its content; numbers take `align="end"` or `isNumeric`; `hideBelow` drops a column and `priority="low"` lets it fold on a
  narrow table. `isRowHeader` marks the column that becomes the title on a phone.
- **On a phone** the table is a list from three columns by itself. Bare numbers read as a matrix take `phone="table"` with the lesser columns `priority="low"`; `phone="cards"` keeps each value under its label.
- **Totals.** `totals` holds figures of the columns; stats that are not column figures stay a `Section kind="figures"`.
- **A status the whole row answers** is `groundTone`, which may stand with `edgeTone`; the status stays a word in a cell.
- **Selecting on a phone** starts with a long press: give `selectRowLabel` and `selectedCountLabel`, which a screen reader hears.
- **Filling a height.** `fill` in a `Section fill` cell of a stretched `Grid`.

### Expandable row
The table keeps no expansion state: the app holds which rows are open and hands the detail to `renderDetail` (null while closed). NEVER put a detail in a cell: it takes one column's width, stretches the record and leaves the other cells
floating in an empty area. A total in a detail waits for its lines: no "0" while they load. The caret is `RowExpander` (from `@starci/grammar/common`), in the LAST cell of the row, an `isLabelHidden`, `align: "end"` column ([icon.caret](../../grammar/rule/icon/icon.caret.yaml)); its `label` says what it opens ("Xem chi tiết đơn 1042"). Story `Surfaces/Table expandable rows`.

## Board
`BoardColumn.canDrop(move)` answers one of three, held to every way of moving a card:

| Answer | When | What the app does |
| --- | --- | --- |
| `boardAllow` | the move stands | moves the card in `onMove` |
| `boardRefuse(reason)` | the stage may not take it | nothing moves; the reason is shown and announced, and `onRefuse(move, reason)` may also raise a Toast |
| `boardNeedsData(kind)` | the move needs an answer (a booking time, the reason a lead was lost) | opens its dialog in `onNeedsData(move, kind)` and moves the card when the person confirms; `moveLabels.announceAsk` is what a screen reader hears |

`dropHint` says what a drop there leads to, because colour is never the only cue. `endBand` is one more place after the last stage (a lead that was lost, an item to archive), there only while a card is dragged. Mouse, touch, keyboard and screen
reader drag by one path of the Grammar, so no app writes its own. Known gap: react-aria's own drag words ("Started dragging") come only in the locales it ships; the Board's words are the app's.
Stories `Surfaces/Board refused drop (0.46.2)`, `Surfaces/Board drag and drop`.

## Rules
COLLECTION-1..4, BOUNDARY-2..3, BOUNDARY-7, LAYOUT-3, LAYOUT-8, OVERFLOW-4, FLOW-1, FEEDBACK-2, STATE-8, CTA-6. Lint: `starci-grammar/card-is-object`, `surface-in-surface`,
`row-title-link`, `table-cell-type`, `list-item-has-key`, `no-commit-in-collection-item`. Proof: TASTE-3, TASTE-10, UX-5.
