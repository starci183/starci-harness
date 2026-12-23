# offset-pop

`offset-pop` is the cartoon grammar for learning, play and shopping on a phone: one white ground, objects with weight (an ink outline and a
hard edge under them), one pink for the decision, and motion that answers the finger. It is **another way of seeing, not Core repainted**
(owner, 2026-12-22: "đổi cách nhìn nhé, đổi cả bố cục nếu cần. 1 component có thể nằm ở core nhma k ở offset và ngược lại"): it arranges, sizes
and moves its own way inside its scope, it has components Core does not have, and it does not have some of Core's. What it never changes is the
vendor's behaviour underneath: role, keyboard, focus order and names (`parity: custom`).

Owners: values `@starci/grammar src/offset-pop/dna.ts` (`OFFSET_POP_DNA`: the contract shape plus the `offset`
group), the default palette as HeroUI tokens `src/offset-pop/theme.css` (optional), bindings `src/offset-pop/styles.css`, component paint `src/offset-pop/components-{forms,overlays,navigation,content}.css` and, over them, the `toon-*.css` sheets,
root `OffsetPopGrammarRoot`. The laws `offset-pop` keeps beyond the common
ones, with their measurements, are [contract.yaml](../contract.yaml) `mustKeep.offset-pop` (`DNA-OFFSET-POP-*`);
this file says why.

## The cartoon laws

The owner approved these on 2026-12-22. Each can be checked on the picture or in the code; colour removed, every one still reads.

- **TOON-1 Three materials.** What is pressed stands up on a wall; what is filled in is carved into the ground; what is only read is flat.
  A Badge never has a wall, a button is never carved. The wall's height is the rank: the one main button highest, small keys lowest.
- **TOON-2 One shape, one job.** A ticket is something to enter, a sticker something earned, a speech bubble an answer, a tilted panel a
  question, a tabbed sheet more to see, a dashed outline what does not exist yet. A list row, a notice, an empty and a failed state have no box.
- **TOON-3 One star at a time.** On a screen one thing moves by itself, and only because the reader just did something or work is really
  running. Two beats follow one another, never overlap. Opening a screen moves nothing.
- **TOON-4 One vocabulary of motion**: `squash`, `hop`, `stamp`, `wobble` (`src/offset-pop/motion.css`), with the durations `--offset-pop-fast`, `-beat`
  and `-act`. The answer to a press comes within 140 ms, the next button stands still within 500 ms, a finish lasts at most 1.8 s, and nothing
  waits for a motion to end. Only `running` and an unmeasured progress loop.
- **TOON-5 Reduced motion shows the last frame at once**, and no fact lives in the motion alone.
- **TOON-6 Words stand straight.** A question, code or an explanation never turns, stretches or bounces; only objects do. The one exception is
  the word on a stamp, which is also said elsewhere.
- **TOON-7 One character.** The family has one drawn figure, the pawn of `Journey`. No smiling faces on keys, cards or notices. In a view about
  money (`tone="plain"`) the pawn only stands: it does not run, sleep or fall.
- **TOON-8 No points and no coins.** What the reader earned is the measure of the progress itself.
- **TOON-9 A place or a job.** A place (the path, review, me) carries the bottom navigation; a job (a question, its result, a finish) has only a
  way out and one main button at the bottom, under the thumb. This overrules O-4 for a phone.

## Only here, and not here

| Core has | Offset Pop has instead | Why |
| --- | --- | --- |
| `Stepper` | `Journey` (`kind="road"` or `"strip"`) | on a phone the reader asks where I am and what I do now, not for a row of circles |
| `Select`, `ComboBox` | `PickRow` | a small popover hides the choices; keys as wide as the column show them |
| `Slider` | `NumberField`, or keys with ready levels | the thumb covers the handle |
| `MessageBubble` | `SpeechBubble`, `SpeakerTag`, `Narration` | the tail and the shape say who speaks and how; long words leave the bubble |
| `AiChatThread`, `CardKeyboard` | `SpeechBubble` and `ReplyTray`, steps as a `Journey` | the answers stand under the thumb |

Only in Offset Pop: `Journey`, `PickRow`, `TokenBank`, `CheckBar`, `Ticket`, `StickerAlbum`, `FinishScreen`, `SpeechBubble`, `SpeakerTag`, `Narration`, `ReplyTray`.
A name of the left column does not type-check from `@starci/grammar/offset-pop`: `src/offset-pop/absent.ts` names what to use.

