# Chip, Badge, StatusDot, TagGroup

Contract: [Chip](../../grammar/contract.md#chip). Vendor: [Chip, Badge, Tag](../../grammar/heroui.md#chip).

## Job
The words and the tone of a chip already say its state, so an app never adds a dot of its own before them. `isDot` marks the state as live; whether the family draws
a dot for it is the family's ([core](../../grammar/core/look.md#chip-and-status), [offset-pop](../../grammar/offset-pop/look.md#chip-and-status)). A dot stands alone, as `StatusDot`, where there is no room for words.

Different jobs share the pill shape, and a status may shrink to its dot:

| Role | Job | Interactive |
| --- | --- | --- |
| `Badge` (display chip) | say the state of the thing it stands beside, settled by authority: `state` for work, `tone` for a business status; `isDot` marks a link that stays up, `isLive` makes it the state of a live feed in a polite live region | no |
| `StatusDot` | state an entity's status as a dot alone, with the words as its name | no |
| `TagGroup` | values the user entered, to remove, order, or append to (`onAdd` + `addLabel` renders the trailing dashed add control; it has no selection) | yes |
| (none) | things to say or ask in one press are never a chip: they are `border` Buttons ([button](button.md) `button.choose.role:suggest`) | no |

## Choose

Which component: [pick/state/chip.repeat](../pick/state/chip.repeat.yaml) `chip.choose.repeat` (a chip, plain words, a dot or nothing) and `chip.choose.role` (a pill the reader enters or adds). One value to choose is
`select.choose.role`, a filter over a collection `tabs.choose.role`, a thing to say or ask next `button.choose.role:suggest`: none of them is ever a chip (R353 refuses a selection on `TagGroup`).

A chip says one thing: how far this piece of work is (fewer chips, each with its meaning; running and done stay chips). The picture check `CHIP` reminds: more than one chip on a row,
the same word on every row, a chip that states no progress.

- Never hide a chip by greying it: when a label should not be loud it is not a chip, so the code does not call one. Every chip that is drawn keeps its full colour.
- "Not started" is the absence of a state: muted `Text`, not a chip.
- A page head carries at most one chip: the state of the thing the page is about. Its traits go to the description line.
- Marketing on a card ("Phổ biến" on one plan of three) is one label on one card and stays.
- A state said in words with no chip ("Đang bật") is `Text tone="success"` (or `warning`, `danger`).
- `Badge state` is for work that has an end: `running` is a machine at work now and turns; a person under way over hours or days (a lesson, a milestone, a skill) is `inProgress`, still.
- `Badge isDot` is for a link that stays up: its label changes by itself while nobody (no user, no workflow) touches the record. An entity carries at most one dotted badge
  (`DNA-COMMON-BADGE-DOT-ONE-PER-ENTITY`); a run of a record is a `Badge state`, not a second dot. A dotted `Badge` whose tone comes from a field of the record is a business status drawn wrong (review: no lint can tell the source of a tone).
- A business status takes no new variant and no size prop.

Choice `chip.choose.tone`: which colour a business status takes (`Badge state` picks its own).

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| good | done or in good standing | `success` | judgement |
| waits | it waits on us | `warning` | judgement |
| lost | lost, failed or overdue | `danger` | judgement |
| under way | under way or booked | `neutral` | judgement |
| old | quiet or old | `muted` | judgement |

Never `accent`: on a brand whose accent is close to danger it reads as an error.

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
no selection. A selected filter spends accent, a view switch does not ([tabs](tabs.md)). `TagGroup` removes by a control in each tag, moves tags by keys as well as by dragging
(`onReorder`), and its add control is the dashed one at the single `40px` size (lint `starci-grammar/one-control-size`).

## Size
A chip stands inline 8 from what it annotates. A chip keeps the vendor's padding ([vendor](../../grammar/heroui.md) Chip). A badge is below the ramp, sized to the text line it annotates; a `Badge isDot` takes the Chip `sm` step. A tag is a control: `sm` in dense rows,
`md` beside `md` controls, and its target meets the floor ([../scale.md](../scale.md)).

## States
A run's states take one tone each (the run-state table): running `info`, waiting for the reader `warning`, the agent asking the reader `pink` (the tone's own soft pair, the `ask` subject tile's), done `success`, error `danger`, pending, expired and stopped `neutral`. A badge has no hover or press. A badge, which carries its tone tint, takes the tone's soft foreground on it, and a status glyph with no tint behind it takes the tone itself (presentation "Tone"). Where the family draws the dot of a `Badge isDot`, it is the SAME colour as its words: the chip's soft foreground (hue-800, the soft tone rule) in every tone, never a brighter dot stop beside darker words; Grammar paints it from the chip's own foreground, so an app never colours it. A status with no text is a dot (`chip.choose.repeat:no room`), which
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
