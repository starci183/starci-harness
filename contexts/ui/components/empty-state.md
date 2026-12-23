# Empty state

Contract: [EmptyState](../../grammars/contract.md#emptystate).

## Job
Tell the reader a region or a page has nothing yet (or could not load) and offer the one action that ends it.

## Choose

Choice `empty-state.choose.cause`: what to show when a list or any region has no data, why it is empty, and what its notice offers. The first row that
applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| failed | the region's read failed | `EmptyNotice isError` naming what could not load, its `reason`, and a retry when it is safe (FEEDBACK-2) | judgement |
| filtered | a filter left no results | `EmptyNotice` offering to clear the filter | judgement |
| drawing | a chart, map or graph has no data | the drawing still renders what is known; the notice stands under it in its region | judgement |
| first-run | the whole page has never held content | `EmptyNotice scope="page"` with the subject's icon, one sentence and one way to start | judgement |
| not-ready | the region cannot work until a setup step is done (a connection not made, a key not set) | `EmptyNotice` stating the state in plain words with the one next step as its action; on an item, the state is a `Badge` and the item's one action | `DNA-COMMON-EMPTY-ACTIONS`; judgement |
| empty | a collection has no items | `EmptyNotice` in the collection's place: title, one line, the action that ends the emptiness | `DNA-COMMON-EMPTY-ACTIONS` |

Choice `empty-state.choose.scope`: how large the state is, which decides its media. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| page | the state is the whole page: a first visit, a page with nothing yet, a paywall, a not-found (404), a server failure (500) | `scope="page"`, and its mark is an icon; only the 404 and the 500 take an `illustration`, and say so with `systemPage` | type: an `illustration` only with `systemPage`, on `scope="page"` |
| line | a no-match after a filter or a search, an empty panel, a palette with no result, an empty sub-section | `mark="none"`: the plain line, one muted 14 / 400 line at the region's start edge, no tile, no picture, no card; its action, if any, a small button after it, its own width on a phone too | `DNA-COMMON-EMPTY-LINE-PLAIN`, `DNA-COMMON-EMPTY-LINE-NO-MARK`; type: `media` is refused with it |
| region | the state is inside a page: an empty Section, list or table that the reader can fill | `scope="region"` (the default), and its `media` is an `icon` | type: `illustration` is refused on a region |

Why icons: a picture on every empty page is a picture the reader meets on every new screen, and each one has to be drawn, checked and kept in one style. The 404 and the 500 are the two pages with no
content of their own to show, so only they carry art (owner, 2026-12-22).

Choice `empty-state.choose.place`: where the notice stands (owner, 2026-12-23). The first row that applies wins.

| Row | When | Stands | Measure |
| --- | --- | --- | --- |
| page | the whole page has nothing, or could not be read | in the middle of the page body, both axes (`scope="page"`) | story `Media/Empty state` PageEmptyStateCentred |
| line | a filter or a search found nothing | one line at the start of the list (`mark="none"`) | `DNA-COMMON-EMPTY-LINE-PLAIN` |
| pane | it is alone in a big pane: a reading pane, an editor, a detail with nothing picked, a failed read of the pane | in the middle of the pane, by itself: put it straight in a `PaneSection grow` (or `scroll`) and pass no `align` | stories LoneNoticeCentredInPane, LoneNoticeCentredInScrollBand, LoneFailureCentredInPane |
| drawer | it is alone in a `Drawer`'s body, straight in it or as the `empty` of its one headless `Section`: nothing yet, or a failed read | in the middle of the body, by itself; a phone sheet as tall as its content stays compact | stories LoneNoticeCentredInDrawer, LoneFailureCentredInDrawer, LoneNoticeCompactInSheet |
| region | it is in a card, a `Section` or a list further down a page | where the content will be, as tall as its words: the card never grows to fill the screen | judgement |

Why: a notice under the top edge of a tall empty pane reads as a page that stopped loading. In a short region the middle and the top are the same place, and a card made tall to centre three words pushes the rest of the page away.

Choice `empty-state.choose.mark`: which icon stands there. The set is closed: an app names the situation and never picks an error icon.

| Row | Situation | Icon | Offer | Measure |
| --- | --- | --- | --- | --- |
| offline | the reader's own connection is gone | `wifi-off` | "Thử lại" | `reason="offline"`; drawn by itself while the browser is offline |
| failed | the server did not answer, or failed | `cloud-off` | "Thử lại" | `isError` alone |
| forbidden | the reader has no right to see it | `lock` | who can give access; never a retry | `reason="forbidden"` |
| missing | the record was deleted or never existed | `file-unknown` | the way back to its list; never a retry | `reason="missing"` |
| subject | nothing yet, and the subject has an icon in the menu | that same icon | the way to make the first one | `media={{ icon }}` |
| empty | nothing yet, and the subject has no icon | `inbox` | the way to make the first one | no `media` |
| all-clear | nothing waits on the reader | `check` | nothing | `isAllClear` |
| no-match | a filter or a search found nothing | none, the plain line | clear the filter | `mark="none"` |

The app reads the reason with `useReadFailure(error)` of `@starci/next-data`, never by hand: an answer from the API (`extensions.kind`, else the HTTP status) names `forbidden` and `missing`; with no answer, the site itself is asked once
to tell the reader's network from the API.

A whole page the reader may not see (`reason="forbidden"`, `scope="page"`) has one thing to do, the way in (sign in, ask for the right): that action is the filled one. A retry stays quiet.

`offline` and `failed` are marked as a failure, because something broke; whether in the danger tone is the family's ([core](../../grammars/core/look.md#notice), [offset-pop](../../grammars/offset-pop/look.md#notice)). `forbidden`, `missing` and every empty state are neutral, because nothing did.

Choice `empty-state.choose.actions`: what the notice offers.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| one | one next step ends the state | the primary action only | `DNA-COMMON-EMPTY-ACTIONS` |
| two | a page-level state has a second honest way out (a 500: "Back to the home page" and "Try again") | the primary and one `secondary`, neutral and text only | `DNA-COMMON-EMPTY-ACTIONS` |
| none | the state is information (a forbidden region with no way forward) | no action | judgement |

## First-run steps and the all-clear state
`EmptyNotice steps` is a first-run notice with two to five numbered steps (`{ id, label, description?, isDone? }`; a development error outside that range): each step's mark is the round 40px status tile (the status-mark rule, case 1): a finished step the check, the FIRST OPEN step the current one (its number on the running tile, info, `aria-current="step"`) and carries the notice's one primary action (`actionLabel` with `onAction` or `actionHref`) under its words, later steps the dashed not-run circle, `secondary` stays at the foot. With every step done the action stands where a plain notice draws it. It is a prop of `EmptyNotice`, not a component.

`EmptyNotice isAllClear` is the good-news state for a region that is empty because nothing needs the reader ("You are all caught up"): the success mark (`IconTile state="done"`: the check on the success plate, the one status mark with no subject of its own), the words, and no action. The type refuses every action prop, `steps`, `media`, `scope="page"` and `isError` with it. An empty region that the reader can fill is a plain notice with its one action; an all-clear has nothing to do. Stories `Media/Empty state` (FirstRunSteps, AllClear).

## Variants
Inside a chat thread (the `ChatFrame` thread or a stack of `MessageBubble`s) an `EmptyNotice` draws no card surface: no fill, border, radius or shadow, detected by context ([message-bubble](message-bubble.md)).
While the region is empty, its notice owns the region's command as the view's commit and the header omits it
(CTA-1). A notice that only explains is a dead end (UX-6). Its one mark is the `media`: `{ icon }`, or on the 404 and the 500
`{ systemPage, illustration }`, never both (DISCIPLINE-3).

## Size
Its media is the grammar's: the icon is neutral, at the head size ([core](../../grammars/core/look.md#notice), [offset-pop](../../grammars/offset-pop/look.md#notice); never the brand's or a status tone: in an app whose accent is close to danger, an empty region would read as an alert); the illustration is 160px square at 1440
and 120px below 48rem (`--grammar-illustration-state`). A page-scope notice fills the page body, from its own top under the page header down to the viewport bottom (less a phone's bottom navigation and the page's bottom step), and centres its stack there on both axes, on every page and at every viewport height; taller content grows it and the page scrolls. What the page draws under the notice (quick links after a 404) keeps its place in view: the notice gives it that height, down to its own words. Inside a pane (a workspace page) the pane owns the height and centres it, at either scope, and on a phone, where stacked panes have no height of their own, the page body's does (owner: `@starci/grammar` src/common/components-media.css, `usePageStateFill`; story `Media/Empty state` PageEmptyStateCentred). Its primary
action takes `md` on a page-level state and `sm` inside a page; an action that leads somewhere (a page, a setup step) takes `actionEndArrow`,
one that does something stays plain (`button.choose.glyph`); in a secondary place (a rail, a side card) `actionIntent="neutral"` keeps it from
adding a second primary beside the page header's ([../scale.md](../scale.md)).

