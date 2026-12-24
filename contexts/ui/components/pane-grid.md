# PaneGrid

Contract: [PaneGrid](../../grammar/contract.md#panegrid). Vendor: [Drawer](../../grammar/heroui.md) for a collapsing pane. What a pane stands on and what parts it from its neighbours: [core](../../grammar/core/look.md#ground-and-surfaces), [offset-pop](../../grammar/offset-pop/look.md#ground-and-surfaces).

## Job
Divide a full-bleed, bounded area into named panes (A B C side by side, D below), so that a search field, a tab row, a list row and a form bar start at the same edge in every pane of every screen. An app chooses the areas and the bands, never an
inset, a class or a style on a pane or a band.

## Choose

Which component: [pick/go/pane-grid.frame](../pick/go/pane-grid.frame.yaml) `pane-grid.choose.frame`. The two choices below are inside `PaneGrid`.

Never wrap the panes in a `SurfaceCard`: the panes are the faces. Cards stand in a `Page` or in a main pane of cards; never in a side pane (a list column, a header, a footer, an info rail), and never around a list, a table or figures, which
stand flat in their `Section` (COLLECTION-4). Held by lint `starci-grammar/no-raised-surface-in-surface` (R340) and `starci-grammar/pane-grid-children`.

Choice `pane-grid.choose.page`: where a pane grid is mounted.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| page | a tabbed app page (an instance's setup, a dossier browser, a chat) whose body is panes | `Page chrome="panes"` with the page header band or the trail, the tabs in `header.tabs`, and exactly one `PaneGrid` element written as its child (a component that renders the grid is not one; Page throws at run time) | lint `starci-grammar/pane-grid-page` |
| nested | one pane of a grid is itself several panes (a routed tab's own list, thread and side) | a `PaneGrid` as the one child of a `Pane` with `inset="flush"` | lint `starci-grammar/pane-grid-page` |
| single | the page or this tab has one column and is no working area (settings, versions, a run list) | none: a `Page` with its content on the ground (LAYOUT-8); a tabbed page takes `chrome="panes"` only while a canvas, thread or editor tab is open | gallery shooter `judgeFirstView` (empty slab) |
| region | a grid inside a page of cards | none: a card page does not host a pane grid; use `SurfaceCard`s or a `Grid kind="main-rail"` | lint `starci-grammar/pane-grid-page` |

Choice `pane-grid.choose.band`: which `PaneSection` a band of a pane is.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| head | a title or identity row centred in a shared grid row | `PaneSection align="center"` holding a `PaneHeader` (`back` where a phone shows the pane alone, `headingLevel={1}` on the pane that holds the page's subject). A head holds ONE primary `Button` in `actions`; more text commands are `secondary`, which fold into one "..." menu when narrow, never a second `Button` | judgement |
| fixed | a search field, a filter row, a meter, a composer, a hint line | `PaneSection`, one per band; its own children are spaced by `gap` | lint `starci-grammar/no-pane-section-padding` |
| list | a list or table that takes the rest of the height and scrolls | `PaneSection grow` holding the `ListBox`, or `scroll` when the band is its own scroll owner | judgement |
| chat | the pane is one conversation: who the reader talks to, the thread, the composer or decision actions | no section: `Pane content="chat"` holding one `ChatFrame` ([message-bubble](message-bubble.md) "The chat frame") | judgement |
| chips | one row of chips or tabs that scrolls horizontally and reaches both pane edges | `PaneSection bleed="inline"` | judgement |
| stack | blocks under one heading in a side or detail pane | `PaneSection gap="section"` | judgement |
| nested | the pane is only another grid | no section: one `PaneGrid` | lint `starci-grammar/pane-children` |

A raw element, a wrapper component or another Grammar component is never a direct child of a `Pane` or a `PaneGrid`, and a padded wrapper is never the outermost element of a band.

## Use
- **Areas.** `areas` keyed by `base`, `medium` and `wide` rearranges mobile first, by the grid's own width. A pane missing at a breakpoint is hidden there, or becomes a drawer with `collapse="drawer"`; a single `areas` collapses its drawer panes on a
  narrow grid. `PaneHeader drawerOpener` draws that drawer's opener inside a pane head, and shows only where the pane's area is not arranged.
- **What a pane holds.** A side pane states `content="full"`, and so does one that holds an editor; a main reading area of cards keeps the default `cards`; one conversation is `chat`. `scroll` needs a `label`.
- **Height.** The host supplies a definite height, or `Page chrome="panes"` measures it. A page writes no scroll or height CSS: the grid bounds every pane, and only a thread, a list or a pane body scrolls.
- **A fixed action bar** is `Pane footer={<PaneSection as="footer">...</PaneSection>}`.
- **Heads.** A side pane whose first content is a title uses `PaneHeader` or `Pane head={{ title, description?, onClose?, closeLabel?, actions?, tabs? }}`, never a `Section` title. `tabs` is the page header's tuple.
- **Which head a filter goes in.** One that narrows one pane lives in that pane's head; one that narrows every pane (a 7 / 30 day period) is the page header's row 2 or `toolbar`. A third choice is a dropdown in row 2's `end`.
- **Report or panes.** A `Grid kind="main-rail"` rides the page's one scroll, so its columns take `Section` heads; one that needs fixed heads and its own scroll per column is a `PaneGrid`.
- **On a phone** the grid grows with its content and the page scrolls once, in the order of the app's `base` areas; a grid with a `ChatFrame`, a scrolling `PaneSection` or a pane footer keeps its bounded height. Story `Surfaces/Pane grid stacked`.
- **From a server component** `<Page chrome="panes"><PaneGrid …></Page>` is accepted: Page reads a marker, not the identity.

## Panes the reader resizes
`ResizableSplitPane` is for touching panes whose widths the reader sets. The main pane is its `children` and takes the room that is left; `leading` and `trailing` each take a `defaultWidth`, or a controlled `width` with `onWidthChange`.
`isResizable={false}` holds a pane still. It does not stack on a narrow screen: there the app leaves out `leading` or `trailing`. Stories `Layout/ResizableSplitPane, Sticky Aside and Anchor Nav`.

## A page of a manual
`DocsFrame` places a reading article between an optional `navigation` (the tree of pages) and an optional `aside` (this page's outline), each with its landmark name (`navigationLabel`, `asideLabel`; `label` names the whole).
On a narrow screen an aside that holds only a `TableOfContents` is not drawn, so nothing else in it may be needed there. Stories `Frames/DocsFrame (A19-21)`.

## Rules
PADDING-3 and PADDING-4 by contact ([presentation](../presentation.md) Space law 3), BOUNDARY-1, GAP-3, OVERFLOW-4 to OVERFLOW-6, LAYOUT-1, MEASURE-8, RESPONSIVE-2. Lint: `starci-grammar/pane-grid-children` (R345),
`starci-grammar/pane-children` (R346), `starci-grammar/no-pane-section-padding` (R347), `starci-grammar/pane-grid-page` (R348), `starci-fe/no-hand-built-panes` (R349).
