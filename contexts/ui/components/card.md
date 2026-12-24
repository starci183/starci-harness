# Card

Contract: [Card](../../grammar/contract.md#card). Vendor: [Card](../../grammar/heroui.md#card). How it is drawn: [core](../../grammar/core/look.md#card), [offset-pop](../../grammar/offset-pop/look.md#card).

## Job
Present **one object** (a customer, an agent, a provider, a plan, a message, an approval) as one bounded thing with its own face (COLLECTION-2). A collection is never a card (COLLECTION-4).

## Choose

Which component: [pick/scan/card.role](../pick/scan/card.role.yaml) `card.choose.role`.

- **Tile.** Its state is its `status`. A tile is one link (`wholeAction`), with no button at the foot; one that does not open may take one visible `action`, and further commands stand in its `menu`. A `tone` tints it by a status its words also say. A
  product picture is full-bleed with `poster.bleed`.
- **Tiles in a grid.** `Grid kind="cards"`; `size="tile"` for small peers, two a row on a phone.
- **Plans side by side.** Composed, never a price-card component: `Grid kind="cards"`, a `SurfaceCard` each and at most one of them featured, a `CheckList` or a `DescriptionList`, `Text role="figure"` for the price, one commit `Button` (R319).
- **Summary of an agent, a shop or a channel, as its owner sees it.** `wholeAction` round `AgentName` and `InlineStatus`, the role sentence (`Text`), `Section kind="figures"` with three business figures of the period ("Tuần này"), at most one "needs
  you" `InlineStatus`, and the channel and people `AvatarGroup`s (`hasMemberList={false}`) ([content](../content.md) CONTENT-1).

Choice `card.choose.label`: where the card's name goes. The kind decides, in both families.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| section | the card heads a section (`body`) | `label`, `fact` its one fact, `labelEnd` the action, `note` the line under the card | R354 |
| tile | the card is one peer in a grid | `name` and `mark`, no label, fact, labelEnd or ariaLabel title | type; R366 |
| docked | the region is docked in a layout | not a card: a `Pane` | R345 to R349 |

An agent's card or tile takes `isAgent` ([identity-mark](identity-mark.md) "The AI Chip").

Choice `card.choose.emphasis`: whether a card stands out from its peers (provided by its host, never a look prop on `SurfaceCard`).

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| featured | the one card a set of peers recommends or the reader has chosen (the popular plan, the chosen path) | `<FeaturedSurface>` or `Grid kind="featured"`; the reason stays in words beside it (a badge) | judgement |
| plain | every other card | no featured context | judgement |

Choice `card.choose.attention`: how a card says it needs the reader. The first row that applies wins; the words always carry the reason, because a family may draw less than the fact.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| broken | something is BROKEN or BLOCKED now (storage full, a payment refused, a connection lost) | `tone="danger"` on a `body` or `spotlight` card | judgement |
| now | the ONE card on a page that waits on the reader right now | `isHighlight`, with `tone` `danger` or `warning` | `DNA-COMMON-ONE-HIGHLIGHT-CARD` |
| waits | any other card that waits for an answer | `tone="warning"` | judgement |
| plain | no fact to tell | none | judgement |

A card in a chat is `MessageBubble content="card"`; never wrap a `SurfaceCard` in a bubble.

## What stands in and under a card
- The object's commands stand in its one `actions` band ([card.actions-band](../../grammar/rule/scan/card.actions-band.yaml)). A card has no other band: a filter, tabs or a pager belong to a collection's `Section` (COLLECTION-4).
- What sits inside is a `Section`, rows, an `Inset`, a notice or a `Quote`, never another card ([card.no-nesting](../../grammar/rule/scan/card.no-nesting.yaml)). A side pane is itself the face and holds none.
- A `Section` whose only child is one card is a heading over one card and is refused (R354), as is a card whose `ariaLabel` repeats the section's title; several cards under one `Section` stay legal.
- **A label has no description under it (CARD-NO-DESCRIPTION).** A section's line is its `caption` and a card's line is its `note`, both below (lint `starci-grammar/no-label-description`): the words that explain the object's data (a legend, a
  source, a period). A free-standing muted `Text` directly above a card is the same description drawn by hand (lint `starci-grammar/no-card-lead-description`).

## Size
A card is as big as what it says.

- **Height comes from the content.** No card stretches to fill the viewport or the column, takes a `min-height`, or stays open with nothing in it: with no content there is no card ([empty-state](empty-state.md)). Peers in one row share the row's height,
  and that is the only stretch.
