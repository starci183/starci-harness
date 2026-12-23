# PaneGrid

Contract: [PaneGrid](../../grammars/contract.md#panegrid). Vendor: [Drawer](../../vendor/heroui.md) for a collapsing pane.

## Job
Divide a full-bleed, bounded area into named panes (A B C side by side, D below) laid out flush and separated by
dividers, and give everything placed in them one padding system: each `Pane` owns its content inset and publishes it,
and every band in a pane is a `PaneSection` that applies it, so a search field, a tab row, a list row and a form bar start at the same edge in every pane of every screen. An app chooses the areas and the bands, never an
inset.

## Choose

Which component: [pick/go/pane-grid.frame](../pick/go/pane-grid.frame.yaml) `pane-grid.choose.frame`. The two choices below are inside `PaneGrid`.

Never wrap the panes in a `SurfaceCard`: the panes are the faces, the dividers are the only edges. Cards stand in a `Page` or in a main pane of cards (`content="cards"`); never in a side pane (a list column, a header, a footer, an info rail), which is itself the face, and never around a list, a table or figures, which stand flat in their `Section` (COLLECTION-4). Held by lint `starci-grammar/no-raised-surface-in-surface` (R340) and `starci-grammar/pane-grid-children`.

Choice `pane-grid.choose.page`: where a pane grid is mounted.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| page | a tabbed app page (an instance's setup, a dossier browser, a chat) whose body is panes | `Page chrome="panes"` with the page header band or the trail, the tabs in `header.tabs`, and exactly one `PaneGrid` element written as its child (a component that renders the grid is not one; Page throws at run time): the grid attaches flush under the tab line, full width and to the viewport bottom, with no card, radius or gap, never a card around the panes | lint `starci-grammar/pane-grid-page` |
| nested | one pane of a grid is itself several panes (a routed tab's own list, thread and side) | a `PaneGrid` as the one child of a `Pane` with `inset="flush"` | lint `starci-grammar/pane-grid-page` |
| single | the page or this tab has one column and is no working area (settings, versions, a run list) | none: a `Page` with its content on the ground (LAYOUT-8); a tabbed page takes `chrome="panes"` only while a canvas, thread or editor tab is open | gallery shooter `judgeFirstView` (empty slab) |
| region | a grid inside a page of cards | none: a card page does not host a pane grid; use `SurfaceCard`s or a `Grid kind="main-rail"` | lint `starci-grammar/pane-grid-page` |

A tabbed route body that is panes is not a filled box or a card around a grid: `Page chrome="panes"` measures the
fill height itself and the tab line is the only line between the tabs and the grid.

What a pane stands on is not a choice: every pane, a side pane and a main pane alike, stands on the page ground
([presentation](../presentation.md) "The ground is the family's"), told from its neighbours by the family ([core](../../grammars/core/look.md#ground-and-surfaces), [offset-pop](../../grammars/offset-pop/look.md#ground-and-surfaces)). A side pane (a list
column, a header, a footer, an info rail) states `content="full"`; a main reading area of cards keeps the default `cards`.
`Pane surface` is deprecated: it paints nothing, and its only kept effect is the legacy `content` default `full`.

Choice `pane-grid.choose.band`: which `PaneSection` a band of a pane is.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| head | a title or identity row centred in a shared grid row | `PaneSection align="center"` holding a `PaneHeader` (`back` where a phone shows the pane alone, `headingLevel={1}` on the pane that holds the page's subject). A head holds ONE primary `Button` in `actions`; more text commands are `secondary` (Buttons from 36rem of the head's own width, one "..." menu below), never a second `Button`. Below 36rem the primary `Button` stays on the title's row only in a head of words and that `Button` alone, while the words fit whole beside it; else it takes a line of its own under the title row, start-aligned, and the title and the description are one line each, ended in an ellipsis (on a phone the title takes up to two lines) | judgement |
| fixed | a search field, a filter row, a meter, a composer, a hint line | `PaneSection`, one per band; its own children are spaced by `gap` | lint `starci-grammar/no-pane-section-padding` |
| list | a list or table that takes the rest of the height and scrolls | `PaneSection grow` holding the `ListBox`, or `scroll` when the band is its own scroll owner |
| chat | the pane is one conversation: who the reader talks to, the thread, the composer or decision actions | no section: `Pane content="chat"` holding one `ChatFrame` ([message-bubble.md](message-bubble.md) "The chat frame"); the pane takes no `footer`, `head`, `surface` or `inset` | judgement |
| chips | one row of chips or tabs that scrolls horizontally and reaches both pane edges | `PaneSection bleed="inline"` | judgement |
| stack | blocks under one heading in a side or detail pane | `PaneSection gap="section"` | judgement |
| nested | the pane is only another grid | no section: one `PaneGrid` | lint `starci-grammar/pane-children` |

A raw element, a wrapper component or another Grammar component is never a direct child of a `Pane` or a `PaneGrid`, and
a padded wrapper is never the outermost element of a band.

## Variants
- **Areas:** `areas` rows of names (`["a b c", "d d d"]`, `.` is empty); an object keyed by `base`, `medium` (from 48rem)
  and `wide` (from 70rem) rearranges at each breakpoint, mobile first. A pane missing at a breakpoint is hidden there, or
  becomes a drawer when it has `collapse="drawer"`. A single `areas` collapses its drawer panes below 48rem.
- **Tracks:** `auto`, `fill` (1fr), `fill-2` (2fr), `fill-3` (3fr), and the rail widths `compact`, `standard`, `wide`. `standard` (the aside) is clamp(320px, 26%, 420px) of the grid, flush to the end edge; `list` (a list pane beside a thread) is clamp(280px, 28%, 360px); the main pane is `fill`.
  No arbitrary lengths.
- **Pane:** `content` (`cards`, `full`, `chat`), `scroll` (its own vertical scroll owner; needs a `label`), `collapse="drawer"`, and `inset`:
  `content` (the default: the pane publishes its inset to its sections) or `flush` (no inset, for a pane that holds a
  nested `PaneGrid` or a full-bleed canvas). A pane takes no class and no style.
- **PaneSection:** `grow` (takes the remaining height), `scroll` (its own scroll owner, full-bleed with the inset on
  its content; there is no scrollbar, the edge fades where content continues, OVERFLOW-6), `align` (`start`, `center`), `bleed="inline"` (the one
  horizontal scroller reaches both pane edges and takes the inset as scroll padding), `gap` (`inline`, `row`,
  `section`) between its own children, `as` (`div`, `header`, `footer`). A section takes no class and no style.

## Panes the reader resizes
`ResizableSplitPane` is for touching panes whose widths the reader sets. The main pane is its `children` and takes the room that is left; `leading` and `trailing` are optional and each takes `content`, `minWidth`, `maxWidth`, `resizeLabel` and a `defaultWidth`, or a controlled `width` with `onWidthChange`.
The Grammar owns the handle: one hairline in `--border`, twice as wide and in the accent while it is pointed at or dragged, an ARIA `separator` with `aria-valuenow` that the arrow keys move by a step. `isResizable={false}` holds a pane still.
It does not stack on a narrow screen: there the app leaves out `leading` or `trailing`. Stories `Layout/ResizableSplitPane, Sticky Aside and Anchor Nav` (`ThreePaneWorkspace`, `TwoPaneUncontrolled`).

## A page of a manual
`DocsFrame` places a reading article (`children`) between an optional `navigation` (the tree of pages) and an optional sticky `aside` (this page's outline), each with its landmark name (`navigationLabel`, `asideLabel`; `label` names the whole).
From 64rem of its own width the rails stand beside the text and stick; under that they stand above and below it, and an aside that holds only a `TableOfContents` is not drawn. Stories `Frames/DocsFrame (A19-21)` (`ThreeRailsDesktop`, `ThreeRailsPhone`, `ArticleWithAside`).

## Size
It fills its host's block and inline size; the host supplies a definite height, or `Page chrome="panes"` measures it.
Panes sit with no gap; the bands of one pane stand inline 8 apart. A pane side that faces a divider takes the container inset (PADDING-3, 12 at every breakpoint); a side on the grid's
outer edge takes `--grammar-pane-outer-inset-inline`, which is the container inset too, except on `Page chrome="panes"`, where it is the page inset
(a family that raises a pane keeps the pane and the page title on one start edge: [core](../../grammars/core/look.md#ground-and-surfaces), [offset-pop](../../grammars/offset-pop/look.md#ground-and-surfaces)) (32 / 24 / 12, owner 2026-11-30 "sao chào buổi tối bị hẹp vậy"): the header band keeps the page inset as on a report page, so the title, the first
tab, the first pane's content start and the last pane's content end share the page's edges, and a panes page reads like a standard one
([presentation](../presentation.md#space) P1, P8). A grid nested in a pane takes the container inset on its outer sides. A `flush` pane (a canvas,
a nested grid) and a chat pane keep their own insets.

## States
A drawer is open or closed (`isOpen`, `onOpenChange`). While it is open its pane renders a second time inside it, under
the same inset, and the drawer header's inline padding is the pane inset, so the heading and the sections share one edge.

## Owner split
- **Grammar owns:** the grid and its flush cells, how touching panes part, by a divider (n-1 lines, never doubled, none on
  an outer edge, at every breakpoint, one colour and weight) or by a raised pane, the page ground (no pane paints a ground of its own; `Pane surface` is deprecated and paints nothing), the scroll owner, the drawer and
  its trigger; the content inset of every pane and the sections that apply it (the clearance per side by contact, the
  gap between a pane's sections, the full-bleed scroller with the inset inside it); a `ListBox` in a pane resolving the
  panel inset and an unpainted secondary tab track dropping its track padding, so a box starts at the pane content edge
  and text inside a box keeps the vendor's own padding; `Page chrome="panes"` and its measured fill box.
- **Knowledge decides:** grid vs rail vs cards ([pick/go](../pick/index.yaml)); where the grid is mounted; surface vs canvas per pane; which band kind a
  piece of content is (the tables above).
- **App author decides:** the areas and tracks, which panes are surface, scroll, drawer or flush, and the bands with
  their content. Never a padding, margin, class or style on a pane or a band; a short separator inside a band's content
  is the app's own element.

## Pane content cap (MEASURE-9, the workspace form of MEASURE-8)
In a workspace page (`Page layout="workspace"`) the grid and its side panes ALWAYS span the full width: the aside is flush to the end edge. Only the CONTENT of a main pane that holds cards (a well with cards,
`Pane content="cards"`, the default for a pane on the canvas) is capped at `--grammar-content-max` (80rem) and centred INSIDE that pane; the pane and its ground fill the whole track. A pane that holds an editor is `content="full"`: never capped, full-bleed (a surface pane is full by default).
A pane that IS one chat is `content="chat"` and holds one `ChatFrame`: full-bleed, and the whole frame stands on the page ground wherever it stands, with no `surface` ([message-bubble.md](message-bubble.md) "The chat frame").
A list in the aside is a `Section kind="list"` or a `ListBox`, bare beside the content and in a surface when its pane is alone in view (LAYOUT-8), a table the flat `DataTable` of `list-table.choose.role:table` and figures the flat figures, never a floating card; the Section head rules apply there.

## Scroll law
The sidebar and the page header band (breadcrumbs, title, tabs, sub-tabs) never scroll away: the band and the trail are sticky. Layout A (report): the page body scrolls as one block under the band. Layout B (workspace): the page
does not scroll; each pane scrolls on its own with no visible scrollbar and its head (title, tabs, search) sticky; a chat pane keeps its header and footer fixed and scrolls only the thread: in a `ChatFrame` the thread is the only scroller.

## The grid owns scroll and height
In layout B the page never scrolls: the shell is one viewport (dvh) under the app bar, the page band is fixed, and the PaneGrid owns the height chain at every level. A pane that holds a nested PaneGrid clips (it is not a scroller) and its stack is bounded by the pane
(`flex: 1 1 0`, `min-height: 0`), so every scroll band below it is bounded: only a chat thread, a list or a pane body scrolls, with no visible scrollbar; the head stays sticky and a chat footer stays at the bottom of its pane. A page writes no scroll CSS. In a
fixed shell the page's fill minimum (`minHeight`) is a floor for a flow page only, never a reason for the shell to scroll. Enforcer: story `Compositions/App shell workspace` `ChatTab` (long thread, aside list; the page does not scroll, the band, head and composer rects do not move when the thread scrolls).

## The shared head row (layout B)

The shared row exists ONLY when EVERY pane at the grid level (nested grids included, a head being the first band of a pane stack that is not under another band) has a head: then all heads (a `PaneSection as="header"` or one holding a `PaneHeader`,
first in its pane) are the same height (`--_pane-head-size`), with no divider of their own; a family that parts regions by lines draws ONE continuous divider under the row across all panes ([core](../../grammars/core/look.md#ground-and-surfaces), [offset-pop](../../grammars/offset-pop/look.md#ground-and-surfaces)). When only SOME panes have heads (a stretched empty row has no use)
there is NO spacer and NO continuous divider: each head stands alone at the shared height with its own bottom border, and a headless pane starts its content at the top. A head that wraps (a description at 375) grows the whole row: `PaneGrid` writes the tallest head's height as `--_pane-head-size` on its tracks, so the heads and the divider stay level; a `ChatFrame` header that holds more than its `PaneHeader` (who handles it, a take-over) grows alone and never stretches the heads beside it. A page with no head has neither. A pane head has its pane's ground. A head that ends in a tab
strip is a sub-head, not the row. A TAB-STRIP HEAD is a head too: a pane whose first band opens with a `NoteTabs` row or a `SidePanel` (a vault page's
centre and side panes) has the strip as its head; its band sits flush on the pane's top, and a row that holds one is the touch size tall (44, the
strips' height, `data-grammar-head-row-size="tab"` on the tracks), so a `PaneHeader` beside the strips (the explorer's title and upload) is a 44 head
and the ONE divider runs from the first pane's edge to the last pane's at that height, the strips' underlines on it. A pane whose first band is ONLY an underline `Tabs` strip (a side pane's views beside a chat) stands it in the head row too:
the band is the head height with the strip on its foot, so its line is on the same y as a `PaneHeader` head and a `ChatFrame` header beside it. A side pane whose first content is a title uses `PaneHeader`, never a Section title. A pane that holds a nested `PaneGrid` is never capped: the grid and its panes span the full width (MEASURE-8). Held by review: the `Compositions/App shell workspace`
story draws it (GRAMMAR-NO-TESTS).

## Pane footer
`Pane footer={<PaneSection as="footer">...</PaneSection>}` fixes a band (an action bar) at the pane's bottom edge over a hairline. The pane clips; its body (the scroll region, no visible scrollbar) is the only part that scrolls and the footer shares the pane inset. A page never writes scroll CSS for it. Enforcer: story `Surfaces/Pane footer and white-ground cards` (`PaneFooter`, `NestedRowsHeightChain`).

## Drawer opener
`PaneHeader drawerOpener` (`pane`, `icon`, `label`) draws the opener of a `collapse="drawer"` pane inside the pane head; it shows only where that pane's area is not arranged. The grid owns the open state.

## Rules
PADDING-3 and PADDING-4 by contact ([../presentation.md](../presentation.md) Space law 3), BOUNDARY-1 for the dividers,
GAP-3 between sections, OVERFLOW-4 and OVERFLOW-5 for a scroll pane or section, LAYOUT-1, RESPONSIVE-2 names the owner
of the breakpoints (the grid's own width). Lint: `starci-grammar/pane-grid-children` (R345),
`starci-grammar/pane-children` (R346), `starci-grammar/no-pane-section-padding` (R347),
`starci-grammar/pane-grid-page` (R348), `starci-fe/no-hand-built-panes` (R349).

## Pane head slot
`Pane head={{ title, description?, onClose?, closeLabel? }}` draws a sticky one-row head for an aside or detail pane: the title, a muted sublabel and a small close icon button at the end. It is the first band of the pane's stack (a `PaneSection align="center"` holding a `PaneHeader`), so the head-row mode (row / lone / none) and `--_pane-head-size` apply, and it stays at the top while the body scrolls.

**Split panes apply the page's tab tiers per pane** (owner 2026-12-02). `Pane head={{ title, description?, actions?, tabs? }}`, `tabs` the page
header's tuple (`[views]` or `[views, filter]`). The head is then a sub-head, not the shared row (the grid's heads stand alone, `lone`): pane top 12,
the title row, 8, row 1 flush on its line, which spans the pane's edges and meets the divider (the tab text on the pane's content edge); with row 2,
8, the compact filter row (its `lead`, its `end`, its chips and "Xoá lọc", its phone sheet), 8, and the head's ONE closing hairline; the content
starts 8 under the head's line. The whole head stays fixed; each pane body scrolls on its own. A row 2 that narrows one pane lives in that pane's
head; a filter that narrows every pane (a 7 / 30 day period) is the page header's row 2 or `toolbar`. Never two full-width underline rows in one
pane; a third choice is a dropdown in row 2's `end`. Owner: `src/common/styles.css` (`data-grammar-pane-head-tabs`, `data-grammar-pane-head-filter`).
A `Grid kind="main-rail"` is a report layout that rides the page's one scroll, so its columns take `Section` heads (and section tabs), not pane heads;
a main-rail that needs fixed heads and its own scroll per column is a `PaneGrid`. Story `Compositions/Page header tiers` (`SplitPanes`).

## Stacked panes grow with their content (PANE-GRID-STACKED)
Below the stacking breakpoint (the grid's own width under 48rem), and from 48rem up to the wide step (70rem, 1120) whenever the arrangement shown
stacks panes in more than one row (owner 2026-12-02: two panes at half the height each and a third row clipped), the grid, its tracks and its panes stop owning height and scroll: they grow with their content (rows auto), the page fill is a floor, and the page (or the shell's primary region) scrolls ONCE. The aside is the first block of the well as the app's `base` areas order it; nothing is clipped and the well never overlaps it. The grid marks itself `data-grammar-pane-stacked="grow"`; a grid that holds a `ChatFrame`, a scrolling `PaneSection` or a pane footer keeps its bounded height and only those scroll inside their pane. Story `Surfaces/Pane grid stacked`.

## A pane grid from a server component
`Page chrome="panes"` checks its one child is the pane grid by a marker, not by identity: `PaneGrid` carries `displayName` and a static `grammarFrame` marker, a client reference (the server side of the RSC boundary) is read by its id ending in `#PaneGrid`, and a lazy element not yet resolved is let through. A server component may render `<Page chrome="panes"><PaneGrid …></Page>` without `PAGE_PANES_CHILD_NOT_PANE_GRID`. Story `Surfaces/Figures, rows, bands and pages (0.48.0)` (PagePaneGridMarker).