## States
Recovery pending is forwarded through the notice (CTA-3). The empty state keeps the region's place and size so
the layout does not jump (TASTE-10). Its illustration loads under a shimmer in its own box and keeps the stack when the file fails.

## The plain line, the page title and the way back
The illustration rule: a picture only on the 404 and the 500. A no-match, a panel, a palette and a sub-section take `EmptyNotice mark="none"`, the plain line: no icon tile, no art, no card, the muted line on the region's start edge (`DNA-COMMON-EMPTY-LINE-PLAIN`, `-EMPTY-LINE-NO-MARK`). In a `DataTable`'s empty slot the line starts under the first column's head. A page-level state is titled at the page-title tier, 18 / 26 / 500 (`DNA-COMMON-EMPTY-PAGE-TITLE-18`); a region's title stays 16 / 500.

### A read that failed
Size the failure to what is missing. It stands in the place of the content, says once what could not be read, and holds the retry of exactly that read.

| Missing | Draw |
| --- | --- |
| the whole page | the page title stays; `EmptyNotice scope="page" isError` in the middle: the icon of its reason, one sentence, "Thử lại" |
| one region (a list, a chart, a tab) | the region's title stays; `EmptyNotice isError` inside it; the rest of the page works |
| one value in a list of rows | the row stays: "Chưa tải được" as its value and "Thử lại" as its button |
| fresh data, the old still on screen | the content stays; one cautionary `Alert` says how old it is |

