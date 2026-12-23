# Menu

Contract: [Menu](../../grammars/contract.md#menu). Vendor: [Dropdown, Menu](../../vendor/heroui.md#dropdown).

## Job
Hold commands or choices that do not each deserve a visible button: overflow row actions, the account menu, a
language list.

## Choose

Which component: [pick/act/menu.placement](../pick/act/menu.placement.yaml) `menu.choose.placement` (what stays visible, what goes behind the "...") and `menu.choose.anchor` (what a floating menu or toolbar hangs on).

What their rows leave to this page:
- **At most one visible command per item**; the icon button that opens the rest is named for its item ("More actions for X").
- **`CaretMenu`** (`label`, `items`, `isOpen`, `anchor`, `onSelect`, `onDismiss`; `items` are typed, no children) and **`SelectionToolbar`** (`label`, `actions`, `isOpen`, `anchor`, `onDismiss`) serve a rich editor (Tiptap, the vault). `anchor` is the rect of the caret or the selection in the viewport. Both portal into the Grammar overlay root and flip at the viewport's edge; the menu has keyboard navigation.
- **Their spacing**: the caret menu's inset is 8 and its rows are 8 apart; the toolbar is a compact ARIA `toolbar` of icon controls, inset 4 and 4 apart, each the one control size (lint `starci-grammar/one-control-size`).

## Variants
Entries are grouped in sections with separators between sections; a destructive entry carries the danger tone
and still goes through its confirm (CTA-4). The indicator side is the contract's arrangement.
A setting that is on or off and takes effect at once ("Show the assistant" in the account menu) is a `{ kind: "switch", id, label, description?, isSelected, onChange }` entry: a `menuitemcheckbox` row with a Switch at its end; the whole row toggles it (press, Enter, Space) and the menu stays open. It is never a one-item multiple-selection section with a check, and never a `Switch` placed inside an item.

A line the menu only says (who is signed in) is an item with `description`, `isDisabled: true` and no icon, action, link or submenu: its label and line keep their colour, not the unavailable look.

## Size
Entries are list rows on the ramp; the trigger is an icon button at its row's step ([../scale.md](../scale.md)).

## States
Selection inside a menu (current language, workspace) shows the selected indicator, distinct from focus; a selected menu row is the accent soft pair with no edge bar, hover the neutral soft fill ([grammars/contract.md](../../grammars/contract.md#list)).

## Owner split
- **Grammar owns:** popover, sections, separators, item anatomy, indicator side, danger tone.
- **Knowledge decides:** what stays visible vs goes into the menu, destructive treatment, grouping.
- **App author decides:** entries, labels, sections, handlers.

## The header menu (TopBar fit)
A site header's three-line menu is the overflow of its row, not a second navigation. `TopBar fit={{ navigationItems, actionItems, overflowLabel }}` draws the links and the actions as data on one line; what does not fit the row's width moves, whole and in order (links first, last to first; then the quiet actions; the primary action last), into a `DropdownMenu` opened by the three-line `IconButton` at the row's end. The trigger exists only while the menu holds something, and it follows the row's own width, not a breakpoint. An action is `{ id, label, emphasis?: "primary" | "secondary", href | onPress }`, a link `{ id, label, href, isCurrent? }`; an app that wants more than one primary action has the wrong page. Never wrap a label, never scroll the row, never hand-build the row (PHONE-1..4, [../presentation.md](../presentation.md#controls-and-headers-on-a-phone)).

## Rules
CTA-4, ACTION-1, FE-APP-SHELL-3, PHONE-1..4 (the header menu). Lint: `starci-grammar/destructive-menu-entry-needs-danger-tone`. Proof: FOCUS-2,
FOCUS-3, A11Y-2.
