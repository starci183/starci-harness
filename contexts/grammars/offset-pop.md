# offset-pop

`offset-pop` is the cartoon grammar for learning, play and shopping on a phone: one white ground, objects with weight (an ink outline and a
hard edge under them), one pink for the decision, and motion that answers the finger. It is **another way of seeing, not Core repainted**
(owner, 2026-12-22: "đổi cách nhìn nhé, đổi cả bố cục nếu cần. 1 component có thể nằm ở core nhma k ở offset và ngược lại"): it arranges, sizes
and moves its own way inside its scope, it has components Core does not have, and it does not have some of Core's. What it never changes is the
vendor's behaviour underneath: role, keyboard, focus order and names (`parity: custom`).

Owners: values `@starci/grammar src/offset-pop/dna.ts` (`OFFSET_POP_DNA`: the contract shape plus the `offset`
group), the default palette as HeroUI tokens `src/offset-pop/theme.css` (optional), bindings `src/offset-pop/styles.css`, component paint `src/offset-pop/components-{forms,overlays,navigation}.css` and, over them, the `toon-*.css` sheets,
root `OffsetPopGrammarRoot`. The laws `offset-pop` keeps beyond the common
ones, with their measurements, are [contract.yaml](contract.yaml) `mustKeep.offset-pop` (`DNA-OFFSET-POP-*`);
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

## Material and why

- **The sticker (O-1).** What is pressed or earned wears a 2px ink outline and an unblurred ink copy of itself displaced
  down and right. Without the outline the shadow is a floating block, without the shadow it is a line drawing. What is only
  read is flat (TOON-1): a `SurfaceCard` has the outline and no shadow. A surface never stands inside another.
  This departs from the universal reading that border and shadow are alternatives, deliberately.
- **Press travels into the shadow.** A pressed object slides by the offset and its shadow collapses, as if pushed
  flat. No meaning rides on it, and reduced motion removes the travel.
- **One pink, as a fill and a ring (O-2).** Pink fills the decision a view asks for, a checked or current state
  inside a control, a real measurement, and the focus ring. Pink is never text: as text it fails contrast on the
  white ground, so every accent word reads the deeper `--accent-soft-foreground`. The label on pink is ink, because white on this pink
  fails AA and ink passes; the same holds for the critical red. Because one hue marks action, selection, current
  and focus, each keeps a second, non-colour carrier: a fill on the action, an outline for focus, a leading edge
  for selection, an underline or raised pill for current.
- **Outcomes are palette fills with ink text.** Mint, yellow, critical red and blush carry success, warning,
  danger and information wherever a tone is filled; ink stays the text on all of them, in both themes. Neutral is
  never painted.
- **Shadow geometry is one group (O-3).** Offset, outline width and inks are the DNA `offset` group; the press
  vector and every smaller shadow derive from it, and a narrow viewport shrinks the offset and the surface radius
  through the same tokens, never through literals.
- **Real dark.** One plum ground (the canvas is the surface, as in light), cream ink for outlines and text, a near-black shadow ink so the offset still
  reads, a lighter `--accent-soft-foreground`. Forced colours drop every shadow, keep the outline and turn pink into Highlight.
- **Voice in type.** The display heading is heavy and tight; sizes and ranks stay Common's.

## How offset-pop fills the contract

