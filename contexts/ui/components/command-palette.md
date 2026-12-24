# Command palette

Contract: [dialog](../../grammar/contract.md#dialog). Vendor: [Modal, ListBox, SearchField](../../grammar/heroui.md#modal).

## Job
Take one query from anywhere in the app and list what matches, grouped, to go to or to run. One global search exists in an app.

## Choose

Which component: [pick/go/command-palette.search](../pick/go/command-palette.search.yaml) `command-palette.choose.search`.

## Use
- **The app searches.** The palette does not filter: the app takes `query` and passes `groups` in its own order, so a server search and a local one are the same call. A result is a destination (`href`) or a command; `onAction`
  runs for both and the palette closes.
- **A list the page already holds whole** (a vault's quick switcher, its command list) uses the items mode: `items` and `onSelect`. The palette then matches what is typed itself, accents ignored and letters in order, best first.
- **An item** has a glyph, the label, one supporting line, and the chord that runs it without the palette.
- **Opening it.** `useCommandPaletteShortcut(onTrigger)` registers Ctrl K and Command K once, in the shell; the bar's search control (an `IconButton`, or a `Button` with a `Kbd`) opens it by press. An app does not bind the
  shortcut itself; any other chord is `useHotkey("mod+o", ...)`.
- **States.** `isLoading` while the search runs, `error` with its retry in the place of the results, `empty` (an `EmptyNotice`) when nothing matches. A group with no results is not drawn.
- **Words.** `footer` is the keys hint; it is not drawn on a touch screen, which has no keys. Every string is the app's.

## Keyboard
Focus stays in the field: ArrowDown and ArrowUp move the active result, Home and End jump, Enter chooses it, Escape closes, Tab leaves to the close button. So a result holds no control of its own.

## Rules
FOCUS-3, STATE-3, STATE-8, A11Y-2, RESPONSIVE-1. Stories: `Overlays/Command palette (0.46.0)`.
