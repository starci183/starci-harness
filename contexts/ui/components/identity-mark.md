# Identity mark: Avatar and IconTile

Contract: [Avatar and IconTile](../../grammars/contract.md#avatar). Vendor: [Avatar](../../vendor/heroui.md#avatar).

## Job
A compact anchor that helps the reader scan peers, always beside the visible name it belongs to.

## Choose

Which component: [pick/recognise/identity-mark.role](../pick/recognise/identity-mark.role.yaml) `identity-mark.choose.role` (which mark stands beside a name), `identity-mark.choose.logo` (when a product's logo is due and what draws it) and
`identity-mark.choose.status` (what a mark that shows a state carries). A number or a list of numbered stages: [pick/state/state.progress](../pick/state/state.progress.yaml) `state.choose.progress`.

Choice `identity-mark.choose.group`: how an `AvatarGroup` stands. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| room | the group is the identity of a room or a conversation | `layout="grid"` (a cluster of small round members), or the group's own `photo` in its place | judgement |
| inline | it rides a row, a table cell, a chip or a summary, like an icon ("5 việc của [group]", the providers on an agent card, the agents on an account row) | `size="sm"` (24), inline 8 from the label beside it | judgement |
| alone | it stands on its own: a row's lead, a header, a detail view | `size="md"` (40), in the lead's column or the header's mark slot | judgement |

**A picture stays put when its `src` changes** (Grammar 0.64.31): a presigned URL refetched every few seconds changes only its query. The avatar keeps the picture on screen until the new source has loaded, keeps it when the new one fails, and shows the initials only while no source has ever loaded; a new `src` with the same origin and path is the same picture. A picture whose bytes change takes a new path. Story `Avatar initials and message actions/RotatingSignatureSrc`.

## A product's logo (owner 2026-12-23)

A product or a service named as an option, a row's name or a title carries its real logo beside the name. In a running sentence it never does. With no logo known the name stands alone: nobody draws, traces or generates one.
[pick/recognise/identity-mark.logo](../pick/recognise/identity-mark.logo.yaml) `identity-mark.choose.logo` owns when it is due and which component draws it; this section owns the names.

A logo the Grammar draws is asked for by NAME, or in an option by its constant. Any other logo is the owner's own file, passed as `src` or as a node (`Avatar kind="logo"`, a mark's `logo`, a tile's `mark.logo`, a `ShareTargets` target's `logo`).
A name belongs to its own set: `zalo` is a channel, not a diagram icon. All of them are under `packages/grammar/src/core/`:

| Set | File | Names | Drawn by |
| --- | --- | --- | --- |
| identity providers | `leaf/BrandMark/index.tsx` | `google`, `github` | `SocialSignIn`, `Button startBrand`; never placed by hand |
| channels | `logos/channelLogos.ts` (`CHANNEL_LOGOS`) | `messenger`, `instagram`, `facebook`, `whatsapp`, `telegram`, `tiktok`, `zalo`, `gmail`, `line`, `viber`, `wechat`, `x`, `youtube`, `discord`, `googlechat`; `email` is Grammar's own envelope, no brand | `Avatar channel`, the badge on a person |
| technologies | `logos/techLogos.ts`, aliases in `ext/graph/diagram/techIcons.tsx` | `postgresql`, `mongodb`, `mysql`, `redis`, `express`, `nestjs`, `nodedotjs`, `docker`, `kubernetes`, `rabbitmq`, `apachekafka`, `nginx`, `graphql`, `typescript`, `javascript`, `go`, `python`, `react`, `nextdotjs`, `elasticsearch`, `minio`, `jest`, `rust`; aliases `postgres`, `pg`, `mongo`, `nodejs`, `node`, `kafka`, `k8s`, `nextjs`, `next`, `golang`, `nest`, `elastic`, `ts`, `js`, `rs`; `database` and `service` are outline marks, no brand | a `MermaidDiagram` node's icon |
| options | `logos/coreLogos.ts`; the prop `logo` of a `RadioGroup` or `Select` option (`LogoSource`) | by name `google`, `github`, `claude`, `openai`, `messenger`, `zalo`; any other channel or technology above by its exported constant (`logo: redisLogo`, `logo: tiktokLogo`) | an option, before its label |

An avatar given as data (a list row's `leading`, a tile's `mark`, a `DescriptionList` `lead`) takes a logo of the Grammar as `mark: { logo: <BrandMark name={facebookLogo} /> }`,
and the owner's own file as `src`. A `ShareTargets` target takes no name: the app passes the logo itself. No component draws the logo of a company that only a sentence mentions.

## IconTile sizes: 48, 40, 20 (owner 2026-11-28, chốt)

One question picks the size: **can the reader press it?** Then one more: **is it a number?** A number is always 20 (owner 2026-11-28: "1,2,3 → size 20; chỉ có icon mới 40"), even when it leads a row the reader presses.

| Size | When | Examples |
| --- | --- | --- |
| **48** `size="head"` | the identity beside a page title, an empty state | a workflow's page head, "nothing here yet" |
| **40** `size="row"` (default) | an ICON leading a row the reader presses or selects in a list: it leads something that opens, navigates or is chosen | a navigation row, a list row with its action, a workflow row with its glyph |
| **20** `size="item"` | a mark that rides ONE line of content the reader only reads, and EVERY number (`step`, a number glyph), pressable or not | a workflow's subject tile inside a sentence or a chip, the steps of a procedure (install, pair, choose a folder), the stages of a run, an order's flow, the requests a file sends, the situations a lab tests, the parts of an open case, conditions, what a lesson teaches, the conditions of a submission; the numbered case heads of an accordion (1-7) |

- A checklist or inline procedure number defaults to `item` (20); an icon on a pressable row → `row` (40); read only → `item` (20); page head → `head` (48). `IconTile step` defaults to `item` (20) for inline checklists and Stepper/StepMark markers, and accepts the existing place ramp (`item` / `row` / `head`) or `StepHostContext` (used by `StepSequence` at `row`) with `tone="accent"` allowed for focal steps.
- A numbered step's progress (`IconTile step progress` and the step mark): the current step is its number on the info soft plate, a done
  step the bare check on the success soft plate, an error the bare x on danger soft, and a step not reached yet its number inside the outline circle
  (no plate, no ring inside). In a step bar (`Stepper`) the current step is the ONE strong mark (owner 2026-12-22) and every other one is quiet: a done
  step is a check, what is ahead its number or an empty ring, and only an error or a pause keeps its tone ([core](../../grammars/core/look.md#progress), [offset-pop](../../grammars/offset-pop/look.md#progress)). A numbered list that is no progress (the lessons of a course) leaves `progress` out: the number on its `tone`'s plate.
  Story `Frames/Cards, lists and marks` `StepNumbersAre20`. An accordion whose heads lead with a 20 number indents its open body by one item tile and one row gap. A list of read-only lines is drawn as lines (the 20 mark, the words, a muted line under them), never as the list section's pressable rows (their leading tile is 40).
- Inside one row, the parts below its 40 head are 20: the head is what is pressed, the parts are read.
- The 20 tile is round in every form (an identity glyph, a `step` number at the caption size, a status mark); not run is the outline circle alone.
- Every tile and every round `IconButton` puts its glyph on the exact centre at every size (20, 32, 40, 48): the plate is a one-cell grid centring its child, its line box is 1 and the glyph a block with no margin, so no baseline or inherited line height moves it. Story `Leaves/Runs tab gaps (0.64.28)` `CentredGlyphs`.
- **`IconTile step`** takes a whole number 1 to 99, `size="item" | "row" | "head"`, an optional `tone` and `isLoading`; it is the lone numbered circle of a line, a card or a head, distinct from the plain `LeadingNumber` "1.".
- **`StepSequence`** is the list of numbered stages the reader only reads: steps whose sentences wrap to any length (`orientation="vertical"`; never a "1." typed into a title, and not `ListRow leading.position`, whose description is short), a linked
  stage chain, or a repeating cycle; live progress of a run or a form stays `Stepper`. Props: `label`, `steps` (optional `meta`, `facts`, `avatar` and, when chained, `gap`), `relation="ordered" | "chained" | "cycle"` (a fact, there is no "marketing" look),
  `orientation`, `focalStepId`, `currentStepId`, `cycleNote`, `footerNote`, `isLoading`. It draws `IconTile step` on `item | row | head`.
- Story `Status marks/ItemTiles`.

## Status marks: (A) inline and (B) the round 40px tile 

One style for every status in every situation:

- **(A) Inline status** — `InlineStatus state label meta?`: a Heroicons outline glyph (owner 2026-11-30, "heroicons có sẵn mà") at 16px beside its words and 20px inside a list row, never 1em of the text and never a hand-drawn dot, and its words, both in the run state's 800 step (the soft foreground of `TILE_ACTIVITY_LOOK`'s tone), with NO plate of its own (the chip of a row's state gives it one: `Badge state`, [chip](chip.md) `chip.choose.repeat`). `state` is a step-mark state or any run state of the subject tile (C); a step-mark state maps through `MARK_STATE_ACTIVITY`, so a tile, its chip and its mark agree. The glyphs (`RUN_STATE_GLYPH`): x-circle error, check-circle done, arrow-path turning while running (still under reduced motion), clock needs you, pause-circle pending, no-symbol expired, stop-circle stopped, question-mark-circle ask, minus-circle at rest (neutral). For a status word in a row or a cell, a legend, a graph edge label, a Badge with an icon, and the status that trails a (B) or (C) tile: glyph, then words, then time.
- **(B) Standalone status mark** — `IconTile state` (and the markers of `Timeline`, `Stepper`, the setup checklist and the all-clear; never an `Alert`, whose mark is its own, [toast-alert](toast-alert.md)): the ROUND tile on the `<tone>-soft` plate at **40px**, or **20px** (`size="item"`, Grammar 0.64.9) when it leads one line of read-only content (see "IconTile sizes" below; there is no 32px status mark). The PLATE TONE is the state, always its soft pair (owner 2026-11-30, "info soft và info soft bg"): INFO running (the info soft pair, for a step, a run and a chip alike), success done and nothing else, warning waiting, danger error (the danger soft pair; the solid danger is for emphasis only), neutral skipped or not run. Accent stays the brand for selection, links and the primary action.

**Tile glyphs.** Inside the round (B) tile the glyph is the BARE one, so no circle sits in a circle: check done, x error, a small ring for waiting, skipped and not run (the colour tells them apart), the ring spinning while running (`STATUS_GLYPH.tile`; this case-1 tile carries no subject, so its ring is the one status glyph and it turns). Sizes: in the 20px item tile 12, in the 40px tile 20, in an empty state's 48 tile 24. At 20px a line not run yet (`notRun`, `skipped`, no subject) is the outline circle alone: no plate, no ring inside; `waiting` is a warning (a verdict that stumbles, a person's turn), so it is the bare exclamation mark on the warning soft plate, level with the check and the x and never an empty circle, which reads as a box nobody ticked. A `Stepper` and a `Timeline` keep their own mark for it. The inline mark (A) has its own Heroicons set above; no bare ✓ or ✗ as an inline mark.

**Standard tokens only**: a status tile's plate is the tone's `--<tone>-soft`; a card face that waits on the reader draws its edge in `--<tone>-border` (`SurfaceCard tone`, `MessageBubble content="card" tone`, one rule: `toneEdge.ts`). Grammar defines the border step for every tone with one derivation (`common/tones-border.css`); no component mixes its own colour.

**A running state is ONE tone everywhere**: the info soft pair, on a step's (B) tile, a run's (C) subject tile, every (A) inline status, a graph node and edge and a chip (plate, glyph and words). `success` is done alone. An app never picks the tone of a state: it passes the state and Grammar picks it; a running chip is `Badge tone="info"`.

**One motion per running thing** (owner 2026-12-02, "cả 2 hiệu ứng quay có thừa"): a running thing turns ONE glyph, its status glyph. Where an (A) status stands with a tile that carries a subject (a graph node's status chip on a `StepCard`, a `StepShape`, a `LoopNode` or a `FlowGraph` node; a row's trailing status beside its (B) or (C) tile), the (A) arrow-path alone turns and the tile stands still: the subject's icon on the info soft plate, no ring and no arc. Only a tile that IS the status (case 1, no subject: a Timeline or Stepper marker, a run's step list, the 20 item circle) turns its own ring, since no (A) glyph stands beside it. Under reduced motion nothing turns. Grammar holds it: `IconTile activity="running"` and `IconTile state="running" source` draw no ring (`TILE_ACTIVITY_LOOK.running.motion` is `none`), so an app has nothing to switch off.

What the (B) tile carries depends on the reader's question ([pick/recognise/identity-mark.status](../pick/recognise/identity-mark.status.yaml) `identity-mark.choose.status`); tile and copy stand 12 apart, an (A) glyph and its words 4:

| The reader asks | Situation | The tile carries | What trails |
| --- | --- | --- | --- |
| "How far along is it?" | the steps of ONE thing: Timeline and Stepper markers, a run's step list, a setup checklist, the all-clear | the STATUS glyph, one of three: circle-check done, circle-x error, the plain circle waiting, skipped or not run, spinning while running (`IconTile state` with no `source` carries their bare check, x and small ring) | the step's name is the subject; time or meta trails, never a status word |
| "Which thing is which?" | DIFFERENT things side by side: a run or workflow list, notification rows, chat run cards, graph nodes | the SUBJECT icon the app passes in (the workflow, step or channel icon) on the state's plate (`IconTile source state`, a row's `leading: { icon, state }`) | the status as (A): a small glyph and a word, then the time |