- **One subject, about one look.** A card that outgrows half of the first view (about 450 at 900 high) holds more than one subject: split it, move its support into an `Accordion`, or let the collection stand flat with "Xem cả N" to its page (LAYOUT-7).
- **Width follows reading.** A card of prose, facts or fields keeps the form or reading measure (MEASURE-4); only a table, a board, a chart or a grid of peers uses the page's full width. A label at one edge and its value 1000 away is a row the eye loses.
  `measure="narrow"` is an order card in a chat bubble, `formCompact` the one form with no page around it.
- **A working area is not a card.** A thread, a canvas, an editor, a mail list or a file explorer is a `Pane`: it fills the height because the reader works in it.

Why: SAP Fiori caps a card's width so it holds no large blank, and refuses a card used only as decoration; Material calls a card an entry point to more detail; Nielsen Norman Group keeps cards out of lists people search. The 450 is this harness's own,
from the first view of LAYOUT-7.

A failed card fails in place through its `error` slot (message, description, action).

## Icons are outline (ICONS-OUTLINE)
Never a filled or solid icon (lint `starci-grammar/outline-icons-only` refuses a solid icon-set import anywhere). An icon that stands alone as the mark of a row, a card, an empty state or a graph step is an `IconTile`; an icon inline with text (a status
beside a label, a search field, a link arrow, meta) is a plain icon with no tile.

A brand mark is a logo, not an icon: it keeps the shape its owner drew, and an app never draws one by hand ([identity-mark](identity-mark.md) "A product's logo").

## Rows and labels

### Row titles are nouns (ROW-TITLES-NOUNS)
A row title names the thing (Telegram, Đơn DH-1001, Chế độ trả lời), never a sentence or a verb phrase; what the row says about it is its subtitle or its value.

### A row carries one control at its end (CHOICE-ROW-CONTROL)
A list row's `control` takes one Grammar control: a `Switch`, a `Badge`, a `Checkbox`, or a value of two to four short names as a `Tabs` pill ("Tự động | Hỏi"; [tabs](tabs.md) `tabs.choose.role:switch`, lint `tabs-switch-zone`). Anywhere else such a value
is a `RadioGroup`, and `Tabs` only change what is shown. The row places the control on every screen: never fold it, shorten a name or set a width for it. It is outside the row's accessible name, so name the control itself (the Tabs `label` is the row
title). Never raw elements with handlers in `control` (held by review: no lint rule reads a slot's content yet).

### A row that opens something is pressable whole (LIST-ROW-NAVIGATION)
A list row that opens something (a detail, a page, a drawer) takes `href` or `onPress` on the row. There is no per-row small "Xem" or "Mở" button, and no navigation Link beside the row. Row actions that DO something (Tạm dừng, Gỡ, Xoá) go in the row menu.

### One Label per section, Sublabels for the groups inside (LABEL-SUBLABEL-HIERARCHY)
A section has exactly ONE Label, its head. The groups nested inside it are named by a Sublabel, `Section sublabel="..."` or `SurfaceCard sublabel="..."`; an app never composes a `Sublabel` and a group by hand. Never a Label inside a labelled Section: the
types refuse `sublabel` with `title` or `label`, and lint `starci-grammar/no-nested-label` flags a labelled Section or SurfaceCard nested in a labelled one of the same file. Example: the Label "Agent hiểu gì về việc của bạn" holds two groups, the
Sublabels "Được tự làm" and "Phải hỏi bạn", each over its `Section` of a `CheckboxGroup`. Story `Surfaces/Label hierarchy`.

## Rules
COLLECTION-2, COLLECTION-4, DISCIPLINE-1 (`budgets.hairlinesPerCard`), BOUNDARY-1..4, BOUNDARY-6, SURFACE-2, STATE-5, STATE-8. A card never stands inside another card: `DNA-COMMON-NO-RAISED-SURFACE-IN-SURFACE`, lint `starci-grammar/no-raised-surface-in-surface`
(R340), across files the render graph (R356). Lint: `starci-fe/no-app-surface-paint`, `surface-card-kind` (R355), `card-is-object`, `rows-in-card`, `no-label-in-grid` (R366), `starci-fe/no-heading-above-card` (R354),
`starci-grammar/surface-in-surface`, `starci-grammar/gap-proximity`. Proof: TASTE-7. Stories `Frames/Cards, lists and marks`.
