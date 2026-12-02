# Vault

Contract: [vault](../../grammars/contract.yaml) and [note-editor](../../grammars/contract.yaml). Vendor: [Drawer, Tooltip, Dropdown, Modal, ListBox](../../vendor/heroui.md).

## Job
Hold a knowledge base of linked notes on one page: browse the notes in folders, open several in tabs, write them with their links drawn in
place, see how they connect, and jump to any of them from the keyboard.

The need is not one product's: a notes app, a team wiki and a product's knowledge page each keep a tree of notes, an editor that links
them, a graph of the links and a quick switcher.

## Choose

Choice `vault.choose.page`: which page holds linked notes. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| vault | the person writes and links many notes and moves between them all day | `VaultFrame` with `Ribbon`, `FileTree`, `NoteTabs`, the `RichNoteEditor` (editor ext), a `SidePanel`, a `StatusBar` and the items mode of `CommandPalette` | judgement |
| document | one long authored document is read, not written here | `MarkdownArticle` ([markdown](markdown.md)) | judgement |
| list | the notes are rows to filter and open elsewhere | `Section kind="list"` ([list-table](list-table.md)) | judgement |

## Parts

- **`VaultFrame`** (frame): slots `ribbon`, `left`, `center`, `centerHead` (the `NoteTabs`), `right`, `status`. It fills the height its page gives
  it and never scrolls as a whole; each pane scrolls on its own. At desktop width the side panes resize (drag the edge, or focus it and use the
  arrows, 180 to 560) and collapse with the two pane buttons the frame draws in the head row (`isLeftOpen`, `isRightOpen`,
  `onSideOpenChange`, or kept by the frame). Below 48rem the side panes are sheets (`Drawer`, the left one holding the ribbon too) opened by
  the same buttons, named `leftLabel` and `rightLabel`.
- **`Ribbon`** (composite): the column of 40 square glyph buttons at the far start; the name of each in a `Tooltip` after it
  (`placement="end"`), the current one on the accent soft pair, a count on its top end (danger for a `tone: "danger"` place), `bottomItems` at the foot.