- A check inside the tile appears only when the mark has no subject of its own (the all-clear, a done step), and it is the bare check.
- A person's own current step in a setup checklist is its number on the running tile (info), in a `Stepper` its one strong mark: it is in progress, nothing spins. The step the SYSTEM works on is `state: "running"`: its number stays and one ring turns round it.
- **Number or symbol** (owner, 2026-12-22, "có thể có dấu hoặc số"): `Stepper marks` sets the whole flow (`number`, the default, or `symbol`: a pause mark on the reader's step, an empty ring ahead) and a step's own
  `mark` wins, so a numbered flow may show the pause on the one step that waits for the reader. A done step is always the check, a failed one the x. What the reader must do stands in that step
  (`action`, vertical), never in a row under the steps.
- **Never A and B as two large circles side by side.** The pattern: B leads the row, A and the word trail it.
- A graph node (`@starci/grammar/core/ext/graph`) follows (B): its kind icon on the state's plate, still, the status as (A) in a bordered pill seated on its top edge (owner 2026-12-02, final: the surface fill, a 1px border in the state's colour, never a notch cut in the border), the one glyph that turns while it runs; its border takes the same state colour (a step not reached is dashed and neutral). A node with no icon of its own shows the neutral default glyph, never the state's.
- The **hand-composed** lens ([../../project/gallery.md](../../project/gallery.md) PROJECT-GALLERY-8) flags a hand-drawn status circle.

