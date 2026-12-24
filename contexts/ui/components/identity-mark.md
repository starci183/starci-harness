# Identity mark: Avatar and IconTile

Contract: [Avatar](../../grammar/contract.md#avatar). Vendor: [Avatar](../../grammar/heroui.md#avatar). How marks are drawn: [core](../../grammar/core/look.md#marks-and-media), [offset-pop](../../grammar/offset-pop/look.md#marks-and-media).

## Job
A compact anchor that helps the reader scan peers, always beside the visible name it belongs to and never in its place.

## Choose

Which component: [pick/recognise/identity-mark.role](../pick/recognise/identity-mark.role.yaml) `identity-mark.choose.role` (which mark stands beside a name), `identity-mark.choose.logo` (when a product's logo is due and what draws it) and
`identity-mark.choose.status` (what a mark that shows a state carries). A number or a list of numbered stages: [pick/state/state.progress](../pick/state/state.progress.yaml) `state.choose.progress`.

Choice `identity-mark.choose.group`: how an `AvatarGroup` stands. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| room | the group is the identity of a room or a conversation | `layout="grid"`, or the group's own `photo` in its place | judgement |
| inline | it rides a row, a table cell, a chip or a summary, like an icon ("5 việc của [group]", the providers on an agent card, the agents on an account row) | `size="sm"` | judgement |
| alone | it stands on its own: a row's lead, a header, a detail view | `size="md"`, in the lead's column or the header's mark slot | judgement |

The sizes: [avatar.size](../../grammar/rule/size/avatar.size.yaml); a launcher the reader presses may take `lg` too.

## IconTile sizes
Which one: [tile.size](../../grammar/rule/size/tile.size.yaml). Inside one row the parts below its head are `item`: the head is what is pressed, the parts are read. A list of read-only lines is drawn as lines, never as the pressable rows of a list section.

## A product's logo

A product or a service named as an option, a row's name or a title carries its real logo beside the name. In a running sentence it never does, and no component draws the logo of a company that only a sentence mentions. With no logo known the
name stands alone: nobody draws, traces or generates one. `identity-mark.choose.logo` owns when it is due and which component draws it; this section owns the names.

A logo the Grammar draws is asked for by NAME, or in an option by its constant. Any other logo is the owner's own file, passed as `src` or as a node (`Avatar kind="logo"`, a mark's `logo`, a tile's `mark.logo`, a `ShareTargets` target's `logo`).
A name belongs to its own set: `zalo` is a channel, not a diagram icon. All of them are under `packages/grammar/src/core/`:

| Set | File that holds the names | Asked for by |
| --- | --- | --- |
| identity providers | `leaf/BrandMark/index.tsx` | `SocialSignIn`; never placed by hand |
| channels | `logos/channelLogos.ts` (`CHANNEL_LOGOS`); `email` is Grammar's own envelope, no brand | `Avatar channel`, the badge on a person |
| technologies | `logos/techLogos.ts`, aliases in `ext/graph/diagram/techIcons.tsx`; `database` and `service` are outline marks, no brand | a `MermaidDiagram` node's icon |
| options | `logos/coreLogos.ts`; the few every page carries by name, any channel or technology above by its exported constant (`logo: redisLogo`) | the `logo` of a `RadioGroup` or `Select` option |

An avatar given as data (a list row's `leading`, a tile's `mark`, a `DescriptionList` `lead`) takes a logo of the Grammar as `mark: { logo: <BrandMark name={facebookLogo} /> }`, and the owner's own file as `src`.
A `ShareTargets` target takes no name: the app passes the logo itself.

## Status marks

An app passes the state and never picks its tone, its glyph or its motion. Two marks say a state, and never both as two large circles side by side:

- **(A) the inline status**, `InlineStatus state label meta?`: glyph, words, time. For a status word in a row or a cell, a legend, a graph edge label, and what trails a tile.
- **(B) the status tile**, `IconTile state`: what leads the row.

What the tile carries depends on the reader's question ([pick/recognise/identity-mark.status](../pick/recognise/identity-mark.status.yaml) `identity-mark.choose.status`):

| The reader asks | Situation | The tile carries | What trails |
| --- | --- | --- | --- |
| "How far along is it?" | the steps of ONE thing: a run's step list, a setup checklist, the all-clear | the status glyph (`IconTile state` with no `source`) | the step's name is the subject; time or meta trails, never a status word |
| "Which thing is which?" | DIFFERENT things side by side: a run or workflow list, notification rows, chat run cards | the subject's icon on the state's plate (`IconTile source state`, a row's `leading: { icon, state }`) | the status as (A), then the time |

- A person's own current step in a setup checklist is in progress and nothing spins. The step the SYSTEM works on is `state: "running"`.
- `Stepper marks` sets the whole flow (`number`, or `symbol`) and a step's own `mark` wins, so a numbered flow may show the pause on the one step that waits for the reader. What the reader must do stands in that step (`action`, vertical),
  never in a row under the steps.
- The hand-composed lens ([gallery](../../project/gallery.md) PROJECT-GALLERY-8) flags a hand-drawn status circle.

## The subject tile of a workflow

A workflow (and a run or thread of it) wears ONE tile wherever it stands: its page head (`size="head"`), every list row that names it (`leading: { icon, activity }`) and a line of text that names it (`size="item"`). It is
`IconTile source activity`: the workflow's OWN icon, toned by what its run is doing. A subject with its own picture passes `image` in place of the icon. This is for a workflow's own mark only; a step and a Timeline take the status tile.

| `activity` | State |
| --- | --- |
| `running` | in progress |
| `inProgress` | a person is on it, over hours or days: a lesson, a milestone, a skill |
| `needsYou` | waits for the reader to approve, choose or fill in |
| `ask` | the agent asks the reader back; the glyph may be the app's own mark |
| `pending` | waits on something else (a customer, a time, a payment) |
| `done` | finished with a result |
| `error` | a step failed |
| `expired` | a wait for the reader ran out |
| `stopped` | a person or a rule stopped the run |
| `idle` | at rest, not run yet |

Several of these look alike, so the status words beside the tile (a toned `Badge` or an (A) status) tell them apart. A run's step-mark state maps through `MARK_STATE_ACTIVITY`; an app never keeps its own map. Story `Status marks`.

## step-sequence
`StepSequence` is the list of numbered stages the reader only reads: steps whose sentences wrap to any length (`orientation="vertical"`; never a "1." typed into a title, and not `ListRow leading.position`, whose description is short), a linked
stage chain, or a repeating cycle. `relation` is a fact (`ordered`, `chained`, `cycle`); there is no "marketing" look. Live progress of a run or a form stays `Stepper`. A lone numbered circle is `IconTile step`; a numbered list that is
no progress (the lessons of a course) leaves `progress` out.

## The tone of a mark
Tiles are neutral; a tile takes a status tone only when it reports a real outcome, never accent for identity (ACCENT-2).

**The plate of initials** says whose the mark is, never decoration: `tone="solid"` is the brand's own mark (`IdentityLockup markTone="solid"`), one per screen; `tone="strong"` is the signed-in person among the others; `tone="accent"` the quiet
brand plate. Story `Catalog/Avatar` `AvatarPlates`.

**A palette the app owns goes in by slot.** Which colour a team, a room or an agent wears is the app's business: an `Avatar`, an `AvatarGroup` item and an `IconTile` take `tone={{ soft, ink }}` (a `ToneSlot`). The app keeps its palette, the helper
that picks a pair from a stable key, and the contrast of each pair in its own tests. A status or an outcome never rides a slot.

**The workspace switcher** (a lettered tile, the name and a caret) is composed: `DropdownMenu` or `Popover` with an `IdentityLockup` as its `trigger`, in the bar's `brand` slot. It is no `Button`: a switcher is not a command. The lockup draws no caret.

## Initials, marks and the AI Chip
- **A picture stays put when its `src` changes**: a new `src` with the same origin and path is the same picture (a presigned URL changes only its query). A picture whose bytes change takes a new path.
- **The seed.** Seed the colour from a stable id (the member id or the agent key), so it stays put when a name changes; the letters come from the display name, first and last word. An app never picks the colour.
- **The AI Chip.** An agent is named by `isAgent` on the slot that holds its name: `ListRow` (the row's title), the card head, a tile, `MessageBubble` (the sender line), a `ListBox` item; elsewhere by `AgentName`. An app never places the Chip by hand.
  The display name should not contain "AI" ("Trợ lý bán hàng", not "Sales AI"): the Chip after it already says so.
- **Marks.** A provider or a channel is its real logo: `Avatar mark={{ logo }}`, from the app's own logo set. It never shows initials ("ZA", "FA"); with no `logo` the mark draws the generic channel glyph. A brand colour goes in as `color` with `ink`.
- **Connections.** The providers an agent or a workspace uses are an `AvatarGroup` of `kind: "logo"` items at the row's `size`, three then "+N" (`max={4}`, since the "+N" takes a slot).
- **A customer's channel** is `Avatar channel="messenger"`: a badge on the person, never in place of their image or initials; `channelLabel` names it.
- **A broken account** is an item with `tone="danger"`.
- **The group shows alone**: no member names printed beside it, because pressing or pointing at it lists every member. Inside a whole-card link (`SurfaceCard wholeAction`) pass `hasMemberList={false}`: a link holds no control of its own.
- **The words.** The group is named by the app's `label` or `describe` ("A, B và 3 người khác"). Grammar writes no sentence.

## Rules
ACCENT-2, COLLECTION-3, FE-APP-SHELL-3. Lint `starci-grammar/avatar-row-uses-group` (`DNA-COMMON-AVATAR-ROW-GROUP`). Proof: TASTE-5, A11Y-2.
