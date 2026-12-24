# The look of core

What each kind of thing looks like in `core`. [ui](../../ui/README.md) decides which thing and why, for every grammar; this page says only how it is drawn here.
Both grammars keep the same headings, so a rule in `ui` links to one of each.

## Ground and surfaces

Choice: [Surface](../../ui/presentation.md#surface), [LAYOUT-8](../../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason). Places on a page: [layout](layout.md#how-a-place-is-drawn).
The palette is HeroUI's, as tokens in `src/core/theme.css`; an app may replace it with its own.

| Thing | How it looks | Token |
| --- | --- | --- |
| page ground | a soft neutral grey, to the window's end; in dark mode the surface is lighter than the ground | `--background` |
| top bar, site header, rail sidebar, page header, side panes | the ground itself (opaque where it sticks), no hairline to the page | `--background` |
| words, facts, key figures, a list that is only read | straight on the ground, no box | none |
| card, list with a command, `Accordion`, main pane, chat frame standing alone | a white raised surface | `--surface`, `--surface-shadow` |
| a card inside a white host (card, dialog, drawer, popover) | the soft secondary fill, no shadow | `--surface-secondary` |
| `Inset`, `Quote` | the soft secondary fill, item corner; white inside a card message | `--surface-secondary` |
| `Section` `callout`, `brand` | the ink band, the accent band | `--foreground`, `--accent` |
| `PinnedActionBar` | the ground it stands on under its hairline, never a white patch on the grey page | `--background` |
| main pane of a `PaneGrid` (`main`, `room`, `thread`, `chat`) | the raised surface, half a rem off its neighbours from 48rem; under a page head it stands on the head's inline edges. Beside another pane its content takes the container inset on both sides. A pane declared `content="cards"` stays on the ground | `--surface` |
| `ResizableSplitPane` primary region, `VaultFrame` editor column | as the main pane | `--surface` |

The Grammar paints all of these. A white box painted by hand is not known as a surface, so a field in it stays white on white.

## Edge and shadow

Choice: [Boundary](../../ui/presentation.md#boundary).

- **A surface has a shadow and no border.** `--surface-shadow` is a hairline ring and a small drop. In dark mode the ring is light.
- **A surface that keeps an edge has no shadow:** the featured one (`FeaturedSurface`: a 1px accent edge and a `--grammar-ring-width` ring of the accent at 22%), `tone`, `isHighlight`.
- **What floats** (popover, menu, dialog, toast, tooltip) takes `--overlay-shadow` and no border.
- **No line** between the bar, the sidebar, the page header, the panes and the page, nor beside a docs aside; a trail alone over panes draws none, as a page header. The phone's bottom bar is white: no hairline over the grey ground, one under a white pane that runs down to it. The line of a split or vault handle shows only under the pointer, on focus or while dragged.
- **Lines that stay:** the `--separator` hairlines between rows, a card's `actions` line, the closing line of a bar with a second layer, a code block's border.
- Forced colors bring Common's borders back.

## Radius

Choice: [Radius](../../ui/presentation.md#radius). One knob, `--radius`; `src/core/styles.css` holds the multipliers, which are HeroUI's.

| Role | Step of `--radius` | Worn by |
| --- | --- | --- |
| surface | 3 | cards, lists, tables, raised panes, menu panels |
| overlay | 3 | dialog, drawer; a top or bottom sheet's inner corners take the item step |
| item | 2 | rows, board cards, choice boxes, messages, `Badge` |
| field | 1.5 | every field, search included, and tooltips |
| chip | fixed, Common's | `Checkbox`, inline code; `Kbd` takes one `--radius` |
| pill | full | every `Button` and its skeleton, tab tracks, switches, counts |

A `Button` drawn with a field or surface corner is a defect.

## Type

Choice: [Type](../../ui/presentation.md#type). Core keeps Common's roles and changes these:

| Thing | In Core |
| --- | --- |
| face | `--font-sans`: drawn for Inter, which the app loads ([PROJECT-BRAND-5](../../project/brand.md#project-brand-5-one-module-loads-the-typeface-body-carries-it-and-the-app-serves-it)), else the system face |
| page title | the `3xl` step with a tight tracking, for every `titleScale` |
| overlay title | the `lg` step |
| field label, `Badge` | medium weight |
| breadcrumbs | the `sm` step, medium, muted; the current one in the link ink |
| text in a native `Field` control on a phone | the `lg` step, so a phone does not zoom |
| `Link` | the foreground (`--link`), never the accent |
| section eyebrow | muted |
| unit after a `figure` value | muted, at the body step, on the value's line |

## Button

Choice: [button](../../ui/components/button.md#variants).

| Thing | How it looks | Token |
| --- | --- | --- |
| `primary` | the accent fill, white words | `--accent`, `--accent-foreground` |
| `border` | a quiet grey fill, no edge; darker on hover and press | `--default`, `--default-hover` |
| `danger` | the danger fill; under the pointer it and the accent fill step away from their words, never toward them | `--danger`, `--danger-hover`, `--accent-hover` |
| `border` on a grey ground (a soft message, a card in a surface, an `Inset`) | white, so it keeps its shape | `--surface` |
| `border` `IconButton` | the same grey circle; white when it floats, clear in a bar | `--default` |
| disabled | its variant's own paint, dimmed | `--disabled-opacity` |

The inline padding is the card inset (HeroUI's); on a phone the bar's switcher and a card foot with three buttons give a step of it back. In an alert the buttons follow [Notice](#notice).

## Field

Choice: [field](../../ui/components/field.md#choose), [text-field](../../ui/components/text-field.md#variants). The host picks the look, the app never does. It covers every value control, a filter `Select` and a search too.

| The field stands on | How it looks | Token |
| --- | --- | --- |
| the grey ground | white with the soft field shadow | `--surface`, `--field-shadow` |
| a white host: card, list card, dialog, drawer, popover, raised pane, chat frame, vault editor | a grey fill, no shadow, a slightly darker placeholder | `--fill`, `--fill-hover` |
| an alert in an overlay (a grey box) | white | `--surface` |

- **Focus:** a `--focus` ring round the frame. **Invalid:** a danger line round the frame; label and error in `--danger-soft-foreground`.
- **`CopyField`:** the copy action is a muted glyph at the end, success while copied, danger when the copy failed.
- **`Checkbox` and radio, not chosen:** a thin muted ring, white on grey, `--default` in a white host. Chosen: the accent.
- **`Switch`:** off `--default`, on the accent, a white thumb. `toggle` without glyphs draws HeroUI's `md` track (40 by 20), `compact` its `sm` track (32 by 16); a thumb with glyphs keeps the large track. On a grey box the off track is a step darker, so it keeps its shape.

## Choice

Choice: [select](../../ui/components/select.md#choose), [upload](../../ui/components/upload.md#choose). `RadioGroup` draws a dot only in the bare list; elsewhere a shape marks the chosen one.

| Appearance | Not chosen | Chosen |
| --- | --- | --- |
| `rows` (a sentence each) | separate white boxes, a hairline `--border`, item corner | a 2px ink edge and an ink check at the top end corner |
| `tiles` (a picture each) | the same box, the picture at the field corner | the same edge and check |
| `amounts` | the same box, centred, the amount at the `lg` step | the same edge, no check |
| `logos` (a logo beside a name) | the same box, 48 high, the logo at 20; two or three are equal columns side by side, and three on a phone put the name under the logo | the same edge, no check |
| `swatches` | the colour with a hairline on it; the reader's own colour is a dashed ring until chosen | an ink ring round a gap |
| `segments` (two or three short words) | muted words on a `--fill` pill track; full width on a phone | a raised white pill, `--segment` |

A locked box is a greyer surface with muted words at full opacity, so its reason stays readable; its logo is faded.

A card (`rows`) and a `Select` option with a `logo` draw it at 20 before the name; a black mark takes the ink.

`GradedChoice`: a wrong answer is the danger soft plate with a danger edge, its key and verdict in the danger ink; the right one is the success soft plate with a success edge and its key filled; spent answers have muted words.

| Upload | How it looks |
| --- | --- |
| one image, wide `Dropzone`, idle | a quiet field with a 2px dashed edge; the wide one puts the title and a grey pick button on one line |
| drag over | a solid ink edge on `--default` |
| failed, rejected | a danger edge; the wide zone also a faint danger ground |
| the picture is in | a solid hairline |
| file rows | bare under the zone: an extension badge on `--default`, the name in full, an ink bar and the percent or "done" |

## Chip and status

Choice: [chip](../../ui/components/chip.md#choose), [identity-mark](../../ui/components/identity-mark.md#status-marks-a-inline-and-b-the-round-40px-tile).

- **`Badge`:** its words in the tone's soft foreground on the tone's soft ground; neutral is `--default-soft`. White in the reader's own message.
- **No dot before the words of a chip.** `isDot` still marks the state as live for assistive technology. A dot stands alone, as `StatusDot`.
- **Count:** a full pill, medium weight. A neutral count turns white on a grey tab track or a selected item. On an icon it wears a hairline ring of the ground.
- **Status tiles and inline status** are Common's: the soft pair of the state's tone.

## Tabs and navigation

Choice: [tabs](../../ui/components/tabs.md#choose), [LAYOUT-6](../../ui/composition.md#layout-6-no-two-stacked-navigation-strips-of-the-same-level).

| Thing | Where | How it looks |
| --- | --- | --- |
| `Tabs`, every kind and both appearances | inside a page: `Page header.tabs`, a region, a filter | a segmented track: a `--fill` pill as wide as its tabs, the current one a raised `--segment` pill, no line under it. Under 48rem the track fills its row and the tabs share it equally, 12 at each side of the words. Tabs that do not fit scroll, or fold into a small track of their own when the app names that menu. Beside an `end` the track hugs its tabs |
| `Tabs` in `TopBar` `subnavigation` | page to page | plain words, the current one in ink over an ink bar; the bar ends in one hairline from edge to edge |
| `Tabs` with progress | either | the pill stays, the line runs inside it |
| `BottomNav` | a phone's foot | a full-width `--surface` band flush with the screen's edge, 64 plus the safe area (`--grammar-bottom-bar-size`): a 22 glyph over a 12 medium muted name. The current place: a grey `--default` pill behind the glyph alone, a heavier glyph, a true semibold (600) name, the one weight over 500 in a console, both in ink |
| sidebar item, `ListRow isCurrent`, current | the rail, a pane list | a neutral `--default` fill with the page's ink, no accent and no bar. An app may set `--starci-core-sidebar-selected*` for the sidebar and the rows |
| collapsed `TableOfContents` | a phone | a white raised control |
| `ProductFrame` | a landing | a white raised card, its bar on the ground |

## List and table

Choice: [list-table](../../ui/components/list-table.md#choose); bare or in a surface: [LAYOUT-8](../../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason).

| Thing | Where | How it looks |
| --- | --- | --- |
| a list in a surface (`Section kind="list"`, `ListBox`; a `FileTree` without lines) | where LAYOUT-8 gives it one | one white raised surface, 8 round its rows, hairlines (n-1) inset to the words; a filled row's corner follows the surface's |
| `ListBox` groups | in a surface | the heading on the ground at the surface's edge, 8 over it; 24 between groups |
| a bare list | everywhere else | hairlines only, a `ListBox` none; in a dialog or a drawer its rows keep a card row's 12 above and below |
| row under the pointer, current row | any list | a fill with the item corner; the hairlines that touch it go |
| `ListBox` option, chosen | any | the `--default` fill with the page's ink |
| `Accordion` | on the page | one white raised surface; a list or a table in an open row is flat |
| `DataTable` | on any ground | HeroUI's table: a `--surface-secondary` tray with the muted header, holding a white body with the item corner. An empty or failed table keeps the white body |
| selected table row | any | the accent soft pair, no bar |
| `DataTable` on a phone | on the page | one white raised list, or raised cards |

## Card

Choice: [card](../../ui/components/card.md#look), [COLLECTION-2](../../ui/composition.md#collection-2-a-card-is-one-object).

| Card | How it looks |
| --- | --- |
| `body`, `spotlight` | white and raised; the label stands above the surface; the `actions` hairline runs to both edges |
| `tile` | its name inside, beside its mark; a status `tone` paints the tile in that tone's soft pair |
| `tone` on `body` or `spotlight` | a 1px edge in `--<tone>-border`, white inside, no shadow |
| `tone="danger"` on `body` or `spotlight` | **the alarm:** the same edge and a `--danger` glow that beats three times on arrival, 2.4 s each (`--grammar-alarm-duration` holds the three), then rests as a faint halo that stays. Reduced motion shows the rest from the start; a loading card does not glow |
| `isHighlight` | a neutral edge with one short `--danger` or `--warning` streak running round it, no glow. While a danger card stands on the page the streak keeps still |
| whole-card action | `--surface-secondary` on hover, `--default` on press; a step darker on both in an overlay; the focus ring stands inside the edge |

## Notice

Choice: [toast-alert](../../ui/components/toast-alert.md#choose), [empty-state](../../ui/components/empty-state.md#choose), [a read that failed](../../ui/components/empty-state.md#a-read-that-failed).

**`Alert` has no tinted ground.** The title is ink, the words muted, and only the glyph keeps the tone.

| Where it stands | Box | Its buttons |
| --- | --- | --- |
| in the open | a white raised card | grey `--default` pills |
| on a white card (`SurfaceCard`, list or accordion card, table, board card) | none, only glyph and words | grey `--default` pills |
| in an overlay | a grey `--default` box | white `--surface` pills |

- **Inside the box:** a 12 by 16 inset, a 16 gap, a bare 20px glyph in a 24 place, no tile.
- **The way out of a negative alert** (its `action`) is the filled primary in all three, never the danger fill.
- **`Toast`:** white, no edge, overlay shadow, for every tone; only the glyph and the title take the tone of a result, the description is muted.
- **`EmptyNotice`:** no box: a neutral grey icon tile, the title, a muted line, the action, on whatever ground it stands. `mark="none"` is the line alone.
- **A read that failed:** the same notice; the tile is the danger soft pair when something broke (offline, server) and neutral when nothing did (forbidden, missing). "Try again" is a `border` button.

## Layers

Choice: [dialog-drawer](../../ui/components/dialog-drawer.md#choose), [menu](../../ui/components/menu.md#choose).

| Layer | How it looks |
| --- | --- |
| `Dialog`, `Drawer` | a white panel over HeroUI's `--backdrop`, an open inset, muted body words, no lines between head, body and foot |
| `Popover` | white, overlay shadow, no edge; on a phone the sheet of Common with its edge and scrim |
| `DropdownMenu` | the surface corner; selection mark at the start, submenu mark at the end, muted glyphs, separators between sections |
| `Select` list | the selection mark at the end |
| `Tooltip` | the field corner, no visible edge |

Cards, fields and alerts inside a layer change as [Ground and surfaces](#ground-and-surfaces), [Field](#field) and [Notice](#notice) say.

## Conversation

Choice: [message-bubble](../../ui/components/message-bubble.md#choose), [ai-chat](../../ui/components/ai-chat.md). The model is HeroUI's chat.

| Thing | How it looks |
| --- | --- |
| the reader's own message | the one bubble: a soft neutral fill (`--default`) with the page's ink, at the end side, one corner on every side, no tail, no avatar |
| someone else's message | plain words beside the avatar, no fill, no edge, as wide as the thread; the avatar stands at the first message of a run |
| `content="card"` | one soft `--default` fill, its key rows included; code, `Inset`, `Quote`, `ReplyStrip`, buttons and empty marks inside it are white |
| `ReplyStrip` | the `--fill` ground and its tone bar |
| `ChoiceCard`, chosen answer | the accent soft pair |
| `ChatFrame` | the ground of its host, or a raised surface alone, round on a phone too where the page keeps its inset; no line under the head or over the foot, the thread fades out at both ends |
| composer (`Textarea` in a frame) | a `--fill` field without an outline |
| `AiChat` composer | one white raised box on the ground, its hint centred |
| reactions, message toolbar | no edge; the reader's own reaction keeps an accent edge |

The brand colour stays on the send button.

## Data views

Choice: [pick/measure](../../ui/pick/measure/data-views.view.yaml), [vault](../../ui/components/vault.md#parts).

- **`Board`:** a column is a flat `--surface-secondary` lane with the surface corner; its cards are white and raised, with the item corner. Under a drag the lane takes a faint accent ground and an accent outline.
- **`Section kind="figures"`:** flat on the ground, no box: a muted label over an ink value, thin hairlines between figures. A tone is a dot, a delta or a flag chip, never the digits.
- **`VaultFrame`:** ribbon, side panes and status on the ground with no line between them; the editor column raised. The current ribbon place is the accent soft pair; the current side tab is accent ink over an accent line, the current note tab page ink over an accent line.
- **Charts and `Diagram`** have no Core paint of their own: they read the root's tokens.

## Progress

Choice: [ACCENT-4](../../ui/composition.md#accent-4-an-accent-fill-states-a-real-measurement), [bars](../../ui/components/data-views.md#bars-follow-heroui-progressbar-sizes), [wizard](../../ui/components/wizard.md#choose).

- **`Progress`, `Meter`, `SegmentBar`:** the empty track is `--default`; the fill is the accent, or the `tone` given.

| `Stepper` step | Mark | Name |
| --- | --- | --- |
| current (the reader's) | its number on a filled ink circle, the one strong mark; with `marks="symbol"` a pause glyph in ink on `--default` | ink, medium |
| running | its number on `--default` with a ring turning round it | ink, medium |
| done | a muted check on `--default` | ink, regular |
| ahead | its number in a dashed muted ring | regular |
| failed | the x on the danger soft plate | medium |
| paused | an empty ring | medium |

The line between two steps is a hairline: solid after a finished step, dashed after the others. In `kind="bar"` the current segment is ink, a failed one danger, a paused one warning.

**`Timeline`** marks are 20 wide: done a check on the success soft plate, error an x on the danger soft plate, running an info dot in a turning info arc, waiting, skipped and not run a small
grey dot with no plate. The 2px connector is success under a done entry, the quiet grey under any other. The quiet grey (the dots, the connector, the ring of a 20px step not run yet, the edge of a drawn
diagram node) is `--muted` with a little `--border`, 3:1 on a card in light and in dark; `--border` alone is a separator, never a mark. An entry that waits for the reader (`isAttention`) is not quiet: ink
title at medium, a larger dot in the row's tone.

## Marks and media

Choice: [identity-mark](../../ui/components/identity-mark.md#choose), [image](../../ui/components/image.md#choose), [lesson](../../ui/components/lesson.md#code-palette).

- **`Avatar`:** initials coloured by seed. `lg` is HeroUI's 48. In a cluster the ring between two is the colour of the ground: white on a surface, else the page's.
- **`IconTile`:** Common's tiles; a neutral one is a muted glyph on `--default`. A `ShareTargets` cell has no box of its own: the service's logo at 20 on that same plate, its name under it, both fading a little under the pointer.
- **`Kbd`:** a small muted cap without an edge.
- **`CodeBlock`:** a white frame with a hairline edge and the code palette (`--grammar-code-*`), never the brand.
- **`SpecimenCard`** with dark ink stands on white.
- **`Illustration`** has no Core paint.

## Motion

Choice: [motion](../../ui/components/motion.md#choose).

- One short duration with a decelerating curve for a change of state ([dna.ts](../../../packages/grammar/src/core/dna.ts) `motion`). No meaning rides on motion.
- Two things move in Core for attention: the alarm and the highlight ([Card](#card)). Reduced motion stops both.
- **Skeleton:** each component's own shape in Core's corners: a field bone the field corner, a `Button` bone the pill, a choice bone the box or the pill, a text bone a small corner.

## For the auditor

Opened at question 7 of [the audit](../../ui/audit.md#2-be-fair-with-the-record-open), never before the pictures.

**Meant here, and no finding:** white surfaces on a grey ground; a list that is only read with no surface, and rows that are pressed sharing one; links in ink; a step bar in ink and grey; a white bottom bar
flush with the phone's edge; the halo that stays round a danger card; tabs that scroll, or fold into a menu, when they do not fit.

**Ask here:**

- Is a field white on white, or grey on grey? It is white on the ground and grey on a surface.
- Is every control 40 high, and does one filled button lead the view?
- Cover the words. When only white boxes of one weight are left, nothing leads.