## Situations only here

The situations and needs whose answer is a component of this family. Every other one is in [situations](../../ui/situations.md) and [components](../../ui/components/README.md#choosing-a-role).

| Situation | Use | Spacing | Story | Refused by | Choose |
|---|---|---|---|---|---|
| Something the reader goes into (the current lesson, a round, a booking), Offset Pop | `Ticket` | the column's width; one unused ticket on a screen | `offset-pop-ticket--ready` | type: `action` required; no export outside Offset Pop | [offset-pop-objects](components/objects.md) `offset-pop-objects.choose.shape:enter` |
| What one short chapter has earned, Offset Pop | `StickerAlbum` | six places share the width, caption inline 8 under them | `offset-pop-stickeralbum--some` | development error above six | [offset-pop-objects](components/objects.md) `offset-pop-objects.choose.shape:earned` |
| A lesson has just ended, Offset Pop | `FinishScreen` | parts a section apart (24), the buttons at the bottom | `offset-pop-finishscreen--with-sticker` | type: `ticket` and `primaryAction` required | [offset-pop-objects](components/objects.md) `offset-pop-objects.choose.shape:finish` |
| Offset Pop: one value of a setting with a few choices | `PickRow` (the row shows the value; the choices open as keys in a bottom sheet) | row block 8, sheet keys 12 | `offset-pop-pickrow--states` | type: `Select` and `ComboBox` are `NotInOffsetPop` | [offset-pop-keys](components/keys.md) `offset-pop-keys.choose.role:setting` |
| Offset Pop: put known pieces in order (code lines, words) | `TokenBank` | blocks 12 by 8 | `offset-pop-tokenbank--states` | type: ids in `value` | [offset-pop-keys](components/keys.md) `offset-pop-keys.choose.role:order` |
| Offset Pop: the one action and the verdict of a question screen | `CheckBar` | bar inset 12, verdict to button 8 | `offset-pop-checkbar--states` | type: `status` | [offset-pop-keys](components/keys.md) `offset-pop-keys.choose.role:question` |
| Where am I and what do I do now, on an Offset Pop screen (an order, a sign-up, an assistant's steps, a learning path) | `Journey` (`kind="road"`; `kind="strip"` in a card or above a form; `tone="plain"` for money) | row 12 | `offset-pop-journey--road` | type: `Stepper` does not type-check from `@starci/grammar/offset-pop` | [journey](components/journey.md) `journey.choose.role` |
| Chat in Offset Pop | `ChatFrame` holding `SpeechBubble`s, a `SpeakerTag` under each run, `Narration` for long content, `ReplyTray` in the footer | one sender identity 4, a sender change row 12 | `offset-pop-replytray--chat` | type: `MessageBubble` is not exported by Offset Pop | [speech](components/speech.md) `speech.choose.form` |

| The need | Page |
| --- | --- |
| answer a phone screen of Offset Pop: pick from a sheet, order blocks, check | [offset-pop-keys](components/keys.md) |
| enter something, show what was earned, end a lesson in Offset Pop | [offset-pop-objects](components/objects.md) |
| say who speaks and how in an Offset Pop chat, and answer with the thumb | [speech](components/speech.md) |
| say where the reader is in a flow of stops, on an Offset Pop screen | [journey](components/journey.md) |

## Material and why

How each of these is drawn, kind by kind, is [look.md](look.md).

- **The sticker (O-1).** What is pressed or earned wears an ink outline and an unblurred ink copy of itself displaced
  down and right. Without the outline the shadow is a floating block, without the shadow it is a line drawing. A surface never stands inside another.
  This departs from the universal reading that border and shadow are alternatives, deliberately.
- **Press travels into the shadow.** A pressed object slides by the offset and its shadow collapses, as if pushed
  flat. No meaning rides on it, and reduced motion removes the travel.
- **One pink, as a fill and a ring (O-2).** Pink fills the decision a view asks for, a checked or current state
  inside a control, a real measurement, and the focus ring. Pink is never text: as text it fails contrast on the
  white ground, so every accent word reads the deeper `--accent-soft-foreground`. The label on pink is ink, because white on this pink
  fails AA and ink passes; the same holds for the critical red. Because one hue marks action, selection, current
  and focus, each keeps a second, non-colour carrier: a wall on the action, a ring for focus, a key that lies down or a stamp
  for selection, an underline or an outlined pill for current.
- **Outcomes are palette fills with ink text.** Mint, yellow, critical red and blush carry success, warning,
  danger and information wherever a tone is filled; ink stays the text on all of them, in both themes. Neutral is
  never painted.
- **Shadow geometry is one group (O-3).** Offset, outline width and inks are the DNA `offset` group; the press
  vector and every smaller shadow derive from it, and a narrow viewport shrinks the offset and the surface radius
  through the same tokens, never through literals.
- **Real dark.** One plum ground, cream ink for outlines and text, a near-black shadow ink so the offset still
  reads, a lighter `--accent-soft-foreground`. Forced colours turn pink into Highlight.
- **Voice in type.** The display heading is heavy and tight, because a cartoon speaks in heavy lettering.

## How offset-pop fills the contract

Which renderer fills each role, and where its look is written. A role not named here is Common's, unchanged.

| Role | offset-pop |
|---|---|
| Card | `SurfaceCard`, for an object to read ([look](look.md#card)); something to enter is a `Ticket` ([objects](components/objects.md)) |
| Button | `Button` and `IconButton` as keys ([look](look.md#button)) |
| Switch, Checkbox, CheckboxGroup, RadioGroup, ChoiceCard, GradedChoice | Common's, as a lever, a stamp and latch keys ([look](look.md#choice)) |
| Tabs | Common's ([look](look.md#tabs-and-navigation)) |
| Chip | `Badge` as a tag ([look](look.md#chip-and-status)) |
| Input, Textarea, SearchField, NumberField, CopyField | Common's ([look](look.md#field)) |
| Select | Not exported (`PickRow`, [keys](components/keys.md)) |
| Dialog, Menu | Common's ([look](look.md#layers)) |
| List, ListRow | Common's rows, the state drawn by the mark ([look](look.md#list-and-table)) |
| Alert, EmptyState | Common's, without a box ([look](look.md#notice)) |
| Skeleton, Progress, Timeline | Common's ([look](look.md#progress)) |
| Avatar | Common's initials and agent badge ([look](look.md#marks-and-media)); `IconTile` reads `MarkerContext` (`data-grammar-in-marker`) in `Stepper` markers (drops its own plate) and `StateMark` (wears the filled success sticker) in `IconTile`'s own family section |
| Shell | The contract shell ([look](look.md#tabs-and-navigation)); on a phone a place carries `BottomNav` and a job does not (TOON-9, which overrules O-4) |
| Page header | Common's band; page tabs stand on its rule ([look](look.md#tabs-and-navigation)) |
| Page | Common's frame around the offset-pop band; the body's rhythm and gutter are Common's |
| Diagram | Common's frame; Mermaid takes the family's tokens, so nodes are the secondary surface with the ink border |
| Stepper | Not exported (`Journey`, [journey](components/journey.md)); `Wizard` still composes it ([look](look.md#progress)) |
| Speech (only here) | `SpeechBubble`, `SpeakerTag`, `Narration`, `ReplyTray` ([speech](components/speech.md)) |
| Chat frame and its parts | Common's ([look](look.md#conversation)) |
| Card keyboard | Not exported (`ReplyTray`). Where Common composes it, it keeps Common's keyboard with the family's 2px ink seam (`--grammar-seam-width`) between rows and keys |

## Departures

| Universal reading | offset-pop | Status |
|---|---|---|
| Border and shadow are alternatives | Both | decided O-1; family evidence in `src/offset-pop/conformance.ts` |
| Selection, destination, command and focus are distinguishable | One pink, distinguished by geometry and state | decided O-2; check every screen where focus, selection and the commit meet with colour removed |

Arrangement, size and motion are its own (TOON-1 to TOON-9). It adds no hue.

## What an app must not add

No app border, blur shadow, gradient or second accent on a grammar renderer, and no per-screen palette: the
outline, the offset and the one pink are the grammar, and an extra layer breaks its dark and forced-colours
mappings. An app adapts the palette only by setting HeroUI's tokens in its own CSS.

## Lint

`@starci/eslint-grammar-offset-pop` (`offsetPopGrammarConfig`) extends [Common's lint](../common.md#lint) (`@starci/eslint-grammar-common`) with the `offset-pop` family selected and adds no rule;
it depends on Common directly, not on the core grammar's package.
`offset-pop` needs no API rule of its own: its decisions are paint, owned by its sheets.
