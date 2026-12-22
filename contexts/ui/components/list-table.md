# List and table

Contract: [List and Table](../../grammars/contract.md#list). Vendor: [ListBox, Table](../../vendor/heroui.md#table).

## Job
Show several of one kind of thing in a page section, with equal rows the reader can scan and compare
(COLLECTION-1).

## Choose

Choice `list-table.choose.role`: which collection carries the rows. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| list | rows of peers, wherever they stand (an existing surface, the page canvas), bounded or searched, filtered or paged: entities with a name, one description line, a few facts and actions | `Section kind="list"` of typed `items` (`ListRow`), with its required `empty` state and `Tabs kind="filter"` in its `filter` slot when the list narrows; its title is the list's one heading and accessible name. It draws the one look of BOUNDARY-7 by itself (flat rows, hairlines, aligned with the title), so a hand-made list of blocks divided by `Divider` is never written, and it is never a card | type: a list needs `items` and `empty`; lint `starci-grammar/surface-in-surface`; `DNA-COMMON-ROW-DESCRIPTION-ONE-LINE`, `DNA-COMMON-LIST-ONE-LOOK` |
| catalog | several lists or groups narrowed by one toolbar (filter tabs, a search, its selects) | a `Section` (kind `region`) whose `filter` slot holds the toolbar, a flat row between its head and the groups, and the groups as its children; never a card (a toolbar is a row on the surface). When the page title already names the catalog, the region is headless: `ariaLabel` in place of `title`, never a second visible title that repeats the page | type: `filter` on a region or a list section; a region takes `title` or `ariaLabel`, never both; story `Surfaces/Section filter row (0.43.1)` |
| timeline | events in time order, or the steps of one run | `Timeline`, each entry with its `status` (one round 20 tile, case 1 of the status-mark rule); an entry that needs the reader (a failed step, a pending approval) takes `isAttention` | `DNA-COMMON-TIMELINE-STATUS-TILE` |
| process | the stages of one process the reader follows (read, index, extract, review) | `Stepper` with its stages; the current stage is marked and a failed stage takes the error state | type: stages are typed data |
| table | records compared across many columns, sorted or bulk-selected | never in a card (COLLECTION-4), one layout: a `Section` (title, count, fact, one action) → its `filter` row (`Tabs kind="filter"` with counts, a `SearchField size="sm"`, its selects) → a flat `DataTable` → the `DataTable footer` pager → one `Section caption` (the source or the period, muted). The flat figures that summarise the table are their own `Section kind="figures"` above. In Common and Offset Pop the table has one look on every ground (the page, a pane, a drawer, a dialog): no fill, radius, shadow or outer edge (Core draws HeroUI's table: a grey head and white rows in one rounded surface); the header labels muted over a 1px `--border` line; cells at the row step, 12 inline; rows divided by `--separator` hairlines; the first column on the content's start edge and the last on its end edge; numbers end-aligned in tabular figures (`align="end"` or `isNumeric`); a group row muted 600 under a `--border` line with no fill; a pressable row hovers and a selected row shows as BOUNDARY-7 draws a row. When paginated, the `footer` slot stands 12 under the last row with no line of its own: `Pagination` with its `summary` ("1-4 of 8 results", muted, at the start), the pages at the end, the current page on `--default` at 500. Empty keeps the header and draws an unframed `EmptyNotice` centred in the body (a filter that matches nothing adds its clear-filter command); loading keeps the real header, locks the filter row and draws skeleton rows of the real row height; an error replaces the body under the header. A row that opens its record takes `href` (a real link in the table and in the phone list: middle-click, new tab, Enter, focus ring, router navigation), or `onRowAction` when it opens a drawer (the whole row is the one pressable, with keyboard); a value edited in place takes the column `editor`; a column that may fold on a narrow table is `low` priority. Column sizing: `width` `"fill"` (the rest, with `minWidth`, `truncate` = one line + ellipsis + tooltip) / `"fit"` (its content, never wraps; a cell of buttons keeps them on one line and its column sizes to them) / px, `hideBelow` `"tablet"|"desktop"`, table `resizable` (drag, remembered per `id` in localStorage) and `phone` (`list` under 768 by default from three columns: each row a flat `ListRow`, the first column the title, the rest one muted line without column names, so it is for values that name themselves; a table of bare numbers takes `phone="table"` with its lesser columns `priority="low"`; `hideBelow` holds in the list too); by default the first text column fills and numeric ones fit; the row title is plain text, never a `Link`, and cells take the row type (14 / 500 primary, 14 muted secondary, 12 for a small name; the row header 14 / 500; the header and cells as [presentation](../presentation.md#type) FONT-7 sets them) | R351; `check:type`; lint `starci-grammar/card-is-object`, `starci-grammar/row-title-link`, `starci-grammar/table-cell-type` |
| pick | picking one item is the task (a list inside a panel) | `ListBox`; a navigation-like list selects by fill with no check; a list whose items go somewhere (a Data nav, mail rows) is `selectionMode="none"` with an `href` on each item, a real link: an item is either selectable or a link |
| icon bullets | short points of a band or a plan, each about one thing it names with a glyph (control, team, alerts), read only | `CheckList` with `icon` per item (the glyph on the toned disc in place of the check; lead and sentence in one `label`); never a `Section` of `Cluster`s with a hand-placed icon | DNA-COMMON-CHECKLIST-ICON-DISC |
| checklist | a list of verified inclusions, exclusions, fit/no-fit comparisons, or interactive handover checks | `CheckList` (`label`, `items` with `status: "included" \| "excluded" \| "checked" \| "unchecked"`, optional `onToggle`); keep `Section kind="list"` for record rows and `CheckboxGroup` for form field selections submitted with a `Form` | type: typed `items` (`NoChildren`); lint `no-hand-built-lookalike`, `no-typed-arrow` |

A list is one `Section kind="list"` wherever it stands (COLLECTION-1): its head, filter and rows stand one row step (12)
apart, and it supplies the list's one heading and accessible name. A
`DataTable` is never placed in a `SurfaceCard` (R351). A list's note is its `caption`. Title, count, filters
and the page command belong to the section's head. A row that leads to its record supplies a native
title destination with `href`; `onFollow` can close its owning popover alongside that navigation. Without a destination
there is no `onFollow`. Its commands and menu remain separate targets beside the title, and loading removes the link.

A pressable row (`ListRow`, a `Section kind="list"` row or a `Board` item, with `onPress` or `href` and no own `action`, `menu` or `control`) ends in a muted decorative `chevron-end` (mirrored in RTL), after its fact and badges; a row that is not pressable, or that has its own action, menu or control, draws none.

Key figures are `Section kind="figures"`, the flat figures, wherever they stand: a muted label over a foreground value, an optional
soft delta chip after it and an optional soft flag chip under it, no tile, no ground and no outer border, only thin inner hairlines between figures (`DNA-COMMON-FIGURES-FLAT`; [contract](../../grammars/contract.md#section)
Section owns its look). A strip already under a heading uses `ariaLabel` and adds no visible heading; a strip that owns its
heading uses `title`.

## Filter row
A section's `filter`, a list's or a region's, is ONE flat row in the order given: `Tabs kind="filter"`, then the `SearchField`, then its
`Select`s, the controls on one bottom edge at the inline gap. The tabs hug their labels, the search grows into what is left (never under
12rem), each select keeps its own width; a peer that no longer fits wraps to the next line. Below 48rem of the row's own width the tabs and
the search each take a full line, and the selects follow by their look: a `compact` or `pill` select keeps its content width and shares a
wrapping line with the next one, a `field` select takes a full line. A filter row's selects are `compact`. Every select of the row, whatever
its look, has the search field's corner (the surface role, RADIUS-3 of [presentation](../presentation.md#radius)): a filter is a choice, not a
button, so it is never a pill. A table has no radius (RADIUS-8). The row lays the peers out itself,
so an app wraps them in no `Cluster` or `Grid` and gives them no width. The `filter` row is where a `Tabs kind="filter"` stands in a page
or pane body (lint `starci-grammar/tabs-in-well` passes it there). Story `Surfaces/Section filter row (0.43.1)` (one row wide
and the narrow step, compact and field selects).

## Inert actions

`ListRowData.actionsInert` (0.64.80) draws the row's `action`, `menu` and `control` as a picture: no pointer, no focus, out of the accessibility tree (`inert`), and a press over them reaches the row beneath, so a
pressable row still opens. It is for a row shown, not used (a product demo, a reel, a design board, a phone menu whose whole row is the press); a command that exists but is unavailable is `isDisabled`, a different fact. The
chevron-only end of a pressable row (a row with `href` or `onPress` and no command) is a mark too and never takes a press, so no app overrides the pointer on `starci-core-list-row-actions`.

## Row edge tone
A row that waits for the reader (a pending approval) or leads its list (the most recently opened) takes `edgeTone` (`RowEdgeTone`: `accent`, `success`, `warning`, `danger`): a
2px bar on its start edge in the theme token of the tone (`--accent`, `--success`, `--warning`, `--danger`), an inset shadow so the content never moves,
kept under hover. It is a field of the row, not a prop of the list: `ListRowData.edgeTone` (a `Section kind="list"` item, a `Board` item) and `DataTableRow.edgeTone` (a table
row on its first cell, and its phone list row). The words stay in a badge or the meta (the bar is never the only signal); it is never a fill, and it is not a status: use `state` or a badge
for that. `verdict` (success and danger, for a row that reports an outcome) draws the same bar; `edgeTone` wins when both are set. A selected table row takes the accent soft fill and keeps the bar (a selected row never draws a bar of its own: the contract's "Selected and hover"). No theme hook. Story `Surfaces/Row edge tone (0.45.1)`.

## Unread row
A row the person has not read takes `emphasis: "unread"` (`ListRowData`: a `Section kind="list"` item, a `Board` item), the fact a `ListBox` item already states with the same name and value. Its title takes the strong weight (semibold) and an accent dot follows it on the title line, so the row's box does not change and

A row that names an AI agent (a member in a members list) takes `isAgent` (`ListRowData`; `ListBox` items too): the title is followed by the AI Chip, which [identity-mark](identity-mark.md) "The AI Chip" owns.
a pressable or linked title keeps the weight; the description and the meta stay muted. The dot is decorative and the weight is not a name: pass `unreadLabel` (the app's word, "Unread") and it is read before the title (a diff row's `diffLabel` is visible text over its title instead). One look, no prop for the dot's colour, no read-state style: a read row is the plain row.
It is a fact of the row, not a status: the badge and the meta keep the words ("2 min ago"), and `state` and `edgeTone` are unrelated. A list that marks rows read as they are opened changes the row's `emphasis` and nothing else. `ListBox` keeps its own unread look (the strong weight on label and description).

Evidence (Rule 1). NIVO console shell canvas, repository `nivoos-lite` at `8759c8ab`, `.starcistacks/canvas/`: `GRAMMAR-GAPS.md:11` (G3: an unread mark on a list row, dot plus strong weight; `ListBox` has `emphasis: "unread"`, `ListRow` has none);
`pages/05-notifications-panel.html:57` and `pages/06-notifications-list.html:42` (the notification panel and the full list, each asking for the mark on `ListRow`). Story `Surfaces/Unread row (0.46.0)`.

A list row with two or more end parts (a `value` such as its holder, `badges`, a command) keeps its title readable in a narrow list: under 36rem of the list's width the copy takes the first line beside its leading mark and the end parts stand under it on the title's edge, each on its own line; from 36rem they share the title's line. A row's "..." menu never takes a line of its own: in a narrow list it stays at the end of the first line. Story `Status marks/NarrowRowsAndPinkChip`.

## Table totals, row ground, phone selection
`DataTable totals` ({ label, values by column id }) is one row after the last row: the label in the first column, each figure in the cell of its own column (the same end alignment and tabular figures as the rows above), semibold on an opaque secondary-surface ground over a `--border` line. Where the table scrolls (`maxBlockSize` or `fill`) the row is sticky at the foot of the scroll region, directly over the `footer`; in a table as tall as its rows it is the last row. It is not a data row (not selectable, not pressable) and is drawn only when the table has rows (not while loading, failed or empty). On the phone list it is the last item, each figure prefixed by its column label. Stats that are not column figures stay a `Section kind="figures"` ribbon.

`DataTableRow.groundTone` (`accent`, `success`, `warning`, `danger`) paints the whole row in the tone's soft pair (`x-soft` behind, `x-soft-foreground` on the words), beside `edgeTone` (the 2px bar; both may be set). Use it for a status the whole row answers; the status stays a word in a cell (colour is never the only cue). A selected row's grey fill and accent bar come over it; a pressable row darkens it a step on hover.

On the phone list a table with `selectionMode` starts selecting on a long press (500 ms, a drift over 10 px cancels): the row is selected, every row shows a 24px check mark (a real checkbox, named by `selectRowLabel`, is each row's keyboard and screen-reader control and is the long press's keyboard equivalent), and from then on a press toggles a row instead of running its `onRowAction` or `href`. `selectedCountLabel(count)` is the polite live status. At 768 and above the table keeps its selection column. Stories `Surfaces/Table totals, row ground and phone selection (0.46.2)`.

`Board`: `BoardColumn.canDrop(move)` answers `boardAllow` (let in), `boardRefuse(reason)` (refuse) or `boardNeedsData(kind)` (take the drop once the app has asked). A refusing column is still a place the drag reaches, so it can say no: while the card is over it, it outlines in the danger token and writes its reason; dropped there, the card stays where it was and `onMove` does not run, the reason stays written in the column for five seconds, is announced (`role="status"`) and goes to `onRefuse(move, reason)` so the app may also raise a Toast. A `needsData` column is a drop place that asks: the card stays where it was, `onMove` does not run, and `onNeedsData(move, kind)` lets the app open its dialog (a booking time, the reason a lead was lost) and move the card itself when the person confirms; `moveLabels.announceAsk` is what a screen reader hears. Every way of moving a card is held to the same three answers. Story `Surfaces/Board refused drop (0.46.2)`, `Surfaces/Board drag and drop`.

**Every input drags a card.** The drag is react-aria's (`useDrag` on the card, `useDrop` on each stage and the band), so one path serves every input and no app writes its own: a mouse drags a card at once; a touch screen (a phone, a tablet) lifts it on a long press and drags it with the finger, and a card held within the outer 15% of the stages' width scrolls them one stage at a time (one stage shows at a time on a phone; the step jumps instead of gliding when the person asks for less motion); a keyboard starts the drag with Enter on a focused card that has no press of its own, and a screen reader (VoiceOver, TalkBack, NVDA, JAWS) by activating the card or by its own drag gesture; then Tab walks the stages and the band (each is focused and read by its title), Enter drops and Escape cancels. Alt and the left or right arrow stay the one-step move of a focused card, the only keyboard path of a card that opens on press. A press on a control inside a card (its title, a link, its menu) is never a drag. Known gap: react-aria's own drag words ("Started dragging", "Drop complete") come only in the locales react-aria ships, so in another language a screen reader hears them in English; the Board's own words (`moveLabels`, a refusal's reason) are the app's.

**A card that is dragged.** A draggable card shows its grip (six dots at the start edge) on hover and focus, and always on a touch screen, which has no hover; the whole card is the drag source, and its long press opens no system callout or text selection. While it is dragged it leaves the ORIGIN SLOT (`data-grammar-row-origin`: a dashed, emptied card where it stood) and travels as the lifted card (the drag image: the card face on the popover shadow, no tilt and no scale). The stage under the pointer opens the DROP SLOT at the head of its cards: a dashed card-sized place in the accent carrying `BoardColumn.dropHint` (a title and what the drop leads to), and the stage takes a soft accent ground; a refusing stage draws no slot, only its reason. `Board endBand` is one more place after the last stage (a lead that was lost, an item to archive): a wide dashed band that exists only while a card is dragged, answering `canDrop` like a stage, with `toColumnId` its `id`; by the keyboard it is the stage after the last. The colour is never the only cue: the slot and the band say in words what the drop does.

## Expandable row

`DataTable` keeps no expansion state and draws no detail: the app holds which rows are open and draws the detail itself (under the row's words in a cell, or in a row of its own). What Grammar draws is the caret: `RowExpander` (`isExpanded`, `label`, `onExpandedChange`; from `@starci/grammar/common`), put in the LAST cell of the row (an `isLabelHidden`, `align: "end"` column), so it stands at the row's END (the caret law of [scale.md](../scale.md) "Icons": the caret that expands in place ends its row, like HeroUI's accordion). ONE chevron, down while closed and turned up (-180, the short motion, reduced motion removes the turn) while open, never swapped for another glyph; 1em of the row's words, muted. It is a real button (`PlainPressable`, `aria-expanded`, named by `label`: "Xem chi tiết đơn 1042", the caret has no words of its own) and its press never presses the row. Story `Surfaces/Table expandable rows` `ExpandableRows`.

## Section head
**List body geometry (list body only).** A `Section kind="list"` with rows (the default layout) has no outer border. Its rows stand on the section title's column and are indented under it: each row is THE ONE ROW BOX (0.64.48, owner 2026-12-02: one size for every list and nav row, the `--grammar-nav-item-*` tokens the `Sidebar` entry and the `FileTree` row read): at least 36 tall (40 on a coarse pointer or below 40rem) with its content centred, 8 inline padding, 4 block padding on every side (the room that fits the 28 menu "..." in the 36), 8 between leading, copy and actions, the title 14 on a 20 line; a row with a description, badges or a 40 tile grows past the minimum. The 1px divider and the hover fill run from the title's edge to the list's end, longer than the text, and there is no divider after the last row. Hover keeps the original `--surface-secondary` fill; hover and press never scale, shift or otherwise transform a row (`DNA-COMMON-LIST-ROW-NO-TRANSFORM`). The row title is 16 / 400 primary, its description 14 secondary. A list inside a pane band keeps the row's 8 inline padding as on the page (its divider and hover fill run from the band's edge, the text 16 in); a list inside a card, a popover, a dialog or a drawer, and a `keyValue`, `suggestions` or `settings` layout, is not indented: the surface or the title column already insets it. `layout="settings"` draws settings rows (title 16, hint 14, a `control` at the end) flush with the section title. The empty state of a section list is a small icon, a 16 title and a 12 hint on the page ground (no illustration, no card). Laws: `DNA-COMMON-LIST-NO-BORDER`, `DNA-COMMON-LIST-ROW-PADDING`, `-PADDING-DIVIDER`, `-PADDING-EDGE`.

**A row carries its own facts, no card.** A row that is one thing among many (a thread, a run, a connection) holds a detail line (`description`), a trailing status chip (`badges`), its time (`meta`) and ONE bordered command (`action`, `actionPlacement: "end"`) itself; it is never wrapped in a `SurfaceCard` to carry them. **The ends stand in columns:** a list whose rows end in a time, a chip and a command is `trail="aligned"`: the list is a grid of named tracks (leading, copy, time, chip, command), each end track as wide as its widest row and each row a subgrid of it, so the time, the chip and the command of every row line up down the list, never ragged. Below 28rem of the list's width the rows keep the phone layout. Story `Frames/Cards, lists and marks` `PaneListAlignedTrail`.

A `Section` head is ONE row: the label (14, 500) and an optional count chip (12) at the start; at the end at most ONE thing, a navigation `Link variant="head"` (the label then an arrow `→` that slides about 3px on hover, the hover underline,
the inherited size; distinct from the inline `↗` Link), an info `IconButton` or a text `Button` (the `border` look, the one control size) with no icon ("Gắn thêm provider" at the end of "Provider đã gắn  2"; never the commit). No description under the label: `description` is drawn as a caption (12, muted) below the list or table, with `caption`. Lint `starci-grammar/section-head-action`
refuses any other `Button` (a commit, `size="lg"`, an icon) in the head action and more than one command.

## Version diff rows
A row of a version diff sets `ListRowData.diff` (`"added"`, `"removed"`, `"changed"`). Each diff row is a rounded block (the item corner, RADIUS-4) in the
tone's soft pair (success, danger, warning; the danger pair here is the diff tone, not a call to action) with 12 padding on every side, a small gap from the next diff block
and no hairline. Its monospace gutter mark (`+`, `−`, `~`, in the tone's ink) stands in a column of its own beside the copy, and its label (`diffLabel`, the app's word:
"Đang dùng" over the removed value, "Sau khi duyệt" over the added one) is visible 12 text in the tone's ink over the title, read once. A removed title is struck through,
its label is not; a changed row's `change: { from, to }` is the 12 muted line "from", the Grammar arrow icon, "to". The glyph and the label carry the meaning, never the
colour alone. Plain rows stay in the same list with the row padding. Works in `Section kind="list"`. Law `DNA-COMMON-LIST-ROW-DIFF`.

## Variants
Rows are separated by lines (n-1 lines) or by gap, never both (`DNA-COMMON-LIST-SEAMS`). Rows align their boxes to the content edge of a panel or a pane
(the row box and its selected fill start there; the title inside keeps the vendor item padding). Per-item commands are `border` (CTA-6). Unread rows take the contract's unread weight.

## Size
List row leading slots and option rows sit on the ramp ([../scale.md](../scale.md)); row actions take `sm`.
Tables are dense by default; numeric columns align end (FLOW-1); a wide table has one horizontal scroll owner.

## States
Loading shows `budgets.skeletonRows` skeleton rows from the same row the list draws, in the list's own container, with the
resolved row anatomy; empty and failed states are the region's [empty-state](empty-state.md) (STATE-8, FEEDBACK-2, the
[loading table](../loading.md)).

## Owner split
- **Grammar owns:** row anatomy and order, description line limit, separators, selection fill, table density,
  skeleton rows, panel alignment (a `ListBox` in a `Pane` resolves the panel inset itself).
- **Knowledge decides:** which row role, selection style, per-item look, page size.
- **App author decides:** items, keys, copy, sort and filter facts.

## Row description
`ListRowData.description` is a string (the muted description) or a node: inline text with 16px marks ("@chatbot · [logo] Email · [logo] Chat"). A node is drawn at 12,
muted, on one line directly under the name at the identity gap (not a row step below).

## Rules
COLLECTION-1..4, BOUNDARY-2..3, BOUNDARY-7, FONT-9, OVERFLOW-4, LAYOUT-3. Lint: `card-is-object`, `starci-grammar/surface-in-surface`,
`starci-grammar/row-title-link`, `starci-grammar/table-cell-type`, `list-item-has-key`, `no-commit-in-collection-item`. Proof: TASTE-3, TASTE-10, UX-5.

`DataTable fill` makes the table fill the height its host gives it (a `Section fill` cell of a stretched `Grid`): the body grows to the host's foot and the footer sticks to the bottom. The section head is a fixed 2rem row, nowrap, the label truncating first.

## Key-value rows
`Section kind="list" layout="keyValue"`: each row's `title` is the key (muted, 14, at the start) and `value` is the content (normal text, 14, at the end). From 28rem a row is two columns (the key at most 40%); under 22rem the value wraps under the key. Use it for facts about one thing (order details, a customer), never title + subtitle for facts. In a `rows` list the same `value` is the row's fact between the copy and the end group: value, `badges` and an end `action` stand on one line, centred against the copy, with the row padding to the edge.

## Phone fixes for rows, figures, tables and timelines
- **Rows at 390.** In a rows list (no `layout`), at a container of 28rem or less, a row's end group (meta, status chips) and its commands ALWAYS stand under its text, each on its own line, starting on the title's edge; a row that only opens keeps its chevron on the title line. A row with `actionPlacement="foot"` (a Board card whose facts are read before its one command) puts its commands on their own row after its `detail`, at every width, on the title's edge. A row whose command and menu are SECONDARY (a Board card's "take the lead" and its ⋯ menu, which the card's own press already outranks) sets `actionsAtRest: "hidden"`: they are drawn only on hover, with focus inside the row or with the menu open, and always on a touch screen, their box kept so the row never jumps (`DNA-COMMON-ROW-ACTIONS-AT-REST`; story `Surfaces/Board touch and keyboard drag/SecondaryActionsAtRest`); an app never hides them with its own CSS. A row's only way to its command stays visible (`shown`, the default). Key-value, settings and suggestion lists, a row with a `value` and an `actionPlacement="end"` row keep their own rules (`DNA-COMMON-ROW-PHONE-UNDER`, `DNA-COMMON-ROW-PHONE-START-EDGE`). The step numeral (`leading: { position }`, "1." or "#1") is regular weight (`DNA-COMMON-STEP-NUMERAL-400`).
- **The loading list.** A `Section kind="list"` that loads with no row to measure draws three placeholder rows in its layout's shape: a label over a line (rows), a key and its value (`keyValue`), a label, its hint and the control (`settings`), one line (`suggestions`). A block that knows more (a leading mark, a meta) passes its same-shape placeholder rows as `items`. A loading row with a `value` keeps the value's track.
- **A figure that is a link** draws no chevron or arrow (owner 2026-11-26: an arrow on a stat is noise): the whole cell is the press target, with the pointer cursor, the row hover fill under a pointer and the keyboard focus ring (`DNA-COMMON-FIGURE-LINK-CUE`).
- **A table wider than its region.** The `DataTable` scroll region that scrolls sideways is a named, keyboard-focusable region (Tab reaches it, the arrows scroll it, the focus ring sits inside its edge), its edges fade where columns wait, and below 48rem the end edge carries a soft shadow while more columns wait (`DNA-COMMON-TABLE-SCROLL-FOCUSABLE`).
- **Timeline.** (the status-mark rule, the step-progress design.) Every entry's marker is ONE round 20 tile, never a ring inside a tile: done a small check on the success soft plate, error a small x on the danger soft plate, running a small warning (amber) dot with a thin warning arc turning round it (still under reduced motion), waiting, skipped and not run a small grey dot with no plate and no ring and a muted title. The mark comes from the entry's `status` (or, without it, its `state`: `timelineMarkState`). The 2px connector is the success tone under a done step and the separator under any other. The title names the step and ONE muted meta line follows (`timeLabel` then `description`, joined by a middle dot); a step not reached yet carries no meta and no status word repeats the mark. `isAttention` keeps its row tint (`DNA-COMMON-TIMELINE-STATUS-TILE`; [identity-mark](identity-mark.md) "Status marks").

Stories `Surfaces/Figures, rows, bands and pages (0.48.0)` and `Navigation & Data/Phone fixes (0.48.0)`.