## (C) The subject tile of a workflow

A workflow (and a run or thread of it) wears ONE tile wherever it stands (owner 2026-11-27, "logo workflow phải đồng nhất"): its page head (`size="head"`, 48),
its run's page head, every list row that names it (`leading: { icon, activity }`, 40) and a line of text that names it (`size="item"`, 20). It is
`IconTile source activity`: the workflow's OWN icon on the ROUND plate at every size, toned by what its run is doing, never by the app and never the
brand's accent. A subject with its own picture (a workflow's uploaded image) wears it in place of the icon: `IconTile image activity` (or `image state`, a row's
`leading: { image, activity }`), the picture round and covering inside the tile, the activity's soft plate showing round it as its ring (the ring width), so a
row with a picture keeps the colour of what it is doing; still, like every subject tile. Story `Frames/Cards, lists and marks` `PictureKeepsState`. The activities are the eight run states of the owner's run-state table (2026-11-30), plus rest, each a soft pair (the solid 50 ground,
the 800 glyph; Grammar tokens, no hex):

| `activity` | State | Plate | Motion |
| --- | --- | --- | --- |
| `running` | in progress | info | none: still; its status beside it turns ("One motion per running thing") |
| `inProgress` | a person is on it, over hours or days: a lesson, a milestone, a skill | info | none |
| `needsYou` | waits for the reader to approve, choose or fill in | warning | a gentle pulse |
| `ask` | the agent asks the reader back | `pink`, Grammar's own pair (`--grammar-pink`); the glyph may be the app's own mark | none |
| `pending` | waits on something else (a customer, a time, a payment) | neutral | none |
| `done` | finished with a result | success | none |
| `error` | a step failed | danger, never the brand's accent | none |
| `expired` | a wait for the reader ran out | neutral, dimmed | none |
| `stopped` | a person or a rule stopped the run | neutral | none |
| `idle` | at rest, not run yet | neutral | none |

