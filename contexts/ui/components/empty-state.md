# Empty state

Contract: [EmptyState](../../grammar/contract.md#emptystate). How it is drawn: [core](../../grammar/core/look.md#notice), [offset-pop](../../grammar/offset-pop/look.md#notice).

## Job
Tell the reader a region or a page has nothing yet (or could not load) and offer the one action that ends it. A notice that only explains is a dead end (UX-6).

## Choose

Which component: [pick/state/empty-state.cause](../pick/state/empty-state.cause.yaml) `empty-state.choose.cause`.

**One page shows one kind of empty**. When several parts of a page are empty, not ready or not read for one reason, they become ONE notice that says the reason once, with its one action, in the place of them all; never the same notice in each region. Two
parts with two different reasons keep their own.

**A failed read is drawn like an empty one**, never as an `Alert`: the same notice in the same place, with the icon of its reason and a retry when a retry is safe (FEEDBACK-2).

Choice `empty-state.choose.scope`: how large the state is, which decides its media. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| page | the state is the whole page: a first visit, a page with nothing yet, a paywall, a not-found (404), a server failure (500) | `scope="page"`, and its mark is an icon; only the 404 and the 500 take an `illustration`, and say so with `systemPage` | type: an `illustration` only with `systemPage`, on `scope="page"` |
| line | a no-match after a filter or a search, an empty panel, a palette with no result, an empty sub-section | `mark="none"`: the plain line and at most a small action | type: `media` is refused with it |
| region | the state is inside a page: an empty Section, list or table that the reader can fill | `scope="region"` (the default), and its `media` is an `icon` | type: `illustration` is refused on a region |

Why icons: a picture on every empty page is a picture the reader meets on every new screen, and each one has to be drawn, checked and kept in one style. The 404 and the 500 are the two pages with no content of their own to show, so only they carry art.

Choice `empty-state.choose.place`: where the notice stands. The first row that applies wins.

| Row | When | Stands | Measure |
| --- | --- | --- | --- |
| page | the whole page has nothing, or could not be read | in the middle of the page body, both axes (`scope="page"`) | story `Media/Empty state` PageEmptyStateCentred |
| line | a filter or a search found nothing | one line at the start of the list (`mark="none"`) | judgement |
| pane | it is alone in a big pane: a reading pane, an editor, a detail with nothing picked, a failed read of the pane | in the middle of the pane, by itself: put it straight in a `PaneSection grow` (or `scroll`) and pass no `align` | stories LoneNoticeCentredInPane, LoneNoticeCentredInScrollBand, LoneFailureCentredInPane |
| drawer | it is alone in a `Drawer`'s body, straight in it or as the `empty` of its one headless `Section`: nothing yet, or a failed read | in the middle of the body, by itself | stories LoneNoticeCentredInDrawer, LoneFailureCentredInDrawer, LoneNoticeCompactInSheet |
| region | it is in a card, a `Section` or a list further down a page | where the content will be, as tall as its words: the card never grows to fill the screen | judgement |

Why: a notice under the top edge of a tall empty pane reads as a page that stopped loading. In a short region the middle and the top are the same place, and a card made tall to centre three words pushes the rest of the page away.

Choice `empty-state.choose.mark`: which icon stands there. The set is closed: an app names the situation and never picks an error icon.

| Row | Situation | Offer | Measure |
| --- | --- | --- | --- |
| offline | the reader's own connection is gone | "Thử lại" | `reason="offline"`; drawn by itself while the browser is offline |
| failed | the server did not answer, or failed | "Thử lại" | `isError` alone |
| forbidden | the reader has no right to see it | who can give access; never a retry | `reason="forbidden"` |
| missing | the record was deleted or never existed | the way back to its list; never a retry | `reason="missing"` |
| subject | nothing yet, and the subject has an icon in the menu | the way to make the first one | `media={{ icon }}`, that same icon |
| empty | nothing yet, and the subject has no icon | the way to make the first one | no `media` |
| all-clear | nothing waits on the reader | nothing | `isAllClear` |
| no-match | a filter or a search found nothing | clear the filter | `mark="none"` |

The app reads the reason with `useReadFailure(error)` of `@starci/next-data`, never by hand: an answer from the API (`extensions.kind`, else the HTTP status) names `forbidden` and `missing`; with no answer, the site itself is asked once to tell the reader's network from the API.

Choice `empty-state.choose.actions`: what the notice offers.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| one | one next step ends the state | the primary action only | `DNA-COMMON-EMPTY-ACTIONS` |
| two | a page-level state has a second honest way out (a 500: "Back to the home page" and "Try again") | the primary and one `secondary` | `DNA-COMMON-EMPTY-ACTIONS` |
| none | the state is information (a forbidden region with no way forward) | no action | judgement |

- While the region is empty, its notice owns the region's command as the view's commit and the header omits it (CTA-1). In a secondary place (a rail, a side card) `actionIntent="neutral"` keeps it from adding a second primary.
- An action that leads somewhere (a page, a setup step) takes `actionEndArrow` (`button.choose.glyph`).
- A whole page the reader may not see (`reason="forbidden"`, `scope="page"`) has one thing to do, the way in (sign in, ask for the right): that action is the filled one. A retry stays quiet (`DNA-COMMON-RETRY-ONE-LOOK`).

## First-run steps and the all-clear state
`EmptyNotice steps` is a first-run notice with two to five numbered steps (`{ id, label, description?, isDone? }`). The first open step carries the notice's one primary action under its words. It is a prop of `EmptyNotice`, not a component.

`EmptyNotice isAllClear` is the good-news state for a region that is empty because nothing needs the reader ("You are all caught up"). An empty region that the reader can fill is a plain notice with its one action; an all-clear has nothing to do. Stories `Media/Empty state` (FirstRunSteps, AllClear).

### A read that failed
Size the failure to what is missing. It stands in the place of the content, says once what could not be read, and holds the retry of exactly that read.

| Missing | Draw |
| --- | --- |
| several regions, one reason | one notice in the place of them all, and one retry that reads them all again |
| the whole page | the page title stays; `EmptyNotice scope="page" isError` in the middle: the icon of its reason, one sentence, "Thử lại" |
| one region (a list, a chart, a tab) | the region's title stays; `EmptyNotice isError` inside it; the rest of the page works |
| one value in a list of rows | the row stays: "Chưa tải được" as its value and "Thử lại" as its button |
| fresh data, the old still on screen | the content stays; one cautionary `Alert` says how old it is |

Two values that failed are two rows, never two banners, and a failure said on its row is not said again anywhere. An `Alert` is for content that was read and tells bad news.

A failed read takes a way back: `secondary={{ label, href }}` on the notice (`ErrorData.back` on a component's `error`), "Về danh sách" after the retry. The app's `SlotView` passes it as `back`, and draws a failed or refused main read at page scope with `scope="page"` (template
`fe/units/slot/SlotView.tsx.tpl`).

## Frame
Nothing there means nothing drawn round it: keep `frame="frameless"`, the default. A card says "this is an object"; round an empty page it is a large blank object, the loudest thing on the screen and the one with nothing in it. `frame="card"` is for one region among peer cards, so
the row keeps its shape. The state keeps the region's place, so the layout does not jump (TASTE-10).

## Page-level states every web app carries
The not-found (404), the server failure (500) and the last-resort failure are `EmptyNotice scope="page"` with an `illustration` and its `systemPage`, a title, a description and actions: "Back to the home page" on all of them, and "Try again" (the boundary's reset) as the `secondary` of
the 500. The harness template ships them as the `not-found`, `error` and `global-error` files of the web app, composed only from `EmptyNotice`: R53 `FE_ERROR_BOUNDARY_MISSING` (the required-files check) refuses an app that lacks one; an app edits their words and art, never drops them.
Each kind is ONE shared component every such file renders, and every route group carries its own `error.tsx` and `not-found.tsx`: R447, [FE-STATE-1](../../code/fe/ui.md#fe-state-pages-one-page-per-system-state). They are the gallery screens `errors/not-found` and `errors/server-error`.

## Rules
CTA-1, FEEDBACK-2, STATE-8, DISCIPLINE-3, DISCIPLINE-4, BRAND-2. Proof: TASTE-10, UX-6. Stories `Media/Empty notice line, page title and the retry (0.48.0)`.