| Role | offset-pop |
|---|---|
| Card | A calm object: ink outline, no shadow, no ticket holes; one that is pressed as a whole keeps a low wall; a featured one keeps its pink offset. Something to enter is a `Ticket` instead |
| Button | A key on a wall: the face over a hard edge straight down, the height its rank (main 8, others 6); pressed it goes down into the wall and springs back, the command already run; `primary` is the one pink key, `danger` stands on a striped wall, `link` is flat; disabled is a flat dashed socket, pending is held half way with three little squares. IconButton is the round key; `isActive` lies down, yellow |
| Switch | A single setting (`toggle`) is a lever with a tick or a ring on the knob; in a settings list (`kind="compact"`, or inside a row) it is small and flat |
| Checkbox, CheckboxGroup | Carved square; checked is a pink star stamp with the tick |
| RadioGroup, ChoiceCard, GradedChoice | Latch keys with A, B, C: the whole key is pressed, the chosen one lies down; right is a star stamp with a tick, wrong a yellow torn key, struck through, with a cross; the named answer is dashed |
| Tabs | Underline in pink with the current label in `--accent-soft-foreground` |
| Chip | Badge is a flat hanging tag with a hole, never a wall; `muted` is dashed |
| Input | Carved: an ink box with a hard shade inside its top edge; focus is the focus ring and a pink bar that grows; invalid is a torn bottom edge, an icon and the sentence that fixes it; Textarea and SearchField alike. NumberField is two round keys and a carved window that can still be typed into |
| Select | As Input; options as List rows |
| CopyField | As a read-only field: the ink-outlined box dashed on the secondary surface; focus on the value is the hard offset shadow; the in-field action as Input's |
| Dialog | A question is a tilted ink panel, the words straight (`Dialog`, `AlertDialog`; not `size="full"`); a bottom drawer is a sheet whose grab handle is an index tab; side and top drawers and popovers keep the outline and offset; the modal backdrop is a blush tint (O-11) |
| Menu | Outlined popover at the control radius; item states as List rows |
| List | Hover is a yellow wash, keyboard focus a pink ring on the row edge, selected a soft pink pocket with a pink leading edge and `--accent-soft-foreground` label (O-9); static rows have no hover and a 2px ink seam |
| Alert | No box: a tape across and words on the ground; cautionary wears hazard stripes, negative a torn edge, the others a dashed line and a ringed mark. A toast is a speech bubble at the foot with a tail (not anchored to its cause) |
| EmptyState | No box: the icon in a dashed ring; a failed read has no ring and wobbles once; the 404 wears the family's broken road sign in place of the app's picture |
| Skeleton | The dashed outline of the thing to come, no shimmer on boxes; lines of words stay soft bars |
| ListRow | A done row wears a stamp, the current one (`edgeTone="accent"`, no leading) a small ticket, a locked one (`unavailable`, no leading) a dashed lock ring |
| Avatar | Common initials and agent badge, inherited unchanged; `IconTile` reads `MarkerContext` (`data-grammar-in-marker`) in `Stepper` markers (drops its own plate) and `StateMark` (wears the filled success sticker with 2px ink outline) in `IconTile`'s own family section |
| Shell | The contract shell: bar, sidebar and left drawer as stickers; no bottom dock (O-4) |
| Page header | A surface band closed by the TopBar's ink rule at the outline width, a heavy heading; page tabs stand on the rule with the pink underline over it |
| Page | Common's frame around the offset-pop band; the body's rhythm and gutter are Common's |
| Diagram | Common's frame; Mermaid takes the family's tokens, so nodes are the secondary surface with the ink border |
| Stepper | Not exported (Journey). Where `Wizard` draws it, the markers are ink-ringed discs and the bar is one ink tube per step, dashed ahead; a numbered `IconTile` wears the ink ring |
| Progress | An ink tube with the fill and a light along its top; `steps` are beads, dashed ahead; an unmeasured bar is a running belt |
| Timeline | A stamp per state (check, burst, hourglass, pause sign, skip arrow, dashed ring) and footprints for the connector; an entry that needs the reader is a speech bubble; no pawn |
| Speech (only here) | `SpeechBubble`: the voice is the shape, the tail part of the ink outline with a small hard shadow; `end` is pink with ink, a shout yellow. `SpeakerTag` under the tail, no avatar column. `Narration` on the ground. `ReplyTray` under the thumb: ready lines as keys, answers as lettered keys, a wrong one yellow, dashed, struck and crossed |
| Chat frame and its parts | No line under the head, one ink line over the tray; reactions are a tilted sticker, `TypingDots` three hopping balls, a failed `MessageStatus` a dashed pill, `ReplyStrip` and a `Quote` in the thread wear the ink outline |
| Card keyboard | Common's keyboard with the family's 2px ink seam (`--grammar-seam-width`) between rows and keys; each key keeps the family's Button look squared into its cell (no radius, no outline, no offset shadow) |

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

`@starci/eslint-grammar-offset-pop` (`offsetPopGrammarConfig`) extends [Common's lint](common.md#lint) (`@starci/eslint-grammar-common`) with the `offset-pop` family selected and adds no rule;
it depends on Common directly, not on the core grammar's package.
`offset-pop` needs no API rule of its own: its decisions are paint, owned by its sheets.