Only `needsYou` moves, and not under reduced motion. The neutral states look alike: the status words
beside the tile (a toned Badge or an (A) status) tell them apart. A run's step-mark state maps through `MARK_STATE_ACTIVITY` (waiting is `needsYou`);
an app never keeps its own map. This supersedes, for a workflow's own mark only, the (B) "which thing is which?" tile; a step,
a graph node and a Timeline keep (B).
- Story `Status marks`.

## Variants
Tiles are neutral; a tile takes a status tone only when it reports a real outcome, never accent for identity
(ACCENT-2). The mark never replaces the name.

**A palette the app owns goes in by slot.** Which colour a team, a room or an agent wears is the
app's business, so the Grammar owns no such palette: an `Avatar`, an `AvatarGroup` item and an `IconTile` take `tone={{ soft, ink }}` (a
`ToneSlot`: two CSS colours or `var()` refs of the app's own light and dark tokens), the plate and the letters or glyph on it, the same way the
Grammar takes an app's icons. The app keeps its palette, the helper that picks a pair from a stable key, and the 4.5:1 contrast of each pair in
its own tests. A status or an outcome never rides a slot; it takes its named tone.

## Plates of an initials mark
An `Avatar` with no image draws a generated mark (default) or the name's initials on a plate: `tone="accent"` (the accent soft pair), `tone="solid"` (the solid accent plate, `--accent` with `--accent-foreground`: the brand mark) and `tone="strong"` (the neutral strong plate, `--foreground` with
`--background`: the signed-in person among the others). Passing `onPress` to `Avatar` wraps it in a circle `PlainPressable` (40px touch target) while keeping `tone` and initials, so the account control of a bar is a strong lettered circle. `IdentityLockup markTone="solid"` draws the brand mark as the solid plate beside the name
(`accent` stays the soft one). A tone is a fact of the mark (whose it is), never a decoration: one solid plate per screen, the brand's.
Story `Navigation/Shell gaps (0.46.0)` `AvatarPlates`.