Two values that failed are two rows, never two banners, and a failure said on its row is not said again anywhere. An `Alert` is for content that was read and tells bad news.


A failed read (`EmptyNotice isError`, an `ErrorView`) takes a way back: `secondary={{ label, href }}` on the notice (`ErrorData.back` on a component's `error`) draws a neutral button after the retry ("Về danh sách"), and both take the md step, the 40px control height, at every scope (`DNA-COMMON-RETRY-CONTROL-HEIGHT`, story `Chat surfaces / Failed thread`). The app's `SlotView` passes it as `back`, and draws a failed or refused main read at page scope with `scope="page"` (template `fe/units/slot/SlotView.tsx.tpl`).

"Thử lại" has ONE look wherever a read failed: the outlined `border` button (`RETRY_VARIANT`) in an `ErrorView`, an `EmptyNotice isError` and a negative `Alert` alike, unless the family fills the way out of the alert ([core](../../grammars/core/look.md#notice)); a retry destroys nothing, so it never wears the destructive fill (`DNA-COMMON-RETRY-ONE-LOOK`). Stories `Media/Empty notice line, page title and the retry (0.48.0)`.

## Owner split
- **Grammar owns:** notice anatomy, its inset, the media step and its circle, the actions row, pending forwarding, the illustration's
  decorative treatment.
- **Knowledge decides:** empty vs failed vs filtered vs first-run, the scope, who owns the command, where the notice sits.
- **App author decides:** the copy, the actions and their handlers, the illustration's statics key and its asset slot.

## Frame
Nothing there means nothing drawn round it. A notice stands on the ground it is given, the page's or its section's, with no fill, border or
shadow (`frame="frameless"`, the default), and it always carries its icon; only the plain
line has none. A card says "this is an object"; round an empty page it is a large blank object, the loudest thing on the screen and
the one with nothing in it. `frame="card"` is for one region among peer cards, so the row keeps its shape; a page-scope notice ignores it.

## Page-level states every web app carries
The not-found (404), the server failure (500) and the last-resort failure are `EmptyNotice scope="page"` with an `illustration` and its `systemPage`, a title, a
description and actions: "Back to the home page" on all of them, and "Try again" (the boundary's reset) as the `secondary` of the 500. The
harness template ships them as the `not-found`, `error` and `global-error` files of the web app, composed only from `EmptyNotice`: R53
`FE_ERROR_BOUNDARY_MISSING` (the required-files check) refuses an app that lacks one; an app edits their words and art, never drops them. Each kind is ONE shared component (`NotFoundNotice`, `ErrorNotice`, and `GlobalErrorNotice`, which wraps `ErrorNotice` in the document the last-resort boundary draws; an offline page, where the app has one, is the third kind and takes `isError reason="offline"`, with no art), every `not-found.tsx`, `error.tsx`, `global-error.tsx` and offline page of the front end renders it, and every route group carries its own `error.tsx` and `not-found.tsx` wired to it, so the site and the console never show another look: R447 `FE_STATE_PAGE_NOT_SHARED` and `FE_STATE_PAGE_GROUP_MISSING` ([FE-STATE-1](../../code/fe/ui.md#fe-state-pages-one-page-per-system-state)). They are the gallery
screens `errors/not-found` and `errors/server-error`.

## Rules
CTA-1, FEEDBACK-2, STATE-8, DISCIPLINE-3, DISCIPLINE-4, BRAND-2. Proof: TASTE-10, UX-6.
