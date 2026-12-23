# The look of offset-pop

What each kind of thing looks like in `offset-pop`. [ui](../../ui/README.md) decides which thing and why, for every grammar; this page says only how it is drawn here.
Both grammars keep the same headings, so a rule in `ui` links to one of each.

## Ground and surfaces
Choice: [Surface](../../ui/presentation.md#surface), [LAYOUT-8](../../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason).

- One ground. `--background` is `--surface` in light (white) and in dark (plum), so a region is never told apart by its fill.
- Regions are told apart by lines: a 1px `--separator` line in ink between panes, a 2px ink line at the edge of the top bar, the footer and the shell's rail. No pane is raised.
- The recessed ground `--surface-secondary` is blush in light and a lighter plum in dark. A Board column is the exception: the surface eased 6% toward the ink, never pink.
- Words, a list row, a notice, an empty and a failed state stand on the ground with no box (TOON-2).

## Edge and shadow
Choice: [Boundary](../../ui/presentation.md#boundary). Why both an edge and a shadow: [the sticker](README.md#material-and-why).

- An edge is a 2px ink line (`--offset-pop-outline-width`), and so is the seam between two rows. In dark the ink is cream.
- A shadow is a hard copy of the shape, never blurred: 4px right and 8px down, 4 and 4 on a phone (40rem and narrower); the small one is 2 and 3. Its ink stays near black in dark.
- A pressed key stands on a wall instead, a hard edge straight down: 8 for the main button, 6 for the others, 4 for a token.
- Dashed means not here: disabled, loading, read-only, locked, or still ahead.
- Focus is a pink ring, 3px on keys and on fields that are typed into.
- Forced colours drop every shadow and keep the outline.

## Radius
Choice: [Radius](../../ui/presentation.md#radius).

- A card, a media frame and a field that is typed into (`Input`, `Textarea`, `SearchField`, `NumberField`) take the card corner: 1.5 x `--radius`, 1.25 x on a phone. A `Dialog` panel is the sharper 0.5 x.
- A button, a popover, a menu and the date and time fields take the control corner, 1 x `--radius`. An `IconButton` is round.

## Type
Choice: [Type](../../ui/presentation.md#type).

- Sizes and ranks are Common's. A display heading, the words on a key and a number, a field's label and its error are 800, on a ticket, a finish and a dialog title 900; reading text keeps 400 and 500.
- A link is ink with a 2px pink underline; the current one has a thicker underline. One that stands alone (a section head's, a footer's) has no underline. A visited link that says so is muted.
- An accent word reads `--accent-soft-foreground`, danger as text is the red mixed toward the ink.

## Button
Choice: [button](../../ui/components/button.md#choose).

- A key: a face with an ink outline over its wall. `primary` is the pink face with ink words and the highest wall; `border` a white face; `danger` a white face over a striped wall; `link` flat, with no outline.
- Pressed, it goes down into the wall and springs back; the command has already run.
- Disabled: only a flat dashed socket with muted words. Pending: held half way down, three little hopping squares. Loading: the same shape, dashed.
- `IconButton` is the round key, at least 44 across; `isActive` lies down and turns yellow. `BackToTop` is one too.
- The keys of a message card's keyboard stand apart, each on its own wall, with no line between them; a key with no room for its longest word takes the next line.
- At least 44 tall; the words wrap and never clip.

## Field
Choice: [text field](../../ui/components/text-field.md#choose), [field](../../ui/components/field.md#choose), [select](../../ui/components/select.md#choose).

- Every field keeps its 2px ink line and the surface fill on any ground, inside a card or a dialog too: the line parts it, not the fill.
- Typed into (`Input`, `Textarea`, `SearchField`, `NumberField`, `OtpInput`): carved, with a hard blush shade inside the top edge. On focus an `Input`, a `Textarea`, a `SearchField` and a `NumberField` also grow a pink bar along the bottom.
- An `Input` with a command at its end is one box: the line goes round both, and the command draws none of its own. `ColorPicker` is a field like the others.
- `NumberField` is two round keys beside a carved window that can still be typed into.
- A date or time field and `CopyField` are flat outlined boxes; their focus is the hard offset shadow, red while invalid.
- Invalid: the bottom edge of an `Input`, a `Textarea` or a `SearchField` is torn, and an icon stands before the sentence that fixes it.
- Read-only and disabled: the line is dashed and the shade is gone.
- There is no `Select`: a few short names are keys in sight ([Choice](#choice)), more of them open from a [PickRow](components/keys.md#choose).

## Choice
Choice: [select](../../ui/components/select.md#choose), [field](../../ui/components/field.md#choose); a phone question: [keys](components/keys.md#choose).

- `RadioGroup` is separate latch keys lettered A, B, C, whatever its options hold; the whole key is pressed and the chosen one lies down on a blush face, its letter inverted. Keys with a `logo` stand side by side in equal widths, the logo at 20 between the letter and the name; three on a phone put the name under both. `ChoiceCard` and `GradedChoice` are latch keys too.
- Graded: right is a star stamp with a tick; wrong is a yellow torn key, struck through, with a cross; the answer named beside a wrong choice has a thick dashed edge.
- `Checkbox` is a carved square; checked is a pink star stamp with the tick, partly checked with a dash. Disabled, it is the dashed square and the tick alone.
- `Switch` alone is a lever with a ring on the knob when off and a tick when on. In a row, or with `kind="compact"`, it is a small flat outlined track, pink when on.

## Chip and status
Choice: [chip](../../ui/components/chip.md#choose).

- A `Badge` is a flat hanging tag with a point and a hole at its start, an ink outline and no wall. `neutral` is white, `accent` blush, `success` mint, `warning` yellow, each with ink words; `info` and `danger` take the soft fill of their tone with ink words; `muted` is dashed.
- On a wire or on the edge of a graph's box it is a plain 20px pill in ink, with no point and no hole: the layout counts that box, and the wire ends on it.
- `isDot` is drawn here: the dot takes the place of the hole. A `StatusDot` has a thin ink ring.
- In light a bare danger or warning mark (nothing tinted behind it) wears the soft foreground, because the pastel is too pale alone; in dark it keeps its tone.
- Outcomes are fills with ink on them, never coloured words alone.

## Tabs and navigation
Choice: [tabs](../../ui/components/tabs.md#choose), [bottom nav](../../ui/components/bottom-nav.md), [sidebar](../../ui/components/sidebar.md#choose).

- Tabs are words on one line with a pink underline under the current one, whose label reads `--accent-soft-foreground`. The line is 1px, and 2px under a page header, where the tabs stand on it. The words keep their own width on a phone too, the first on the content edge: the line already spans the row. A pill strip keeps the vendor's pill on its track, and on a phone that track fills the row with tabs of equal shares.
- `BottomNav` is a white band flush with the screen's edge, 70 plus the safe area, closed on top by a 3px ink line: ink glyphs of 26 with a bold stroke over 12 semibold names. The current place is a pink tile (56 by 52, ink outline, hard shadow, turned -5deg) that stands half out above the line, its name extra bold and straight. It springs up once when the place changes and a press pushes it onto its shadow. The page, a pinned bar and a toast keep the tile's rise (`--offset-pop-bar-rise`) at their end, so it covers nothing. Opening a page moves nothing (TOON-3).
- `Sidebar`: the current item has the soft pink fill with `--accent-soft-foreground` words, hover is blush. As a drawer it wears the outline and the hard shadow.
- `TopBar`, the page header and a trail alone over panes are plain bands on the ground, closed by the 2px ink line. The menu trigger is an outlined box with a small hard shadow, pink while open.
- The current breadcrumb is an outlined blush pill; the current page of `Pagination` is a pink one with a hard shadow.

## List and table
Choice: [list and table](../../ui/components/list-table.md#choose); bare or in a surface: [LAYOUT-8](../../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason).

- Rows are divided by one 2px ink line. A list in a surface is one sheet: the surface in the ink outline, 8 round its rows, flat (the rows are pressed, never the sheet). A bare one has no frame.
- With no leading mark of its own, a row draws its state: done (`state: 'affirmative'`) a tilted stamp, the current one (`edgeTone: 'accent'`) a small yellow ticket, locked (`state: 'unavailable'`) a dashed ring with a lock. `informative`, `cautionary` and `negative` draw a 4px bar in the tone on the start edge. Any other `edgeTone` keeps the 2px bar.
- A pressable or a current row is not filled: neither the pointer nor `isCurrent` gives it a ground.
- In a `ListBox` and a `DataTable` a selected row has the soft pink fill with `--accent-soft-foreground` words; a pressable table row is blush under the pointer.
- A table has no fill, corner or outer edge; its header is closed by the same 2px line.

## Card
Choice: [card](../../ui/components/card.md#choose).

- A `SurfaceCard` is an object to read: the surface, the ink outline, no shadow. One that is pressed as a whole keeps the hard shadow, which shortens as it moves down.
- The featured one throws its hard shadow in pink. `spotlight` stands on the recessed ground.
- A `body` or a `spotlight` card with a `tone` or `isHighlight` wears the `Alert`'s tape along its top edge: torn is broken (`danger`), striped is waiting on the reader (`warning`), plain is a remark in its tone. The outline stays ink and nothing moves (TOON-3), so it reads without colour. A `tile` with a `tone` stands on the soft fill of that tone.
- Something to enter is a [Ticket](components/objects.md#look), not a card.

## Notice
Choice: [toast and alert](../../ui/components/toast-alert.md#choose), [empty state](../../ui/components/empty-state.md#choose).

- `Alert` has no box and no tinted ground: a tape across the top, then ink words on the ground. `cautionary` is hazard stripes, `negative` a torn red edge, both without an icon; the others a dashed line and the icon in a ring. Its buttons are ordinary white keys, never tinted.
- A `Toast` is a white outlined speech bubble with a tail and a ringed mark in its tone. It is not anchored to its cause.
- A tape, a toast and a row never carry their meaning in colour alone: the shape or the mark says it too.
- `EmptyNotice` has no box: the icon in a dashed ring. A failed read keeps the icon of its reason in ink, with no ring and no danger plate, and wobbles once; "Try again" is a white key. The plain line has no mark.
- Alone in a big pane or on a page, a notice stands in the middle, as everywhere: the family moves nothing.

## Layers
Choice: [dialog and drawer](../../ui/components/dialog-drawer.md#choose).

- A `Dialog` and an `AlertDialog` are a white panel tilted by one degree over a tilted ink one; the words stay straight. `size="full"` is not tilted.
- A bottom `Drawer` is a sheet whose grab handle is an index tab above its edge, its shadow thrown upward. A side or top drawer, a popover and a menu keep the outline and the hard shadow, a popover on a phone too.
- A `PaneDrawer` is a side drawer: the outline, the hard shadow and the same backdrop.
- A menu item is blush under the pointer; groups are divided by a 2px line.
- The backdrop is a blush tint, in dark near black with a little pink.

## Conversation
Choice: [speech](components/speech.md#choose), which also holds the shapes of `SpeechBubble`, `SpeakerTag`, `Narration` and `ReplyTray`; the frame: [message bubble](../../ui/components/message-bubble.md#the-chat-frame).

- Someone else's bubble is white, the reader's own pink with ink words, a shout from someone else yellow.
- `ChatFrame` has no line under its head and one ink line over the tray.
- Reactions are a tilted sticker on the bubble's corner; `TypingDots` are three hopping balls; a failed or unknown `MessageStatus` is a dashed pill.
- `ReplyStrip` and a `Quote` in the thread wear the ink outline.

## Data views
Choice: [pick/measure](../../ui/pick/measure/data-views.view.yaml).

- A Board card has the ink outline and the small hard shadow; lifted, the full one. The slot it left is dashed.
- `Meter`, `ProportionBar`, `SegmentBar` and `FunnelChart` stand in an ink outline; a `Meter` in segments has none. A `Meter` with no tone fills pink.
- A graph's frame, its boxes, frames and loops are drawn in the 2px ink line; a box still ahead or skipped is dashed.
- A chart draws its series in the tone tokens, its grid and axes in ink.

## Progress
Choice: [journey](pick/state/journey.role.yaml) for a flow of stops, [pick/measure](../../ui/pick/measure/data-views.view.yaml) for a measure. Loading: [the four states](../../ui/loading.md#the-four-states).

- `Progress` is an ink tube with a light along the top of its fill; `steps` are beads, dashed ahead; unmeasured, it is a running striped belt.
- `Timeline` is a stamp per state (tick, burst with a cross, hourglass, pause, skip, dashed ring) joined by footprints; an entry that needs the reader stands in a speech bubble. It has no pawn.
- Inside a `Wizard` the step bar is one ink tube per step, dashed ahead, and a round marker wears the ink ring: done mint, current pink.
- A skeleton is the dashed outline of the thing to come, with no shimmer; lines of words are soft blush bars.

## Marks and media
Choice: [identity mark](../../ui/components/identity-mark.md), [image](../../ui/components/image.md#choose), [illustration](../../ui/components/illustration.md#choose), [upload](../../ui/components/upload.md#choose).

- An `Avatar` wears a 2px ink ring; the current identity adds a pink one.
- The 404 draws the family's broken road and leaning sign in place of the app's picture. The 500 draws the picture the app gives.
- `FileDropzone` is a 2px dashed ink frame on the surface; while files are over it the frame is solid pink on a soft pink ground with a hard shadow. The `Dropzone` extension has no family look: a 1px dashed frame, info colours while files are over it.
- A `ShareTargets` cell has no outline of its own: the service's logo at 20 on the family's soft pink plate, its name under it.
- Inline code is a blush plate with a thin ink edge, a `Kbd` a small outlined key, a `Terminal` an ink panel with a pink hard shadow. A code block takes the ink outline.

## Motion
Choice: [motion](../../ui/components/motion.md#choose). The laws are [TOON-3 to TOON-6](README.md#the-cartoon-laws); the four movements are `src/offset-pop/motion.css`.

- An answer to a press takes 140 ms, one beat 320 ms, a whole act 620 ms; a thing goes past its mark and settles.
- On a public page a section rises 2rem in 480 ms with a small overshoot, 60 ms between neighbours.
- Reduced motion sets the three durations to 0.

## For the auditor
Opened at question 7 of [the audit](../../ui/audit.md#2-be-fair-with-the-record-open), never before the pictures.

**Meant here, and no finding:** one ground with no raised pane; thick ink lines and hard shadows; dashes for what is not here yet, locked or off; objects that tilt while the words stand straight; one thing on a
screen and much empty room; no table, no closed picker and no fold ([layout](layout.md#how-each-place-is-drawn)).

**Ask here:**
- Which key does the thumb press first? It is the only pink one and as wide as the column; in a job it stands at the bottom.
- Cover the words. What is pressed stands on a wall, what is typed into is carved, what is read is flat. Has every field its ink line all round, and does a word that is pressed look like one?
- Is something of the subject to be seen: a ticket, a path, a word in a bubble? White boxes with words in them are Core with outlines.
- Is the desk a phone blown up? It shows the same single column, with room at its sides.
