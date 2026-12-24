# Menu

Contract: [Menu](../../grammar/contract.md#menu), [editor menus](../../grammar/role/editor-menus.yaml). Vendor: [Dropdown, Menu](../../grammar/heroui.md#dropdown).

## Job
Hold commands or choices that do not each deserve a visible button: overflow row actions, the account menu, a language list.

## Choose

Which component: [pick/act/menu.placement](../pick/act/menu.placement.yaml) `menu.choose.placement` (what stays visible, what goes behind the "...") and `menu.choose.anchor` (what a floating menu or toolbar hangs on).

- **At most one visible command per item**; the icon button that opens the rest is named for its item ("More actions for X").
- **Entries are grouped** in sections. A destructive entry carries the danger tone and still goes through its confirm (CTA-4).
- **A setting that is on or off** and takes effect at once ("Show the assistant" in the account menu) is a `{ kind: "switch", ... }` entry, never a one-item multiple-selection section and never a `Switch` placed inside an item.
- **A line the menu only says** (who is signed in) is an item with `description`, `isDisabled: true` and no icon, action, link or submenu.
- **`CaretMenu` and `SelectionToolbar`** serve a rich editor (Tiptap, the vault): `anchor` is the rect of the caret or the selection in the viewport.

## The header menu (TopBar fit)
A site header's three-line menu is the overflow of its row, not a second navigation. `TopBar fit={{ navigationItems, actionItems, overflowLabel }}` takes the links and the actions as data and moves what does not fit into the menu, the primary action last. An action is `{ id, label, emphasis?: "primary" |
"secondary", href | onPress }`, a link `{ id, label, href, isCurrent? }`; an app that wants more than one primary action has the wrong page. Never wrap a label, never scroll the row, never hand-build the row (PHONE-1..4, [../presentation.md](../presentation.md#controls-and-headers-on-a-phone)).

## Rules
CTA-4, ACTION-1, FE-APP-SHELL-3, PHONE-1..4 (the header menu). Lint: `starci-grammar/destructive-menu-entry-needs-danger-tone`. Proof: FOCUS-2, FOCUS-3, A11Y-2.
