# Sidebar

Contract: [shell](../../grammars/contract.md#shell). Vendor: [ListBox](../../vendor/heroui.md#dropdown). The role of the sidebar in the shell is FE-APP-SHELL-1, -4 and -6 of [composition](../composition.md).

## Job
List the places of the app in groups, each with an optional count, as the wide width's navigation (rail or expanded) and as the drawer or sheet of the compact width.

## Choose

Choice `sidebar.choose.count-tone`: what a count on an item says. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| work | the count is work waiting for this person (an approval, an overdue duty) and they must act | `badgeTone: "danger"` (or `"warning"` when it is due, not late) | `DNA-COMMON-NAV-BADGE-TONE` |
| news | the count is an outcome or new material that is good news or just new (a finished report, new input) | `badgeTone: "success"` or `"accent"` | `DNA-COMMON-NAV-BADGE-TONE` |
| info | the count is only to know (updates, total items) | nothing: `neutral` is the default | `DNA-COMMON-NAV-BADGE-TONE` |

One tone means one rule of the app: the same fact takes the same tone on every item and in every bar. A page does not paint counts in the danger tone for emphasis; a danger count is work for the person (ACCENT-5, HIERARCHY-6).

## The tone of a count
`SidebarItem.badgeTone` (`neutral` default, `accent`, `success`, `warning`, `danger`) paints the count on its tint: `x-soft` ground with `x-soft-foreground` words, neutral is `default` with `default-foreground`, the pairs a `Badge` of the same tone and a `Tabs` count use.
The count is always printed and `badgeLabel` carries its words ("4 waiting for you"), so the tone is never the only signal. In the icon rail (`isCollapsed`) the count overlaps its glyph and keeps its tone over the surface; the capped count (`badgeMax`) shows "9+".
The default is the neutral tint, so a count that is work for the person sets its tone.

Evidence (Rule 1). NIVO console shell canvas, repository `nivoos-lite` at `8759c8ab`, `.starcistacks/canvas/`: `GRAMMAR-GAPS.md:10` (G2: red when the count is work waiting for the person, neutral when it is information; ask `isAttention` or `badgeTone`);
`pages/01-shell-app.html:236-238` (the drawn rail: Office 4 and Duties 3 in red, the rest neutral chips; "như `isAttention` của `Tabs`"); `pages/01-shell-app.html:248-251` (the same counts on the bottom bar).

## The count of the "more" item
A count belongs to the entry it counts. At rest the `more` item reads its own label and carries the sum of the counts behind it, in the most urgent tone among them. While the current page is behind it, it wears that page's name and
that page's own count, tone and `badgeLabel` (no count when the page has none); the counts of the other places are in its menu. Stories `Navigation/Sidebar more (0.64.49)` `CurrentInside`, `CurrentInsideWithCount`.

## Destination
`SidebarItem.href` makes an item a real anchor through the app root's router (a new tab on a modifier press, copy link); `onAction(id)` runs alongside. Without `href` the item is a command and `onAction` is its only effect.

## Collapse control
The collapse control is Grammar's icon button at the top of the rail, in both states (`collapseLabel`, `expandLabel`, `toggleSource`, `onCollapsedChange`); an app never draws its own collapse row. Grammar alone decides where it stands, so every app's rail looks the same; persist the state in the app.

## Selected and hover
The current item is one soft fill with the label at medium weight ([core](../../grammars/core/look.md#tabs-and-navigation), [offset-pop](../../grammars/offset-pop/look.md#tabs-and-navigation)), rounded like every item, with NO bar on its start edge or any other. Hover is a neutral fill, the words unchanged; the current item under the pointer keeps its own fill; focus keeps its ring. Hooks: `--starci-core-sidebar-selected`, `--starci-core-sidebar-selected-foreground`, `--starci-core-sidebar-selected-weight`. A selectable `ListBox` row and a selected table row follow the same rule ([grammars/contract.md](../../grammars/contract.md#list)).

## Size
An item is 40 high with a leading 20 glyph; the count is a pill of the badge step (12 text). The rail is 3.5rem wide, a drawer is the sheet's width.

## States
Expanded, collapsed (icon rail with tooltip names), drawer; an item is current (`aria-current="page"`), hovered, focused, disabled. A disabled item keeps its count. The icon rail keeps an item's `trailing` mark (a lock) small in the item's end corner.

## Owner split
- **Grammar owns:** the groups, the current mark, the rail, the count's pill and tint, the tooltips of the rail.
- **Knowledge decides:** which tone a fact takes, when a count is shown.
- **App author decides:** `groups`, `selectedKey`, copy, `badgeLabel` and the persistence of the collapsed state.

## Rules
FE-APP-SHELL-1, FE-APP-SHELL-4, FE-APP-SHELL-6, ACCENT-5, HIERARCHY-6, A11Y-2. Stories: `Navigation/Sidebar count tone (0.46.0)`, `Compositions/App shell`.

## The shell header starts on the sidebar's edge
In a `WorkspaceShell` with a `navigation` region, from 48rem the header's first block (the product mark, then the workspace switcher) starts on the column of the sidebar's item icons (`--grammar-sidebar-icon-inset`), whatever the page gutter, so the mark and the icons under it stand on one vertical line, flush left with the sidebar; over a collapsed icon rail it starts on the rail's item column. The shell does this itself: an app passes no `startInset` and no offset for it, and never indents the brand (`DNA-COMMON-TOPBAR-START-SIDEBAR`; story `Compositions/App shell workspace`). Below 48rem the sidebar leaves and the bar keeps the page inset.

## TopBar start inset and the search slot
`TopBar startInset="sidebar"` starts the brand on the column of the sidebar's item icons from 48rem (`--grammar-sidebar-icon-inset`: the list's 12 plus the item's 8), so the brand mark and the icons under it stand on one line; below 48rem the sidebar leaves and the bar keeps the page inset (`DNA-COMMON-TOPBAR-START-SIDEBAR`, contextual at 1280). `TopBar search={{ wide, compact }}` is the bar's search: `wide` (a `SearchField`, or a `Button` with a `Kbd` that opens the `CommandPalette`) shows from 48rem, `compact` (an `IconButton`) below it; both render and the stylesheet picks, so the server and the client agree and an app writes no media class (`DNA-COMMON-TOPBAR-SEARCH-BY-WIDTH` at 320, 360 and 390). Story `Navigation & Data/Phone fixes (0.48.0)` (TopBarStartInsetAndSearch).
