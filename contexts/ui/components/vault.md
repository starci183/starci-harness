# Vault

Contract: [vault](../../grammar/contract.md#vault) and [vault graph](../../grammar/contract.md#vault-graph).

## Job
Hold a knowledge base of linked notes on one page: browse the notes in folders, open several in tabs, write them with their links drawn in place, see how they connect, and jump to any of them from the keyboard. A notes app, a team wiki and a product's knowledge page have the same need.

## Choose

Which component: [pick/measure/vault.page](../pick/measure/vault.page.yaml) `vault.choose.page`; the graph inside the vault, `graph.choose.map:notes`.

## Parts

- **`VaultFrame`**: `ribbon`, `left`, `center`, `centerHead` (the `NoteTabs`), `right`, `status`. It fills the height its page gives it. The side panes are open by its own state or the app's (`isLeftOpen`, `isRightOpen`, `onSideOpenChange`); `leftLabel` and `rightLabel` name their sheets on a phone.
- **`Ribbon`**: the places of the vault, `bottomItems` at the foot.
- **`FileTree`**: `onOpen` opens a note, `onMove` moves a node; `menuFor` and `onMenuAction` give each node its commands, and `moveLabel` adds the keyboard's way to move. Rename in place with `renamingId`. `empty` stands in for no node.
- **`NoteTabs`**: the open notes; `isDirty`, `isPinned`, `trailing` after them.
- **`SidePanel`**: one view per tab, each a glyph that says the view (links in an arrow back, links out an arrow forward, a local graph a node-link mark, an outline a list, tags a hash).
- **`StatusBar`**: short facts at the `start` and the `end`; `onPress` makes one a quiet button.
- **`CommandPalette`** with `items` ([command-palette](command-palette.md)): the quick switcher (Ctrl O) and the command palette (Ctrl P) are two of them, bound with `useHotkey("mod+o", ...)`.
- **The note editor is the app's own component**, in the `center` slot. The Grammar holds no rich text editor and imports no editor library: an app builds its own (on Tiptap or any other engine) from public Grammar parts (`ListBox` for its pickers and menus, `IconButton variant="link"` for a format toolbar, `Input` for a link field) inside a `Fragment` region, and proves its own
  markdown round trip in its repository. It fills its pane and scrolls inside itself. A rich editor stands in `RichNoteSurface` ([markdown](markdown.md) "A note being edited").
- **`KnowledgeGraph`** is the vault's graph: [graph](graph.md) "KnowledgeGraph and GraphView". The server measures each title and gives its box: [knowledge-graph.place](../../grammar/rule/ext/knowledge-graph.place.yaml).

A column of the app's own (a providers list, a settings nav) takes the vault's one item box: [vault.nav-item](../../grammar/rule/ext/vault.nav-item.yaml).

The app decides every word (labels, menu commands, empty states), what a menu command does, the searches of the pickers and what opening a link does.

## Rules
A11Y-2, FOCUS-1, OVERFLOW-3, STATE-3, STATE-8, RESPONSIVE-1. Stories: `Vault/Parts (0.64.43)`, `Vault/Knowledge graph (0.64.46)`, `Vault/Vault (0.64.43)`.