- **`FileTree`** (composite): folders, notes and records, one row each, indented by depth, the caret at the row END (down, up when open:
  `DNA-COMMON-DISCLOSURE-CHEVRON-END`). A press opens a note (`onOpen`) or toggles a folder. Drag a node onto a folder (`onMove`; a note row
  drops into its folder; never into itself; a closed folder held under the pointer opens). The menu (right click, a long press on a touch
  screen, the row's more button, Shift F10 or the menu key) holds the app's commands per node (`menuFor`, `onMenuAction`) and, with
  `moveLabel`, a submenu of the folders the node can move to: the keyboard way to move. Rename in place with `renamingId` (Enter or leaving
  the field keeps the name, Escape cancels: `onRenameCancel`). Expanded folders controlled (`expandedIds`) or kept (`defaultExpandedIds`).
  A failed node (`tone: "danger"`) names itself in the danger tone. `isLoading` draws skeleton rows; `empty` stands in for no node.
- **`NoteTabs`** (composite): the open notes over the editor; the current tab on the editor's ground with the accent line under it; a
  middle click or Delete closes, a dirty tab shows a dot until pointed at, a pinned tab shows a pin and does not close on a middle click;
  too many tabs scroll sideways, `trailing` stays after them.
- **`SidePanel`** (composite): a row of 40 glyph tabs (named in tooltips, a count beside each; the current one underlined in the accent, as a
  NoteTab) as tall as the NoteTabs head, and the current view below, scrolling; a `Section kind="list"` in it is a column of nav items.
- **`StatusBar`** (composite): caption-sized facts in a `start` and an `end` group; `tone` danger or success for a failure or a settled
  good fact; `onPress` makes a fact a quiet button. A polite live region.
- **`CommandPalette` items mode** ([command-palette](command-palette.md)): `items` (`id`, `label`, `hint`, `group`, `icon`), `onSelect`,
  `placeholder`; the palette filters itself (accents ignored, letters in order, best first: `fuzzyScore`). The quick switcher (Ctrl O) and the
  command palette (Ctrl P) are two of them, bound with `useHotkey("mod+o", ...)`.
- **`RichNoteEditor`** (`@starci/grammar/core/ext/editor`, 0.64.50, Tiptap v3 with MIT packages only, optional peers `@tiptap/*`; owner
  2026-12-02: a vault's people are business owners and staff, so the note reads like a word processor, never raw markdown). STORAGE STAYS
  MARKDOWN: `value` is read into the document and every change comes back as markdown (`onChange`); a note nobody edited writes back byte for
  byte (`noteMarkdown.ts`: read block by block, a blank line remembered per block; `npm run check:note-markdown` proves it). Links stored as
  `[[doc:<id>|label]]` (a note chip, accent soft), `@[record:<typeKey>/<id or key=value>|label]` (a record chip, success soft) and
  `[[Title]]` / `[[Title|alias]]` (a note chip, dashed neutral when `resolveTitle` says no note has it); `#tag` a tag chip; `> [!tip]`
  callouts tinted in their tone; the front matter a properties table. A selection opens the format menu (bold, italic, heading, bulleted list,
  link; Grammar `IconButton`s); `/` the block menu (headings, lists, checklist, table, quote, divider, note link, record mention); `[[`, `@`
  and `#` the pickers searched by the app (`sources`); every menu list is a Grammar `ListBox` on the popover surface, rows at the control
  size, the caret staying in the text. A chip press calls `onOpenLink`; Ctrl S `onSave`; Shift Enter a line break inside a paragraph.
  `reveal` (`{ line, key }`, a 1-based line of the markdown) is the jump of an outline, a passage or a backlink: each time `key` changes the
  block (or list item) of that line is scrolled near the top of the editor's own scroller, the caret at its start, the focus in.
  `onWordCount` gives the status bar its words. The part fills its pane (`flex: 1; min-height: 0`) and scrolls inside itself; the page
  never scrolls. Composition input (Telex, VNI) is ProseMirror's own. Pure helpers: `parseNoteMarkdown`, `serializeNoteMarkdown`,
  `roundTripNoteMarkdown`, `normaliseNoteMarkdown`, `noteLineTarget`, `parseNoteLinks`, `parseNoteTags`, `parseFrontmatter`,
  `formatDocumentLink`, `formatRecordLink`.
- **`KnowledgeGraph`** (`@starci/grammar/core/ext/graph`, 0.64.46): THE vault graph, on the step graphs' xyflow canvas; see [graph](graph.md)
  "KnowledgeGraph" and "The box rule" below. `GraphView` (the 0.64.43 SVG view) stays exported for apps that still draw it.

## The box rule of the knowledge graph

The server lays the graph out and sizes every box; `KnowledgeGraph` draws each node EXACTLY at its box (`x`, `y` the centre, `width`,
`height`), cuts the title inside it and never lays out or moves a node. The server sizes a box by this rule (`KNOWLEDGE_GRAPH_BOX`):

| kind | anatomy, left to right | min width | min height |
| --- | --- | --- | --- |
| note | 8 padding, round 20 IconTile, 8 gap, title text-sm (14 on a 20 line), 8 padding; hairline border inside the box | 64 | 32 |
| record | 8 padding, 16 glyph, 4 gap, name text-sm, 8 padding (soft success chip, pill corner) | 56 | 28 |
| file | as a record (neutral soft chip) | 56 | 28 |

A box smaller than its minimum is drawn at the minimum (`knowledgeNodeSize`); a title wider than its box is cut with an ellipsis and shown
whole in the node's tooltip. Width = 2 x padding + icon + gap + the title's measured width at 14px, capped by the server (the stories cap
at 200). The fit never zooms above 100%.

## One nav item

Every item a person moves between in a column is ONE box (0.64.46, owner 2026-12-02 "Grammar phải chốt 1 size"), the tokens
`--grammar-nav-item-*`: height 40, the one control size on every pointer and width (0.64.49, `scale.one-control-size`), inline padding 8, 8 from a 16 glyph to 14 words on a
20 line, the md corner, row actions 40, and the class `.starci-core-nav-item` that applies them (any page's own column of items, a
providers list or a settings nav, takes the class instead of a size of its own). The `Sidebar` entry and the `FileTree` row carry the class; each
row of a `Section kind="list"` inside a `SidePanel` reads the tokens, so the vault's panes never draw a denser row than the app's own nav. Not nav items, on purpose: a `ListBox` option and a
`CommandPalette` result (a picker row, 40 with its nested 8 inset), `NoteTabs` (40 tabs; their glyphs are 16 too), the `Ribbon` and the
`SidePanel` glyph tabs (40 square, the control size).

Since 0.64.48 EVERY `ListRow` (every `Section kind="list"` row on any page) reads the same tokens: see [list-table](list-table.md) "List body
geometry". Still not nav items: a `ListBox` option, a `CommandPalette` result, `NoteTabs`, the `Ribbon` and the `SidePanel` glyph tabs.

## The row's "..."

A row's menu trigger (`ListRow` menu, so every `Section kind="list"` row on any page; the `FileTree` row) is `RowMore` (class
`.starci-core-row-more`, generic: shown and hidden by any `.starci-core-list-row` or `.starci-core-nav-item` it stands in): HeroUI's ghost icon-only button, a bare 16 glyph with no border and no fill
but the hover tint, 40 in a list row and in a nav item alike (0.64.49: the `size="nav"` 28 box is gone). It shows on the row's hover and on focus inside the row, stays while its menu is
open, and is always drawn on a touch screen (`(hover: none)`); hidden, it keeps its box and its tab stop, so the keyboard reaches it and the
focus shows it. A card's menu (`SurfaceCard`, `ApprovalCard`) and `NoteRow` (beside a bordered edit button) keep the border IconButton.

## Keyboard
Tree: one row in the tab order; Up and Down move, Right opens a folder or enters it, Left closes it or goes to its folder, Home and End jump,
Enter or Space opens, Shift F10 opens the menu. Tabs and side panel tabs: Left and Right move. Pane edges: Left and Right resize, Home and End
jump to the narrowest and widest. The palettes: as [command-palette](command-palette.md).

## Owner split
- **Grammar owns:** the frame, the panes, their scroll, resize and sheets; every row, tab and button; drag, menus and rename mechanics; the
  editor's preview, chips, pickers and keys; the graph's drawing and gestures; the matching of the items palette.
- **App author decides:** every word (labels, menu commands, empty states), the tree and the notes, what a menu command does, the searches of
  the pickers, the layout of the graph (positions, no overlap) and what opening a link does.

## Rules
A11Y-2, FOCUS-1, OVERFLOW-3, STATE-3, STATE-8, RESPONSIVE-1, `DNA-COMMON-DISCLOSURE-CHEVRON-END`, `DNA-COMMON-OVERLAY-IN-ROOT`,
`DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY` (Tiptap only inside the editor ext). Stories: `Vault/Parts (0.64.43)`, `Vault/Rich note editor (0.64.50)` (`Empty`, `EveryNode`, `ReadOnly`, `LongNote`: the scroll and `reveal`),
`Vault/Graph view (0.64.43)`, `Vault/Knowledge graph (0.64.46)`, `Vault/Vault (0.64.43)`.
