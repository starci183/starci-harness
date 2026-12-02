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
| vault | the person writes and links many notes and moves between them all day | `VaultFrame` with `Ribbon`, `FileTree`, `NoteTabs`, the `NoteEditor` (editor ext), a `SidePanel`, a `StatusBar` and the items mode of `CommandPalette` | judgement |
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
- **`SidePanel`** (composite): a row of glyph tabs (named in tooltips, a count beside each) and the current view below, scrolling.
- **`StatusBar`** (composite): caption-sized facts in a `start` and an `end` group; `tone` danger or success for a failure or a settled
  good fact; `onPress` makes a fact a quiet button. A polite live region.
- **`CommandPalette` items mode** ([command-palette](command-palette.md)): `items` (`id`, `label`, `hint`, `group`, `icon`), `onSelect`,
  `placeholder`; the palette filters itself (accents ignored, letters in order, best first: `fuzzyScore`). The quick switcher (Ctrl O) and the
  command palette (Ctrl P) are two of them, bound with `useHotkey("mod+o", ...)`.
- **`NoteEditor`** (`@starci/grammar/core/ext/editor`, CodeMirror 6, optional peers `@codemirror/*`): live preview, the raw markdown only on
  the cursor's lines. Links stored as `[[doc:<id>|label]]` (a note chip, accent soft), `@[record:<typeKey>/<id>|label]` (a record chip, success
  soft) and `[[Title]]` (a note chip, dashed neutral when `resolveTitle` says no note has it); `#tag` a tag chip; `> [!note]` callouts (note,
  tip, warning, danger and their kin) tinted with their glyph; the front matter a properties table. `[[`, `@` and `#` open pickers searched by
  the app (`sources`); a chip press (or a Ctrl click on the raw form) calls `onOpenLink`; Ctrl S calls `onSave`. `reveal` (0.64.44,
  `{ line, key }`) is the jump of an outline, a search hit or a backlink's line: each time `key` changes the editor scrolls the 1-based
  `line` near the top of its scroller, puts the cursor at its start and takes the focus; a line past the end goes to the last. Pure helpers:
  `parseNoteLinks`, `parseNoteTags`, `parseFrontmatter`, `formatDocumentLink`, `formatRecordLink`.
- **`GraphView`** (`@starci/grammar/core/ext/graph`): see [graph](graph.md) "GraphView".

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
`DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY` (CodeMirror only inside the editor ext). Stories: `Vault/Parts (0.64.43)`, `Vault/Note editor (0.64.43)` (its `Outline` story: `reveal`),
`Vault/Graph view (0.64.43)`, `Vault/Vault (0.64.43)`.
