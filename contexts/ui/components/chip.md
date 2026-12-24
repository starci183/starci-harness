# Chip, Badge, StatusDot, TagGroup

Contract: [Chip](../../grammar/contract.md#chip). Vendor: [Chip, Badge, Tag](../../grammar/heroui.md#chip). How they are drawn: [core](../../grammar/core/look.md#chip-and-status), [offset-pop](../../grammar/offset-pop/look.md#chip-and-status).

## Job
The words and the tone of a chip already say its state, so an app never adds a dot of its own before them. Different jobs share the pill shape, and a status may shrink to its dot:

| Role | Job | Interactive |
| --- | --- | --- |
| `Badge` (display chip) | say the state of the thing it stands beside, settled by authority: `state` for work, `tone` for a business status; `isDot` marks a link that stays up, `isLive` the state of a live feed | no |
| `StatusDot` | state an entity's status as a dot alone, with the words as its name | no |
| `TagGroup` | values the user entered, to remove, order, or append to | yes |
| (none) | things to say or ask in one press are never a chip: they are `border` Buttons ([button](button.md) `button.choose.role:suggest`) | no |

## Choose

Which component: [pick/state/chip.repeat](../pick/state/chip.repeat.yaml) `chip.choose.repeat` (a chip, plain words, a dot or nothing) and `chip.choose.role` (a pill the reader enters or adds). One value to choose is
`select.choose.role`, a filter over a collection `tabs.choose.role`, a thing to say or ask next `button.choose.role:suggest`: none of them is ever a chip (R353 refuses a selection on `TagGroup`).

A chip says one thing: how far this piece of work is. The picture check `CHIP` reminds: more than one chip on a row, the same word on every row, a chip that states no progress.

- Never hide a chip by greying it: when a label should not be loud it is not a chip, so the code does not call one.
- A page head carries at most one chip: the state of the thing the page is about. Its traits go to the description line.
- `Badge state` is for work that has an end: `running` is a machine at work now; a person under way over hours or days (a lesson, a milestone, a skill) is `inProgress`.
- `Badge isDot` is for a link that stays up: its label changes by itself while nobody (no user, no workflow) touches the record. An entity carries at most one (`DNA-COMMON-BADGE-DOT-ONE-PER-ENTITY`); a run of a record is a `Badge state`, not a second dot. A dotted `Badge` whose tone
  comes from a field of the record is a business status drawn wrong (review: no lint can tell the source of a tone).

Choice `chip.choose.tone`: which colour a business status takes. `Badge state` picks its own, so an app names the state and no tone.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| good | done or in good standing | `success` | judgement |
| waits | it waits on us | `warning` | judgement |
| lost | lost, failed or overdue | `danger` | judgement |
| under way | under way or booked | `neutral` | judgement |
| old | quiet or old | `muted` | judgement |

Never `accent`: on a brand whose accent is close to danger it reads as an error (ACCENT-2).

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

## Size
A badge takes no size. A `TagGroup` is a control: `sm` in dense rows, `md` beside other controls.

## States
A status with no text is a dot (`chip.choose.repeat:no-room`), and its `aria-label` is the word a reader finds in its tooltip. The words of a chip start with a capital (R322) and come from the authority that settled the state.

## Rules
SUGGESTION-BUTTONS: a suggestion or quick reply is a `Button` in a `Cluster gap="inline"`, never a chip, a `TagGroup` or a link row.
Also ACCENT-2, ACCENT-5, DISCIPLINE-1 (`budgets.badgesPerEntity`), HIERARCHY-4, CTA-1. Proof: TASTE-5, TRUTH-1, COLOR-5.
