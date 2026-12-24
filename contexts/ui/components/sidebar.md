# Sidebar

Contract: [shell](../../grammar/contract.md#shell). Vendor: [ListBox](../../grammar/heroui.md#dropdown). How it is drawn: [core](../../grammar/core/look.md#tabs-and-navigation), [offset-pop](../../grammar/offset-pop/look.md#tabs-and-navigation). Its role in the shell is FE-APP-SHELL-1, -4 and -6 of
[composition](../composition.md).

## Job
List the places of the app in groups, each with an optional count, as the wide width's navigation (rail or expanded) and as the drawer or sheet of the compact width.

## Choose

Which component: [pick/go/sidebar.places](../pick/go/sidebar.places.yaml) `sidebar.choose.places` (a wide screen), `bottom-nav.choose.compact` (a phone).

Choice `sidebar.choose.count-tone`: what a count on an item says. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| work | the count is work waiting for this person (an approval, an overdue duty) and they must act | `badgeTone: "danger"` (or `"warning"` when it is due, not late) | judgement |
| news | the count is an outcome or new material that is good news or just new (a finished report, new input) | `badgeTone: "success"` or `"accent"` | judgement |
| info | the count is only to know (updates, total items) | nothing: `neutral` is the default | judgement |

## The tone of a count
One tone means one rule of the app: the same fact takes the same tone on every item and in every bar. A page does not paint counts in the danger tone for emphasis; a danger count is work for the person (ACCENT-5, HIERARCHY-6). The count stands on its tone's soft ground
([tone.by-ground](../../grammar/rule/paint/tone.by-ground.yaml)), and `badgeLabel` carries its words ("4 waiting for you"), so the tone is never the only signal.

## The count of the "more" item
A count belongs to the entry it counts. At rest the `more` item reads its own label and carries the sum of the counts behind it, in the most urgent tone among them. While the current page is behind it, it wears that page's name and that page's own count, tone and `badgeLabel` (no count when the page has none);
the counts of the other places are in its menu. Stories `Navigation/Sidebar more (0.64.49)` `CurrentInside`, `CurrentInsideWithCount`.

## Use
- **An item is a real anchor** with `href`, through the app root's router; `onAction(id)` runs alongside. Without `href` the item is a command and `onAction` is its only effect.
- **The collapse control** is the rail's own (`collapseLabel`, `expandLabel`, `toggleSource`, `onCollapsedChange`): an app never draws its own collapse row, and persists the state.
- **The header starts on the sidebar's edge** by itself in a `WorkspaceShell` with a `navigation` region: an app passes no offset and never indents the brand. A `TopBar` outside it takes `startInset="sidebar"`.
- **The bar's search** is `TopBar search={{ wide, compact }}`: `wide` a `SearchField`, or a `Button` with a `Kbd` that opens the `CommandPalette`; `compact` an `IconButton`. An app writes no media class for it. Story `Navigation & Data/Phone fixes (0.48.0)`.

## Rules
FE-APP-SHELL-1, FE-APP-SHELL-4, FE-APP-SHELL-6, ACCENT-5, HIERARCHY-6, A11Y-2. Stories: `Navigation/Sidebar count tone (0.46.0)`, `Compositions/App shell`.
