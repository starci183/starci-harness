# Chip, Badge, StatusDot, TagGroup

Contract: [Chip](../../grammar/contract.md#chip). Vendor: [Chip, Badge, Tag](../../grammar/heroui.md#chip).

## Job
The words and the tone of a chip already say its state (owner 2026-12-22), so an app never adds a dot of its own before them. `isDot` marks the state as live; whether the family draws
a dot for it is the family's ([core](../../grammar/core/look.md#chip-and-status), [offset-pop](../../grammar/offset-pop/look.md#chip-and-status)). A dot stands alone, as `StatusDot`, where there is no room for words.

Different jobs share the pill shape, and a status may shrink to its dot:

| Role | Job | Interactive |
| --- | --- | --- |
| `Badge` (display chip) | label an outcome authority settled, next to the thing it qualifies; `isDot` marks the state of something that runs, `isLive` makes it the state of a live feed in a polite live region | no |
| `StatusDot` | state an entity's status as a dot alone, with the words as its name | no |
| `TagGroup` | values the user entered, to remove, order, or append to (`onAdd` + `addLabel` renders the trailing dashed add control; it has no selection) | yes |
| (none) | things to say or ask in one press are never a chip: they are neutral `sm` Buttons ([button](button.md) `button.choose.role:suggest`) | no |

## Choose

Choice `chip.choose.role`: what carries the label or the pick. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| value | one value is chosen in a form or a toolbar | never a chip: a dropdown `Select` (`select.choose.role:select`), `RadioGroup` only when each option needs a sentence | judgement |
| filter | peer values filter a collection that stays in place | `Tabs kind="filter"`: compact underline tabs under the list pane's search field, one selected, a `count` per tab when the app has it (R353 refuses a selection on `TagGroup`) | judgement |
| suggest | the user is offered a few things to say or ask next (quick replies in a chat, suggested questions in the assistant drawer, shortcuts in an empty state) | never a chip: a `Cluster gap="inline"` (with a `label`) of border `Button`s ([button](button.md) `button.choose.role:suggest`); `TagGroup`, `Badge`, a HeroUI `Chip` and a row of `Link`s are never suggestions |
| entered | values the user entered, to remove or order, or the active values of a filter toolbar | `TagGroup` tags with their remove action, `onClearAll` and `clearAllLabel` for a "Clear all" at the row's end, and `onReorder` when order matters | `DNA-COMMON-TAG-REMOVE`, `DNA-COMMON-TAG-REORDER-KEYS` |
| dot | a status with no room or need for words beside it (a row marker, presence, a live process) | `StatusDot`, named by `aria-label`; never a `Badge` without text | `DNA-COMMON-DOT-NAMED` |
| live status | the label changes by itself while nobody (no user, no workflow) touches the record: the live state of a system process that runs (an agent, a connection, a workflow run or job, a sync, presence: "Running", "Paused", "Error", "Online") | `Badge tone isDot`: `isDot` says the process is live, the tone says how it is; a record with a running workflow shows the run as its own dotted badge only when the record carries no other dotted badge, otherwise beside the record, never a second dot on it | `DNA-COMMON-BADGE-DOT-ONE-PER-ENTITY`; candidate: toned labels per entity at most `budgets.badgesPerEntity` |
| result | a label that changes only when a person or a workflow changes the record: its business status (a shop's stock "In stock", "Low", "Out"; an order "Awaiting payment", "Delivered", "Cancelled"; a table "Free", "In use", "Booked"), a settled result ("Passed", "Half", "None yet") or a qualifier (a mode "Do", "Read"; a default "Default for receiving") | `Badge tone` without `isDot`, the tone read from the status or the result; no new variant and no size prop. A removable active filter value is a `TagGroup` tag, never a dotted badge. A dot with no words is the `dot` row | review: a dotted `Badge` whose tone is mapped from a field of the record is a business status (no lint, the tone source is not statically told apart from a process state); `DNA-COMMON-BADGE-DOT-ONE-PER-ENTITY` |
| business status, its tone | which colour the status takes | done or in good standing: `success`; waits on us: `warning`; lost, failed or overdue: `danger`; under way, booked, or merely a kind: `neutral`; quiet or old: `muted`. Never `accent`: on a brand whose accent is close to danger it reads as an error | judgement |
| category | a category or peer marker | plain `Text`, or a `neutral` or `muted` `Badge`; never a status tone | candidate: a status tone appears only on a fixture-declared reported state |
| fact | a plain fact (version, region, owner, count) | plain `Text`, never a badge; a state said in words with no chip ("Đang bật") is `Text tone="success"` (or `warning`, `danger`) | judgement |
| add | one more item can be added to a set of chips or items the reader sees (a door's ways to start, a start's automatic triggers) | `TagGroup` with `onAdd` and `addLabel` (renders the dashed trailing add control at the single `40px` control size, `DNA-COMMON-ONE-CONTROL-SIZE`); never a `Badge`, a plain tag or a border `Button` with a typed "+" | judgement |

Choice `chip.choose.repeat`: which label is a chip, above all where it repeats (a table column, a list, a board, a page head). A chip says one thing: how
far this piece of work is (owner 2026-12-23: fewer chips, each with its meaning; running and done stay chips). The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| already said | the chosen filter, the step bar or the group's heading says the same word for every row | no chip: the place says what the reader still lacks (the reason, the time) | the picture check `CHIP` |
| progress | the work's own state, different from row to row: running, waiting, done, failed, paused | `Badge state` (or `badges: [{ state, label }]`): the state's glyph, turning while it runs, its words and its colour. `running` is a machine at work now and turns; a person under way over hours or days (a lesson, a milestone, a skill) is `inProgress`, still | one chip on a row, the picture check `CHIP` |
| as normal | nothing happened and nobody has to look: the newest version, verified, on, connected, valid for months | nothing, or a word in the supporting line; only the exception speaks (`Badge tone="warning"` "Có bản mới") | judgement |
| a trait | what the thing is, not how far it is: a kind, a level, a version, an owner, a channel, a plan, a source, a count, a date | plain `Text` in the supporting line; never a chip, never a colour | the picture check `CHIP` |

- Never hide a chip by greying it: when a label should not be loud it is not a chip, so the code does not call one. Every chip that is drawn keeps its full colour.
- "Not started" is the absence of a state: muted `Text`, not a chip.
- A page head carries at most one chip: the state of the thing the page is about. Its traits go to the description line.
- Marketing on a card ("Phổ biến" on one plan of three) is one label on one card and stays.

Choice `chip.choose.dot`: how a `StatusDot` draws its state.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| echo | the state is live now (running, recording, online) | `echo` | judgement |
| static | any settled state | `static` | judgement |

Choice `chip.choose.connection`: the state of a live feed. It is the feed's own, never a server fact the page invents.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| receiving | events arrive | `Badge isDot isLive tone="success"` | judgement |
| dropped, retrying | the link broke and a retry runs | `Badge isDot isLive tone="warning"`; hide figures that are no longer true (a time remaining) | judgement |
| down | no retry runs | `Badge isDot tone="danger"` (no `isLive`: nothing is arriving) with the action that restores it beside it | judgement |

## Variants
Tone and emphasis are two axes in the contract. Tone comes from the authority-reported state (ACCENT-5): neutral
by default, a status tone only for a real state, never accent for identity. A tag is a control with a visible border and
no selection. A selected filter spends accent, a view switch does not ([tabs](tabs.md)).

## Size
A chip keeps the vendor's padding ([vendor](../../grammar/heroui.md) Chip). A badge is below the ramp, sized to the text line it annotates; a `Badge isDot` takes the Chip `sm` step. A tag is a control: `sm` in dense rows,
`md` beside `md` controls, and its target meets the floor ([../scale.md](../scale.md)).

## States
A run's states take one tone each (the owner's run-state table, 2026-11-30): running `info`, waiting for the reader `warning`, the agent asking the reader `pink` (the tone's own soft pair, the `ask` subject tile's), done `success`, error `danger`, pending, expired and stopped `neutral`. A badge has no hover or press. A badge, which carries its tone tint, takes the tone's soft foreground on it, and a status glyph with no tint behind it takes the tone itself (presentation "Tone"). Where the family draws the dot of a `Badge isDot`, it is the SAME colour as its words (owner 2026-12-02): the chip's soft foreground (hue-800, the soft tone rule) in every tone, never a brighter dot stop beside darker words; Grammar paints it from the chip's own foreground, so an app never colours it. A status with no text is a dot (the `dot` row above), which
shows its name in a tooltip on hover and focus; its echo stops under reduced motion.

## Owner split
- **Grammar owns:** tone x emphasis paint, the dot and its echo, sizes, selection treatment, remove action, reorder
  keys and announcement.
- **Knowledge decides:** badge vs status dot vs text vs tag; which state earns a tone; how many badges an entity
  carries.
- **App author decides:** the state (from authority), the words (a chip label starts uppercase, R322), the dot's
  accessible name, the filter items.

## Rules
SUGGESTION-BUTTONS: a suggestion or quick reply is a neutral `Button` in a `Cluster gap="inline"`, never a chip, a `TagGroup` or a link row.
Also ACCENT-2, ACCENT-5, DISCIPLINE-1 (`budgets.badgesPerEntity`), HIERARCHY-4, CTA-1. Proof: TASTE-5, TRUTH-1,
COLOR-5.