**The workspace switcher** (a lettered tile, the name and a caret, `:12`, `:216`) is composed, not a Button feature: `DropdownMenu` or `Popover` with an `IdentityLockup` (a lettered mark, the name, a muted line) as its `trigger`, in the bar's `brand` slot. `Button` is not extended: its start slot is the primary's alone and a switcher is not a command.
A caret on the lockup is not provided (the lockup is drawn with no caret or button chrome); an app that wants one asks for it.

## Size
A round mark takes `size="sm" | "md"`, on the ramp [../scale.md](../scale.md) owns (`md` 40, the common size; `sm` 24, the icon size), and `lg` 56 for the identity being EDITED alone or a 56px interactive launcher (`Avatar size="lg" onPress={...}`; `--grammar-avatar-lg-size`), never in a list, a group (`AvatarGroup` has no `lg`) or a head. An IconTile is the row tile (40, round, a 20 glyph) leading a list row the reader presses, the head tile (48, round, a 24 glyph, `size="head"`) beside a page title or in an empty state, or the item tile (20, round, a 12 glyph, `size="item"`) leading a line of read-only content ("IconTile sizes" above); a status mark (`state`) is the round 40 or the round 20; with no subject its running ring turns, with a subject it stands still ([../scale.md](../scale.md) "The icon table").

