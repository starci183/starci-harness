# Layout of offset-pop

How Offset Pop draws the places of [LAYOUT-7](../../ui/composition.md#layout-7-show-the-decision-fold-the-rest), then its whole pages to copy from. Offset Pop is for people who learn, play or
shop on a phone, a few minutes at a time. It is simpler than Core on purpose: **one screen asks one thing**. A Core page is never carried over; it is cut into screens.

## A place or a job

Every screen is one of two (TOON-9). Decide which before arranging anything.

Choice `offset-pop.choose.screen`: which of the two a screen is. The first row that applies wins.

| Row | When | Screen | It carries |
| --- | --- | --- | --- |
| job | the reader does one thing and leaves: a question, its result, a finish, one field of a form | job | a way out, one main button at the bottom under the thumb, no navigation |
| place | the reader comes back to it to see where they are: the path, review, me | place | the bottom navigation (`BottomNav` in the shell's compact navigation), and one way on: the current stop of a `Journey`, or one `Ticket` where no road stands |

## How each place is drawn

| Place | On Offset Pop |
| --- | --- |
| `open` | one thing: a ticket, a sentence and its big button, or one list. Never a second region of the same weight |
| `open`, urgent | the whole screen says it: what happened as the title, the pawn fallen on that stop, what is safe, one button |
| `open`, many records | rows of a name and one line, the whole row pressed. No table, no column, no filter bar; a search field when the list is long |
| `setting` | a row that opens its own screen, or a `Switch` on the row |
| `accordion` | not used: what is not worth a row is another screen, or is left out |
| `dialog` | a yes or no, never a form |
| `drawer` | a bottom sheet with its index tab, for more about one thing or the keys of a `PickRow`; a side drawer is another screen on a phone |
| a form | one question a screen, "Tiếp tục", and the step it is on |

## Ground, width, density

- **Ground.** One ground, and only a real object on it has a box: a `Ticket` to enter, a sticker earned, a button, a field, a flat `SurfaceCard` to read ([look](look.md#ground-and-surfaces)).
- **Width.** `measure="reading"` everywhere, `narrow` for a question. A desk shows the same single column, with room at its sides.
- **Density.** One pink button, one ticket and at most about five rows in a phone's first view. On a phone the button is as wide as the column (`size="lg" width="fill-narrow"`).
- **Words.** A title of a few words, one sentence under it. A second sentence is a sign of a second screen.

## The pages

Look at the picture first, then open the code beside it and copy that. All of them teach one trip, eating pho in English, so they can be read as one walk: sign in, home, a question, the finish.

| The page's job | Screen | Copy |
| --- | --- | --- |
| come in | job | [Sign in](#sign-in) |
| see where I am and go on | place | [Home](#home) |
| answer one question | job | [Practice](#practice), [Word order](#word-order) |
| end a lesson | job | [Finish](#finish) |
| ask the character | job | [Talk](#talk) |
| choose another topic | place | [List](#list) |
| look back at one thing done | place | [Detail](#detail) |
| change a value | place | [Settings](#settings) |
| tell the app something | job | [Form](#form) |
| something is wrong | job | [Something broken](#something-broken) |
| nothing yet | place | [Empty](#empty) |

A page that does not exist is `EmptyNotice scope="page"` with `media.systemPage="not-found"`: the family draws the broken road sign.

What makes them this family's, and not a dashboard in thick lines:

- **Somebody speaks.** The pawn stands on the current stop and its card is what it says ("Đói chưa? Còn 6 câu nữa là có phở!"); a person in a lesson speaks in a `SpeechBubble`. A greeting that leads nowhere is left out.
- **A path, not a table.** What comes in an order is a `Journey`, also a sign-in and a failed send. Rows are for things without an order.
- **The words are the content.** A wrong answer says what the reader really said ("Bạn vừa nói mình là bát phở!"), never only "Sai".
- **Sign-in and sign-out are never on the home**: one is its own first screen, the other stands under the account.

<!-- imports -->
| In the file | In an app |
| --- | --- |
| `'../../../common/index.js'` | `'@starci/grammar/offset-pop'` |
| `'../../../offset-pop/index.js'` | `'@starci/grammar/offset-pop'` |
| `TablerX as IconX from '../../../core/leaf/Icon/tabler.js'` | `IconX from '@tabler/icons-react'` |
<!-- /imports -->

## The two frames

A place stands in `Place`, a job in `Job`. An app writes each once.

Code: [place.tsx](../../../packages/grammar/src/stories/pages/offset-pop/place.tsx)
Code: [job.tsx](../../../packages/grammar/src/stories/pages/offset-pop/job.tsx)

## Sign in

The sign-in is the first stop of the road, so the reader sees what it leads to. No pink button: a provider's key is white and carries its logo, and the pawn leads the eye to it.
A password is asked on a screen of its own, one field at a time as in [Form](#form).

| Region | Place | Why |
| --- | --- | --- |
| the promise | `open` | what the reader will be able to do, not the name of the app |
| the road, its first stop open | `open` | the one thing to do now, and the two stops behind it |

Pictures: [390](pages/sign-in.390.webp) [1440](pages/sign-in.1440.webp).

Code: [sign-in.tsx](../../../packages/grammar/src/stories/pages/offset-pop/sign-in.tsx)

## Home

The road is the whole page. Missions, points and counts are left out: each asks for a look and none says what to do now.

| Region | Place | Why |
| --- | --- | --- |
| the road of the current topic (`Journey`) | `open` | where I am, what is behind, what comes |
| the greeting: the current stop's `description` | on the road | the pawn's card says it, so no part is added for a hello |
| today's lesson: the current stop's `action` | on the road | the one pink button. A `Ticket` beside the road would offer the same lesson twice |
| days in a row: a `Badge` | header `status` | one fact, a tag, never a card |

Pictures: [390](pages/home.390.webp) [1440](pages/home.1440.webp).

Code: [home.tsx](../../../packages/grammar/src/stories/pages/offset-pop/home.tsx)

## Practice

| Region | Place | Why |
| --- | --- | --- |
| the pawn and the count | `Job` progress | how much is left, in one glance |
| what is said, the answers | `open` | a person asks, the reader answers; keys as wide as the column |
| check, then the verdict | `Job` foot | one place under the thumb for both; before a choice the button says what is missing. It stays pink, right or wrong: going on is the same command, the ground and its edge say the verdict |

Pictures: asked [390](pages/practice.390.webp) [1440](pages/practice.1440.webp), right [390](pages/practice-right.390.webp) [1440](pages/practice-right.1440.webp), wrong [390](pages/practice-wrong.390.webp) [1440](pages/practice-wrong.1440.webp).

Code: [practice.tsx](../../../packages/grammar/src/stories/pages/offset-pop/practice.tsx)

## Word order

The same screen when the answer is an order of known pieces: what has to be said stays above, and a `TokenBank` takes the place of the keys.

Pictures: asked [390](pages/word-order.390.webp) [1440](pages/word-order.1440.webp), right [390](pages/word-order-right.390.webp) [1440](pages/word-order-right.1440.webp).

Code: [order.tsx](../../../packages/grammar/src/stories/pages/offset-pop/order.tsx)

## Finish

No navigation. The stamp, the tear and the sticker follow one another within 1.8 s and the buttons answer from the first frame.

| Region | Place | Why |
| --- | --- | --- |
| the ticket, stamped, and the album | `open` | what was finished and what it earned; no points and no coins. The torn stub carries what the reader takes along (`note`); with nothing to say it is not drawn |
| the way on, the way out | `open` | the next lesson by its number; stopping today is a real answer |

Pictures: [390](pages/finish.390.webp) [1440](pages/finish.1440.webp).

Code: [finish.tsx](../../../packages/grammar/src/stories/pages/offset-pop/finish.tsx)

## Talk

A job: it has a way back and no navigation, because the reply tray needs the foot of the screen.

| Region | Place | Why |
| --- | --- | --- |
| the thread | `open` | short lines in bubbles; a comparison leaves the bubble as `Narration` |
| ready lines, or the field | footer | the thumb answers first, typing is one press away |

Pictures: [390](pages/talk.390.webp) [1440](pages/talk.1440.webp).

Code: [talk.tsx](../../../packages/grammar/src/stories/pages/offset-pop/talk.tsx)

## List

Rows, not a road, because a finished topic is opened again as often as the current one. No button: the rows are the way in.

| Region | Place | Why |
| --- | --- | --- |
| the album of topics | `open` | what is earned and what is left; at most six, more is a `Progress` |
| the topics | `open` | the mark's shape says done (stamp), now (small ticket) or locked (dashed ring), the line says what opens it |

Pictures: [390](pages/list.390.webp) [1440](pages/list.1440.webp).

Code: [list.tsx](../../../packages/grammar/src/stories/pages/offset-pop/list.tsx)

## Detail

A lesson already done, opened from its stamp on the road.

| Region | Place | Why |
| --- | --- | --- |
| the used ticket, "Học lại" | `open` | how it went, and doing it again |
| wrong answers, words | `page` | each is its own screen, named with its count |

Pictures: [390](pages/detail.390.webp) [1440](pages/detail.1440.webp).

Code: [detail.tsx](../../../packages/grammar/src/stories/pages/offset-pop/detail.tsx)

## Settings

| Region | Place | Why |
| --- | --- | --- |
| goal, voice | `setting` | a `PickRow` says the value and opens its keys in a sheet |
| reminder, account | `setting` | on or off in place; the account, with sign-out, is its own screen |

Pictures: [390](pages/settings.390.webp) [1440](pages/settings.1440.webp).

Code: [settings.tsx](../../../packages/grammar/src/stories/pages/offset-pop/settings.tsx)

## Something broken

The same road as the good day, with the pawn fallen on the stop that failed.

| Region | Place | Why |
| --- | --- | --- |
| what failed, what is safe | `open`, `urgent` | the reader fears for the work and the streak: both are answered before the button |
| "Nộp lại" | `Job` foot | the one command, where every job has it |

Pictures: [390](pages/broken.390.webp) [1440](pages/broken.1440.webp).

Code: [broken.tsx](../../../packages/grammar/src/stories/pages/offset-pop/broken.tsx)

## Form

| Region | Place | Why |
| --- | --- | --- |
| one question and "Tiếp tục" | `open` | one answer at a time; a small set is keys, never a field to type a number in |

Pictures: [390](pages/form.390.webp) [1440](pages/form.1440.webp).

Code: [form.tsx](../../../packages/grammar/src/stories/pages/offset-pop/form.tsx)

## Empty

| Region | Place | Why |
| --- | --- | --- |
| nothing yet | `open` | the subject's own icon, what will come here, one way to start |

Pictures: [390](pages/empty.390.webp) [1440](pages/empty.1440.webp).

Code: [empty.tsx](../../../packages/grammar/src/stories/pages/offset-pop/empty.tsx)
