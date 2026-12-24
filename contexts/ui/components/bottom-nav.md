# Bottom nav

Contract: [shell](../../grammar/contract.md#shell). How it is drawn: [core](../../grammar/core/look.md#tabs-and-navigation), [offset-pop](../../grammar/offset-pop/look.md#tabs-and-navigation).

## Job
Put the few places a person uses every day under the thumb at the compact width, with the rest one press away in a bottom sheet.

## Choose

Which component: [pick/go/bottom-nav.compact](../pick/go/bottom-nav.compact.yaml) `bottom-nav.choose.compact`.

An app of three to five places gives them all to `items`. With more, `items` holds the first four daily places at most and `more` the rest, in the sheet. When no place is daily there is no bar: the shell's `navigationDrawer` holds a `Sidebar presentation="drawer"` (FE-APP-SHELL-4).

A bar with one or two places is not a navigation (two are the page's tabs). A destination in the bar is a place the person returns to, never a command (a command lives in the page's actions).

## Use
- **It stands only** as the `compactNavigation` of a `WorkspaceShell` (`DNA-COMMON-NO-BOTTOM-TABS`); `compactNavigationLabel` names the landmark.
- **A place is a link** (`href`) or a command (no `href`: `onAction(id)` is its only effect). A disabled place is left out of the bar; a row of the sheet may be disabled.
- **A screen that wants no bar** (an open chat room) renders nothing into the slot. Story `EmptyBarInRoom`.
- **`selectedKey`** marks the current place, or the "more" place when the key is in the sheet.
- **A count** (`badge`, `badgeLabel`, `badgeMax`, `badgeTone`) is the sidebar's: [sidebar](sidebar.md#the-tone-of-a-count).
- **The sheet** takes `more.items` (flat) or `more.groups` (a console with named areas), one of the two.
- **The safe area** needs `viewport-fit=cover` on the page.

## Rules
FE-APP-SHELL-4 of [composition](../composition.md), A11Y-2, BOUNDARY-1, RESPONSIVE-1. Stories: `Compositions/Bottom nav (0.46.0)` (`Phone`, `MoreSheet`, `Links`, `Wide`).