## States
Skeleton keeps the mark's footprint.

## Owner split
- **Grammar owns:** initials, the colour a name gets (a stable palette of its tone tokens chosen by seed), group tiles and rows, marks, the AI Chip after a name, shapes and sizes.
- **Knowledge decides:** avatar vs tile vs badge; tile tone; step by copy.
- **App author decides:** the identity data (name, id, image) and the glyph's meaning.

## Initials, marks and the AI Chip
An avatar with no image draws one or two letters centred on a solid colour, the same for the same seed, for a person, an agent, a product or a shop alike. The Grammar writes that small SVG itself
(`packages/grammar/src/core/leaf/Avatar/initialsImage.ts`): nothing is fetched and no name leaves the page. An uploaded image overrides it. The round crop and the size ramp are the Avatar's.

- **The initials rule:** the first letter of the first word plus the first letter of the last word, uppercased, diacritics kept. A Vietnamese name is family name first and given name last, so `Nguyễn Văn An` is `NA`, `Đỗ Thị Hoa` is `ĐH`, `Lê Quang Đạt` is `LĐ`; the middle words never count. One word gives its first two letters (`Nivo` is `NI`); nothing readable is `?`. Composed and decomposed Unicode give the same letters.
- **The colour:** seed it from a stable id (the member id or agent key), so the colour stays put when a name changes; the letters come from the display name. A hash of the seed picks one of eight Grammar theme tones (light accent, success, warning, danger; dark success, warning, danger; foreground), and the letters take the light or the dark ink, whichever contrasts more, at least 4.5:1 on every entry. An app never picks it.
- **The AI Chip:** the AI pill is off the avatar; an agent's avatar is initials only and `kind="agent"` only names it `Name (AI)` for assistive technology. The "AI" is a small neutral Chip right AFTER the name: `AgentName` (the name, then Grammar's Badge, default tone, no icon, at the CAPTION size: 12/16 in a 16px box with a 4px inset, on the name's baseline, never the 24px pill; the word is `agentLabel`, default `AI`). In a chat message the word after the sender is quiet text, said in every message. It is placed by the slot, through `isAgent`: `ListRow` (the row's title), the card head (`CardHead.isAgent`), `MessageBubble` (the sender line) and the members list (`ListBox` item). An app never places the Chip by hand.
- **A brand logo is the plain image** (owner 2026-12-02; `BrandMark`, `Avatar kind="logo"`, a mark's `logo`, a tile's `mark.logo`): the FULL image as its owner drew it, `object-fit: contain` in its size box, with no circle clip (a wide wordmark or a transparent PNG shows whole in its own shape), no plate, no tile ground, no border, no ring and no inset round it; a logo whose image is missing or fails falls back to its initials on the round plate, which is a safety net and never a choice: with no logo known, leave the mark out. Only the generic channel glyph (a mark with no `logo`) stands on a plate, and a broken account's danger ring is a status, not a plate. Story `Frames/Cards, lists and marks` `PlainLogos`.
- **Marks:** a provider or channel is its real brand LOGO: `Avatar mark={{ logo?, color?, ink?, tone? }}`. The app passes its own logo set through `logo` (a node or an icon source), drawn as the plain logo; for this slot Grammar brings none (the sets it does draw: "A product's logo" above). A provider never shows initials ("ZA", "FA", "TI"): with no `logo` the mark draws the generic channel glyph. The danger ring marks a broken account. The plate is a Grammar token (`--accent` by default; `tone` `accent` or `strong`), or a brand colour the app passes in as `color` with `ink` for the icon on it (brand colours are content, like `ColorSwatch`'s). The name still names it.
- **Connections:** the providers an agent or a workspace uses are an `AvatarGroup` of `kind: "logo"` items at the row's `size`, three then "+N" (`max={4}`, since the "+N" takes a slot); a lone one is an `Avatar kind="logo"` of the same `size`. An app's own content as a menu trigger is the exported `PlainPressable`.
- **The group:** `AvatarGroup items max` takes people and marks together, round, in one overlap and one "+N" pattern. `layout="row"` (default) overlaps them in a line (providers beside a name); `layout="grid"` is the Zalo-style identity (owner 2026-11-26: "nhóm k cần hình tròn"): NOT one big circle cut into tiles, but the square of one avatar holding small ROUND member avatars set close in a 2 by 2 cluster, never clipped by an outer circle. One member is the whole square; two stand on the diagonal (the first top start, the second bottom end); three are two over one (the third centred under the pair); four or more are three members and, bottom end, a count cell (the muted pair) that reads the number of members of the whole group (4, 5, 29; no plus). Each cell shows that member's initials, image or mark. `photo` (a group's own picture) replaces the cluster with one round Avatar of the same size, named by `label`; a group with no member shows the initials of `label`. `max` is the number of slots of the `row`, "+N" included (default 4): up to `max - 1` items show and the last slot reads `+N` for the rest (five items: three and "+2"); seven providers in a row with `max={6}` show five and "+2". The cluster ignores `max`: it never holds more than three members and the count. `overflowLabel` still receives the members not drawn.
- **Round at every size:** a circle Avatar is a square box (its size on both axes, an aspect ratio of 1, never squeezed by a flex row or stretched by a slot) clipped by a 50% radius, at `md`, at `sm` and wherever a size variable lands.
- **A customer's channel:** `Avatar channel="messenger"` (also `instagram`, `facebook`, `zalo`, `whatsapp`, `telegram`, `tiktok`, `gmail`, `line`, `viber`, `wechat`, `x`, `youtube`, `discord`, `googlechat`, and Grammar's own `email`) puts a small round logo badge on the avatar's bottom end corner: a third of the avatar at 40 and half of it at 24, on the logo plate, ringed in the surface so it reads over a photo and over initials alike, OUTSIDE the avatar's clip. The logos are simple-icons paths vendored in `CHANNEL_LOGOS` (CC0), in the brand colours of `--grammar-channel-*` (TikTok and X take the logo ink). The badge is named by `channelLabel` (the brand's name when omitted), so the person and the channel are one image for assistive technology. The badge never replaces the person's own image or initials. Story `Navigation & Data/Chat avatars`.
- **A broken account:** an item with `tone="danger"` is ringed in the danger token (an outline in its own box, no wider hit area).
- **The group shows alone:** no member names printed beside it; `max` slots, then "+N". The "+N" mark is always the neutral muted pair (the default plate, the muted foreground), never a generated or accent colour, at 24 and at 40.
- **The member list:** hover, keyboard focus or a tap on the group opens a non-modal list of EVERY member, the hidden ones too: each row its 24px avatar, its name and, for an agent, the small "AI" Chip (`AgentName`, the word `agentLabel`). It takes no focus; the pointer leaving, Escape, a blur or a press outside closes it. Inside a whole-card link (`SurfaceCard wholeAction`) the group passes `hasMemberList={false}`: a link holds no control of its own.
- **The words:** the group is named by the app's own `label` (also the list's name) or `describe` ("A, B và 3 người khác"). Grammar writes no sentence.
- **An agent's display name** should not contain "AI" ("Trợ lý bán hàng", not "Sales AI"): the Chip after it already says so. Documentation only; nothing checks it.
- **The lint:** two `Avatar` siblings, or an `Avatar` returned from `.map()`, outside an `AvatarGroup` is an error, `starci-grammar/avatar-row-uses-group` (`DNA-COMMON-AVATAR-ROW-GROUP`).

## Rules
ACCENT-2, COLLECTION-3, FE-APP-SHELL-3. Proof: TASTE-5, A11Y-2.
