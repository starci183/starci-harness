# Layout of core

How Core draws the places of [LAYOUT-7](../../ui/composition.md#layout-7-show-the-decision-fold-the-rest), then its whole pages to copy from. LAYOUT-7 decides where a region goes in every
grammar; this file decides what it looks like there in a Core app. Core is for work: many records, many settings, long sessions on a desk.

## How a place is drawn

| Place | On Core |
| --- | --- |
| `open`, urgent | an `Alert` on top; what broke, what it costs, and one filled way out |
| `open`, waiting for a decision | first section of the page: one row per decision, its button at the end; one decision with facts to weigh is a `SurfaceCard` with its buttons in `actions` |
| `open`, only read | on the grey ground: `Text`, `DescriptionList`, rows without an action |
| `open`, many records to compare | `DataTable`, with search and filters above it; on a phone each value keeps its column name |
| `setting` | a row in one white surface: name, value, one command at the end; a long value wraps |
| `accordion` | closed rows in one white surface at the end of the page, each with its answer on the row |
| `dialog`, `drawer` | the editor of one value; the peek at one record of a list |

## Ground, width, density

- **Ground.** Words stand on the ground; white marks what can be pressed or worked in ([look](look.md#ground-and-surfaces)).
- **Width.** Rows, facts and fields take `measure="reading"`. A table, a board, a chart, key figures or cards take the default. A page with both takes the default when the table or the figures are
  its main job, and `reading` when they only support one object (the invoices of a plan). A short list under a wide table stays wide only when its rows carry a value worth reading across;
  otherwise it is a `DescriptionList`, whose value stands beside its name.
- **Density.** Up to four open regions in the first view. An overview with more regions orders them (broken, waiting, today, the rest) and lets the rest start below the first view: ordering
  is a placing decision, pushing something urgent down is not.
- **One filled button.** The page's primary goes to the oldest claim on the reader: the way out in the alert first, then the one decision that waits, then the page's create command. While one of the
  first two is on the page, the create command is `border`. Several decisions of equal weight are all `border`.

## The pages

Each picture shows the page at 1440 and at 390. The pages stand in one [app frame](#the-frame); sign in, the lesson and the landing page stand alone.

| The page's job | Copy |
| --- | --- |
| open the day, see what waits | [Overview](#overview) |
| find one of many, compare them | [List](#list) |
| decide about one thing | [Detail](#detail) |
| work through many conversations in several columns | [Inbox](#inbox) |
| see and change values | [Settings](#settings) |
| something is wrong | [Something broken](#something-broken) |
| fill in and send | [Form](#form) |
| get in | [Sign in](#sign-in) |
| choose and pay | [Choose a plan and pay](#choose-a-plan-and-pay) |
| read and learn | [Lesson](#lesson) |
| win a stranger | [Landing page](#landing-page) |
| nothing yet | [Empty](#empty) |
| still reading | [Loading](#loading) |
| could not be read | [Not read](#not-read) |

Open the one file you need. Its imports are the repository's own; in an app they read:

<!-- imports -->
| In the file | In an app |
| --- | --- |
| `'../../../common/index.js'` | `'@starci/grammar/core'` |
| `'../../../core/ext/recharts/index.js'` | `'@starci/grammar/core/ext/recharts'` |
| `TablerX as IconX from '../../../core/leaf/Icon/tabler.js'` | `IconX from '@tabler/icons-react'` |
<!-- /imports -->

A page that imports a page beside it (`./overview.js`) needs that file too.

## The frame

The app's layout writes it once; a page never repeats it. The bar names the business, the side holds five places, a phone holds the same five at the foot.

Code: [frame.tsx](../../../packages/grammar/src/stories/pages/core/frame.tsx)

## Overview

Opens the day. It answers "what do I do now", so work comes before figures.

![Overview at 1440 and 390](pages/overview.webp)

| Region | Place | Why |
| --- | --- | --- |
| what waits for the reader | `open`, `urgent` | first; the one that cannot wait carries the filled button, the others stay quiet |
| three figures of the day | `open` | only numbers that change what the reader does this afternoon |
| the people still to come | `open` | a row opens the person; the time leads each row, because that is what the eye looks for |
| takings of 14 days | `open`, last | looked at, not acted on; today is the strong bar |

Code: [overview.tsx](../../../packages/grammar/src/stories/pages/core/overview.tsx)

## List

Finds one of many. The table is the page.

![List at 1440 and 390](pages/list.webp)

| Region | Place | Why |
| --- | --- | --- |
| title and "Thêm khách" | `frame` | the one primary of the page |
| search, a filter by doctor, table | `open` | finding and comparing is the whole job; the filter starts at everyone, so nobody is lost behind it; each name stands with its face; four columns, each used to choose a row |
| no match after a filter | the table's own line | the data is there, so no picture: one line and "Xoá bộ lọc" |

Code: [list.tsx](../../../packages/grammar/src/stories/pages/core/list.tsx)

## Detail

Decides about one person. The decision leads, the file follows.

![Detail at 1440 and 390](pages/detail.webp)

| Region | Place | Why |
| --- | --- | --- |
| the quote that waits | `open`, `urgent` | the sum, how it was made and the exact words the customer will get stand together, so nobody opens a second page to approve |
| next visit, doctor, allergy | `setting` | read on every visit, changed now and then |
| visits, payments, photos | `accordion` | the closed row already answers |

Code: [detail.tsx](../../../packages/grammar/src/stories/pages/core/detail.tsx)

## Inbox

Works through many conversations. Three panes, because the reader needs the list, the talk and the facts at once.

![Inbox at 1440 and 390](pages/inbox.webp)

| Region | Place | Why |
| --- | --- | --- |
| conversations | pane `list` | unread ones are bold; the channel is a mark on the face, not a chip |
| the conversation | pane `room` | the only white surface and the only filled button: answering is the job |
| what this customer needs now | pane `aside` | the free times she asked for come before her file |
| on a phone | one pane | the room, with a way back; the aside becomes a drawer |

Code: [inbox.tsx](../../../packages/grammar/src/stories/pages/core/inbox.tsx)

## Settings

Shows values and changes one at a time. Nothing on the page waits for a save, so what stands there already holds.

![Settings at 1440 and 390](pages/settings.webp)

| Region | Place | Why |
| --- | --- | --- |
| name, address, hours, people | `setting` | the row says the value; no field stands open |
| messages that send themselves | `setting` | a switch that holds when pressed, because nothing else hangs on it; the row says what is sent and when |
| the name's editor | `dialog` | one field, one save, whose button names what it saves |

A value of two to four short names may stand as a pill (`Tabs appearance="primary"`) in its settings row, at the end or, where the words would get too little room, under them; anywhere else it is a `RadioGroup`.

Where the reader may change the words or the hour as well, the row takes a command instead of the switch. Its editor holds them together with on and off, under one save: nothing goes out before it is right.

Code: [settings.tsx](../../../packages/grammar/src/stories/pages/core/settings.tsx)

## Something broken

Repairs a connection.

![Something broken at 1440 and 390](pages/broken.webp)

| Region | Place | Why |
| --- | --- | --- |
| what broke, what it costs, the way out | `open`, `urgent` | every consequence stands in the alert, with its deadline |
| account, use | `setting` | read when deciding, changed rarely |
| rights, checks, who connected it | `accordion` | support; the row says "đủ" or "lỗi từ 09:40" |

Code: [broken.tsx](../../../packages/grammar/src/stories/pages/core/broken.tsx)

## Form

`screen.yaml` records `form: <reason>`: filling in is this page's job, so its fields stand open.

![Form at 1440 and 390](pages/form.webp)

| Region | Place | Why |
| --- | --- | --- |
| the fields and their one submit | `open` | one column of `narrow`, two fields are required; a choice of three short names is in view, five sources are a `Select` |

Code: [form.tsx](../../../packages/grammar/src/stories/pages/core/form.tsx)

## Sign in

The door. Nothing competes with it.

![Sign in at 1440 and 390](pages/sign-in.webp)

| Region | Place | Why |
| --- | --- | --- |
| Google, or email and password | `open` | one card in the middle; the filled button is the form's, Google stays quiet |
| forgotten password, trial | links | needed by few, so words, not buttons |

Code: [sign-in.tsx](../../../packages/grammar/src/stories/pages/core/sign-in.tsx)

## Choose a plan and pay

One page from choice to payment, so the total never leaves the eye.

![Choose a plan and pay at 1440 and 390](pages/checkout.webp)

| Region | Place | Why |
| --- | --- | --- |
| period, plan, way to pay | `open` | three choices, each with its default already picked; what a plan adds is one sentence inside it, so no list stands before the choice |
| the order | rail, sticky | the sum to pay today, until when, tax; it holds the page's one filled button, whose words follow the way to pay |

Code: [checkout.tsx](../../../packages/grammar/src/stories/pages/core/checkout.tsx)

## Lesson

Teaches one idea. A story first, then the reason, the numbers, a question.

![Lesson at 1440 and 390](pages/lesson.webp)

| Region | Place | Why |
| --- | --- | --- |
| the story | on the page, no title | the hook, at `reading.body`: the page's own words, so no block holds them |
| the three parts | `open` | `body` under each title; one drawing and one small table, each right after the words that need it |
| parts of the lesson | rail | three titled parts and a tall page; on a phone it folds to one line on top |
| the question | `open` | each answer explains itself, a wrong one says which mistake leads there |
| next lesson | `open`, last | the way on, quiet: reading was the job |

Code: [lesson.tsx](../../../packages/grammar/src/stories/pages/core/lesson.tsx)

## Landing page

Lets a stranger try the one thing only this product does, before asking for anything.

![Landing page at 1440 and 390](pages/landing.webp)

| Region | Place | Why |
| --- | --- | --- |
| the promise and the message that can be answered | `Hero` with `media` | a customer asks to move, the free times stand under the words, one press moves and replies; it is real components, so a phone reads it as well as a desk |
| one day at the desk | `Timeline`, beside a `ProductFrame` 390 wide | four moments with their hour, each something the book cannot do; the picture is the real [Overview](#overview) at phone size, readable everywhere |
| prices | `open` | what it costs stands on the page, in the same three plans as [Choose a plan and pay](#choose-a-plan-and-pay) |
| four questions | `Accordion` | what stops a clinic from starting: the old book, the network, leaving, who sees the files |
| the last call | `Hero`, level 2 | the same command as at the top; no invented praise, no logo wall |

Code: [landing.tsx](../../../packages/grammar/src/stories/pages/core/landing.tsx)

## Empty

Starts the list. The whole page is empty: the subject's own icon on the ground, no card, no illustration ([empty-state.md](../../ui/components/empty-state.md)).

![Empty at 1440 and 390](pages/empty.webp)

| Region | Place | Why |
| --- | --- | --- |
| nothing yet | `open` | one filled way to start; the second way serves who already has a list |

Code: [empty.tsx](../../../packages/grammar/src/stories/pages/core/empty.tsx)

## Loading

The page itself with its values missing ([loading.md](../../ui/loading.md)): one tree, a placeholder of the same shape, `isLoading` on each region. Page and section titles stay, nothing jumps when the data lands.

![Loading at 1440 and 390](pages/loading.webp)

Code: [loading.tsx](../../../packages/grammar/src/stories/pages/core/loading.tsx)

## Not read

The picture shows the second and third row.

![Not read at 1440 and 390](pages/failed.webp)

| Region | Place | Why |
| --- | --- | --- |
| the whole page | `open` | the title stays, one notice in the middle with "Thử lại" ([a read that failed](../../ui/components/empty-state.md#a-read-that-failed)) |
| one value | `setting` | its row says "Chưa tải được" and holds the retry; no banner |
| one region | `open` | the notice stands inside the region, under its title |

An `Alert` is for a thing that broke, not for a read that failed: see [Something broken](#something-broken).

Code: [failed.tsx](../../../packages/grammar/src/stories/pages/core/failed.tsx)
