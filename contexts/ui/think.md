# Think first

Laws refuse what is broken. None makes a page good: it can pass every check while its reader leaves without what they came for. This page is the
thinking that was missing there, in the order it pays. Nothing on it is checked.

Write each answer, one line, into `gallery/shapes/pages/<Name>/shape.yaml` before any code. The example at the end is a whole one; blocks,
layouts and overlays: PROJECT-GALLERY-11 of [gallery.md](../project/gallery.md). What you cannot write in a line is not decided yet.

## 1. Who comes, and why now

`purpose`, one sentence: who opens this, what is in their hands (a phone on a bus, a waiting customer), what they want, how often, and what they
do next. A sentence that needs "and they also" is two pages. An overview is one page with one question: what needs me?

`questions`: what they arrive with, in their words. "Can I still cancel?", never "Cancellation policy". Bring the facts: the operations that
exist, the states they return, real names and amounts.

*Why first: every choice below is a bet on this sentence. Without it you draw the request, and the request is not the reader.*

## 2. Cut by question, not by noun

A request is a list of nouns, in the order somebody thought of them. Ask of each which of the reader's questions it answers.

- **Two nouns, one question: one part.** An address and its map belong together.
- **A noun without a question: not on the page**, however good its data (`place: omitted`).
- **A question without a noun: the part the request forgot.** Often: what does it cost, what happens next, can I undo it, what stands here on the
  first day?

*Why: nouns are how we store things, questions are how they are read. Most dull pages are a database with titles.*

## 3. What leads, what folds, what leaves

- **Leads.** The reader looks for three seconds and goes. What must they have got? One thing, and it changes with the state: the failure when
  something failed, one calm line when all is well, a way to begin on the first day. A state with other parts is another of the `shapes`;
  each `leads` with one part.
- **Folds.** What supports the same question and is wanted now and then. Its closed row already answers.
- **Leaves.** Who would miss it, and how often? Another job, another reader or another cost is another page.

A part's `place` says which: `frame` (title, status, commands), `open`, `setting` or `accordion` (a closed row with its `answer`), `dialog`,
`drawer`, `page` (with `to`), `omitted`.

*Why: everything open charges every reader on every visit. Taking away is what makes the rest louder.*

Now open the app's own `contexts/grammars/<family>/layout.md`: its top (how much one screen holds, which model page is nearest your job), then
only that model page. Copy its frame, never its questions.

## 4. What draws each part

**A component is a promise**, made before a word is read. A card promises one object to take in hand. A chip: this one is different. A closed
fold: you may skip me. A closed picker: there are more than I can show. Choose the one whose promise is true here. A false promise is a small lie
no lint can see.

**Count before choosing.** How many are there, today and in a year? How long are the words? Most wrong components are right for another number.

**What has a face shows it.** People, products and pictures are known by sight before a name is read. What has none gets no made-up sign.

Then read `pick.md`, in the same folder, whole: every choice, one line each. For each part you draw, open the choice that asks your question,
read all its rows, and write `component`, `pick` (`<id>:<row>`, several where needed) and, where another was near, `not`: what the reader would
have lost with it. No row fits, or your eye disagrees? Choose the promise the reader needs and say so in `pick`: rows suggest.

A component named in the request is what the asker hopes for. Where its promise is false, say so and offer the other.

## 5. Look at the whole

Parts chosen well one by one still make a pile. Ask before the code and again on the picture:

- Blur your eyes: is the part that `leads` still there?
- What is told twice? Has one kind of thing one look, and one reason one notice?
- In a list, is what tells the rows apart the loudest thing in them?
- Read only the headings and buttons aloud. Do they tell the story, without a quiet sentence under each?
- Take away a box, a line, an icon, a sentence. Did the reader lose anything? Go on until they do.
- Lay the phone beside the desk. What did it lose, and what lies under the thumb?
- Cover the words. Could this be any page? Find what only this content has (a face, a route) and let it be seen.
- Point at the best thing here. Is it the content, or something put around it? Then at the part you hope nobody looks at, and go back to it.

*Why no recipe: beauty is yours to see. A page where you cannot point at it is not finished.*

## 6. Write the why

A `why` names a fact about the reader or the content: "staff read it aloud on the phone". "The rule says so" is no reason. A decision that
travels without its reason goes wrong: "lists are tables here" was right where prices are compared, and made a team of five read like a ledger.
Find what it was for. Where your case differs, do otherwise, and keep the way you left under `considered`.

## One request, twice

"A page for a branch's opening hours: the week, the special days, the notice to customers, and who changed it."

**Cut by its nouns** it is four parts, all `open`, each "because the request asks for it". It passes every check: four equal boxes, seven rows to
learn one thing. **Cut by its reader:**

```yaml
schema: 2
kind: page
title: Opening hours
area: branch
source: apps/web/src/app/branch/hours
at: /branch/hours
purpose: The branch manager, phone in hand between two customers, twice a month when a holiday is near
questions: ["Are we open now, and until when?", "Is the next holiday right?"]
parts:
  now:
    title: Open until 21:00
    place: open
    component: Section
    pick: data-views.choose.view:figures
    why: On most visits the only question
  holiday:
    title: 1 January has no hours yet
    place: open
    urgent: true
    actions: [Set the hours]
    component: Section
    pick: list-table.choose.role:list
    not: { Alert: "nothing broke, one thing waits for an answer" }
    why: Customers would find a closed door. Their notice is written with the hours
  week:
    title: Every week
    place: setting
    answer: Weekdays 8 to 21, weekend 9 to 22
    component: Section
    pick: list-table.choose.role:list
    why: Seven days in two patterns are two lines
  history: { title: Who changed it, place: omitted, why: Nobody comes for it }
shapes:
  quiet: { title: All set, has: [now, week], leads: now, loading: true }
  holiday-near: { title: A day has no hours, has: [now, holiday, week], leads: holiday }
considered:
  - { option: A table of seven days, chosen: false, why: Nobody compares days }
review: null
```

The same data: two nouns became one part, a question nobody typed came first, seven rows became two lines, one thing left.
