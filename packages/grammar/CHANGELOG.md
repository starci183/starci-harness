# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.68.13 - 2027-01-03

- Fixed: the `endBand` of a `Board` taller than the screen stands at the foot of what is seen while a card is held, over the cards and with a shadow; it lay below the last card, out of reach. Under a board that fits it stands where it did. App follow-up: none.

## 0.68.12 - 2027-01-03

- Fixed: the count beside a long name in a `FileTree` is whole; "45" read "4". A `hint` of words gives way before the name, down to one word, and is whole where the row has room; a row no longer runs out of a pane 240 wide. App follow-up: none.
- Fixed: a card of a `Board` dropped below the cards of a short stage lands in it; nothing happened. While a card is held every stage is as tall as the longest and the one under the card lights up; at rest each is as tall as its cards, as before. App follow-up: none.

## 0.68.11 - 2027-01-02

- Added: `face="grey"` of a `border` `Button`: on the grey of the page it is filled in a grey a step darker than the ground, with no line, light and dark. Without it the button is white with a line there, as before. Core paints it; Offset Pop keeps its outline. App follow-up: none.
- Fixed: a `Button` of Core shows the ring of `--focus` under the keyboard's focus in every look; only `link` and a button on a coloured band had one. So does the circle inside a field or a composer. App follow-up: none.

## 0.68.10 - 2027-01-02

- Fixed: a pane of a `PaneGrid` on the right that folds to a drawer opens against the right edge; it stood at the left. App follow-up: none.

## 0.68.9 - 2027-01-02

- Fixed: a long name in a `PaneHeader` is one line, cut with an ellipsis, from 48rem up; it took a second line, for the rule that shares a heading's words between its lines won over it. App follow-up: none.
- Fixed: an `IconButton` in the `status` of a `PaneHeader` stays beside the name in a narrow head, so heads side by side keep one height. A `Badge` or `StatusDot` takes the next line as before. App follow-up: none.
- Look: a value of a `BarChart` that a capacity line would run through stands over the line, and no value has a white edge any more. App follow-up: none.

## 0.68.8 - 2027-01-02

- Added: `ButtonGrid` (`label`, `columns`, `items`), buttons joined into one block: one frame with round outer corners, square cells that touch, one line between them, each cell the one control height (40, 44 on a phone) and a glyph alone a square. The rows follow from the number of items, and the last cell fills a short last row. Each item has its own `onPress`, or the grid has one chosen cell: `selectedId` (`null` for none) and `onSelect`. A cell shows its `label`, a glyph alone (`isIconOnly`, `source`), or the label at the start with a `detail` and an `endSource` at the end. The cell under the pointer and the chosen one take the family's neutral ground (light grey in Core, never the accent). In Offset Pop the block is one key: ink lines of 2 and one wall under it. App follow-up: bordered `Button`s or `IconButton`s that the app put side by side in a rounded box of its own (zoom in and out, the views of a room) become one `ButtonGrid`, and the box goes.
- Look, Core: a composer (`Textarea` that sends, or stands in a chat) follows the ground it stands on, as a field does: on the grey of a page it is white with one line, in a white pane or card it stays the soft grey. It was grey on grey in a pane without a white of its own. App follow-up: none.
- Added: `wholeAction.isCurrent` of a `SurfaceCard`: what the card opens is open now. The card is ringed in the ink of its words and its press carries `aria-current` (`true` on a button, `page` on a link). App follow-up: a box an app put round a card to say so goes.

## 0.68.7 - 2027-01-02

- Added: the logos of three coding agents, `claudeCodeLogo`, `codexLogo` and `antigravityLogo`, for an option's `logo`, a menu item's and a `Button endCaret`'s `startBrand`. An agent is drawn by its own mark: Claude Code is not `claude` and Codex is not `openai`. App follow-up: an option that names one of the three takes its constant.
- Added: `DropdownMenuItem logo`, as an option's of a `Select`, and `startBrand` on a `Button endCaret` with any logo of the Grammar. App follow-up: none.
- Added: `DropdownMenu phoneSheet` with a title and the words of its close button: at most 480 wide the menu is a sheet on the bottom edge. Without it a menu stands at its trigger everywhere. App follow-up: none.
- Look: a group of a `DropdownMenu` that has a heading is divided from what is over it by room alone; a line stands where a part without a heading follows. App follow-up: none.
- Look: two choices in a composer's foot (`Textarea footStart`) share its row on a phone: a short name keeps its room, the long ones are cut. App follow-up: none.

## 0.68.6 - 2027-01-02

- Look, Core: on the white a line stands between rows that are only read, as between rows with a command, so the lists of one page are one look. A row that is itself pressed still has none. App follow-up: none.
- Look: a `BarChart` with `showValues` draws no grid and no numbers at the side, which said each value twice; with `quiet` its resting bars are a light grey and the chosen one the ink. A capacity line passes behind the values, and a value keeps to one line. App follow-up: give `formatY` short words ("1.5 m"); drop a `yAxisLabel` on a chart with `showValues`, it is not drawn.
- Fixed: a `CheckboxGroup` or a `RadioGroup` in the `reveal` of a `RadioGroup` kept no mark and was drawn as the cards around it, so nobody saw what was ticked. The rules of a look now reach the group's own rows alone, in both families. App follow-up: none.
- Added: `Textarea footStart`, a place at the start of a composer's foot, for who answers. The box then always has two rows: the words over its whole width, and the foot with this at the start and the commands at the end. App follow-up: none.
- Added: `Button endCaret`, the trigger of a `DropdownMenu` that shows what is chosen now: a small mark (`startContent`), the name, cut with an ellipsis where it is narrow, and the caret. In a bar or a composer's foot it is bare. App follow-up: none.
- Look, Core: the tick of a `DropdownMenu` stands at the end of its row, and the one chosen of several has a ground. App follow-up: none.
- Added: `AvatarGroup total`, the number of people the group really has when `items` holds only some: "+N", `overflowLabel` and `describe` count from it, and the member list ends with a line for those it cannot name. App follow-up: none.
- Look: the bars of every `BarChart` have round tops and grow no wider than 56. App follow-up: none.

## 0.68.5 - 2027-01-02

- Look: `Timeline` and `Stepper` draw one line and one set of marks. The line is 2 wide, green after a step that is done, red after one that failed, grey ahead; a done step is the check on the soft green plate, a running one the amber ring. The line of a `Stepper` was a grey hairline, dashed ahead, and its done step a grey plate; the line of a `Timeline` was grey after a failure. In a column the two have the same distances and the same small line under a name. `kind="bar"` is as it was. App follow-up: none.
- Look: the small turning ring of `IconTile state="running" size="item"` is amber everywhere, as on a `Timeline`. It was blue outside one. App follow-up: none.
- Added: a `border` `Button` that makes a new thing takes `startGlyph="plus"`, and no other glyph. App follow-up: none.
- Added: `Cluster justify="equal"` puts exactly two buttons side by side in equal halves of a narrow card; on a wide one each stops at 14rem. App follow-up: none.

## 0.68.4 - 2027-01-02

- Fixed: the menu behind the `more` item of a `Sidebar` stands beside the sidebar and uses the whole height of the window. It opened upwards over the sidebar and the top bar, and a long one had to be scrolled to its last page. In a drawer it opens as before. App follow-up: none.
- Fixed: the `trailing` of a page behind `more` (a lock, a status dot) is drawn at the end of its row and read out as its description, as in the sidebar itself. It was dropped. App follow-up: an app that wrote the reason into the page's label moves it back into `trailing`.
- Added: an item of a `DropdownMenu` takes `trailing`, and the menu takes `placement="end"`. App follow-up: none.

## 0.68.3 - 2027-01-02

- Look: the options of a `RadioGroup`, a `CheckboxGroup` and a `GradedChoice` stand 8 apart, and the name of a group (or its guidance) stands 16 over the first of them, in both families, with a mouse and by touch. The name stood 8 over them and they stood 12 apart, so it read as one more option. Options along one line keep 12 between them. A `segments` bar of Core stands 8 under its name, as an input does. App follow-up: none; an app that corrected the distance itself takes its correction out.
- Fixed, on a phone: while a group of `rows`, `tiles` or `segments` loads, its boxes stand as far apart as the options that follow. They touched. App follow-up: none.
- Added: the style rule `group-gap-order` of this package refuses options that stand as far apart as their name. App follow-up: none.
## 0.68.2 - 2027-01-02

- Added: an option of a `Select` or a `ComboBox` takes `avatar: { src, seed, kind }`: the picture of the person it names, or the initials of its label (`{}`), in the list and in the control once chosen. An option of a `ComboBox` takes `logo` and `icon` too. App follow-up: none.
- Added: `ComboBox filter="none"`, for options that are the answer to the typed text already (a server searched by phone): every one is listed. It dropped those whose label does not hold the typed text. App follow-up: give a list searched by a server `filter="none"`, and take words out of a label that stood there only to keep the option in the list.
- Fixed: the `emptyState` of a `ComboBox` shows while typing. An empty list closed before anybody read it. App follow-up: the line "nothing found" or "searching" that an app keeps in `description` goes into `emptyState`.
- Fixed: a screen reader reads the error of an `OtpInput` out as it appears, while the cursor is still in the cells. App follow-up: none.

## 0.68.1 - 2027-01-02

- Look: the two marks of `EntryHead identity` lap over each other: each 36 in a square of 56, the first at the top left, the second at the bottom right and in front, parted by an edge of 3 in the colour of the page. They stood side by side, each 56 on a white plate. App follow-up: a pair of logos the app lapped itself goes into `identity`.
- Added: `OtpInput align="center"`, for a step whose one thing is the code: the label, the cells, the help and the error stand in the middle of the column, and a long error wraps under the cells without moving them. App follow-up: an error drawn in a centred `Text` under the cells becomes `errorMessage`, so that a screen reader ties it to the field.

## 0.68.0 - 2027-01-01

- Added: `OtpInput` keeps the contract of every other field: `value` (the app holds the code, and `""` empties the cells), `errorMessage` and `description` under the cells, `isRequired`, `isLabelHidden`, `span` and `autoFocus`. Its label stands 8 over the cells and its help 4 under them, so in a `Grid kind="form"` it is level with the `Input` beside it. App follow-up: an error written in a `Text` under the cells becomes `errorMessage`; a `key` that changes only to empty the code becomes `value`; a script that puts the cursor in the first cell becomes `autoFocus`.
- Fixed: a code pasted as a message writes it ("123 456", "123-456", a space before it) fills the six cells of an `OtpInput`. It filled none. App follow-up: none.
- Breaking: `OtpInput` takes no `labelledBy` and no `describedBy`. App follow-up: the heading that named it becomes `label`, with `isLabelHidden` where the heading stays in view; the text that described it becomes `description` or `errorMessage`.
- Fixed: while a `ProportionBar` loads, its dots are grey and its legend holds the size of its own words, the row of `rest` too. App follow-up: give it the parts and the `rest` it will have while it loads, where they are known.
- Look: a bar of a `BarChart` has one look, whether another bar is marked or none is: the `tone`, or one grey with `quiet`. A marked bar (`highlight`, `highlightLast`) is the ink, or `highlightTone`. The bars beside a marked one were pale, and a `quiet` chart with no mark was near black. `barFills` and `barMarkFills` give the same colours, `CHART_QUIET_INK` is the ink, and `CHART_QUIET_BAR` is the new grey. App follow-up: a legend drawn by the app for a `quiet` chart takes `CHART_QUIET_BAR` for the bars that are not marked; drop a `highlight` passed only to keep the bars pale.
- Fixed: the name of a limit (`capacity`) on a `BarChart` or an `AreaChart` stands over the drawing, at its end, with a few dashes of its line. It lay on the bars. App follow-up: none.
- Look, on a phone: in a `PageHeader` with one button, the description stands 4 under the title, beside the button. It was pushed down by the height of the button. A title too long for one line beside the button still takes the whole width, with the button after the facts. App follow-up: none.
- Fixed, on a phone: a disabled button with its `disabledReason` is as wide as the button beside it when the foot of a `Dialog` or a `Drawer` holds them in a `Cluster` or a `Stack`. Under the fields of a `Fieldset`, on a touch screen, the two stand level. App follow-up: none.
- Look: a `Select isReadOnly` looks and reads like a read-only `Input`: in Core its value with no box and no arrow, in Offset Pop the dashed box. It is a read-only text field to a screen reader, it takes the focus, and the form still sends its option. A read-only `Input` of Core has no white fill behind its words any more. App follow-up: a `Select` swapped for an `Input` or a text where it may only be read goes back to `Select isReadOnly`; a test that finds it as a button finds it as a text field.
- Look: in a `Grid kind="form"` a field left alone on its row fills the row: the last of three, one before a `span="full"`, the only one. App follow-up: delete `span="full"` on a last field that had it only to close the hole.
- Look: an `EmptyNotice` stands in the middle of its region, with its icon or as a line (`mark="none"`). The line stood at the start edge. App follow-up: drop a wrapper that centred a line.
- Added: `EntryHead identity` takes two marks, `{ marks: [<Mark />, <img ... />], name: "Northstar and Cedar Thread" }` (the type `EntryHeadPair`): each 56, the second 8 over the first, read out as one image by its `name`. One mark stays 40 and decorative. App follow-up: two logos the app laid over each other above an `EntryHead` go into `identity`.

## 0.67.2 - 2027-01-01

- Fixed: a title of `EntryHead` that takes two lines stands in the middle, as the mark and the line under it; it stood at the start. App follow-up: none.

## 0.67.1 - 2027-01-01

- Look: the two controls that page a strip of `Tabs` or a `HorizontalScrollRegion` are bare carets of 16, with no edge and no fill, each in a gutter of 28 beside the content. They were bordered circles of 40, and in a region they lay over the content. The press area stays 40, and 44 by touch. App follow-up: drop a style that took the edge or the fill off them, and a test that finds them as an `IconButton`.
- Fixed: the six cells of an `OtpInput` never scroll, so no arrow stands over the first and the last one: in a row that centres it they stood there all the time. In a column under 268 (a dialog on a 320 screen) the cells narrow together, and its loading shape does too. App follow-up: drop a fixed width put round the field to keep the arrows away.

## 0.67.0 - 2027-01-01

- Fixed, Core: the views (`Tabs`) under the name of a side pane have no line under them where nothing follows them in their `PaneSection`, and what stands below keeps 16 from them. Their height is the one they have with a list after them. App follow-up: drop a `Stack` that wraps the `PaneHeader` and the `Tabs` only to keep that line away.
- Look, Core: a field (`Input`, `Textarea`, `Select`, `SearchField` and the rest) and a `Button variant="border"` follow the ground they stand on, everywhere. On white (a card, the white pane, a dialog, a drawer, a popover) they are outlined: clear, with one line. On the grey (the page, a pane or a rail beside the white one, an `Inset`, a card inside a card) they are raised: white, with the same line. They were a grey fill there. A bordered `IconButton` follows its ground too. The composer, the segmented views, a bare icon button and a control in an `Alert` or a message keep their look. The heights are the same. App follow-up: none.
- Fixed, Core: a `Select appearance="pill"` or `"compact"` wears the same edge as every other field; the first cell of an `OtpInput` shows its whole line; in forced colours every field shows its edge. App follow-up: none.
- Fixed: in error, a `Textarea` with commands in its box (`startAction`, `endActions`, `send`) has one line round the box, no second one round the words, and the line is 2 wide while it has the focus. In Offset Pop a `ComboBox` in error has one line too. App follow-up: none.
- Look, Core: a `Textarea` with commands in its box but no `send` and no `onSubmitShortcut` is a field of a form and looks like one; it wore the fill of a chat's composer. In a `ChatFrame` it stays a composer. App follow-up: none.
- Fixed: a `Button` with a line (`variant="border"`, a key of a card's keyboard) whose height follows its label (`width="fill"`, `"wrap"`, `"fill-narrow"`) is 40 with a logo or an arrow in it, as the primary beside it; it was 42. A `Textarea` of several lines is as tall while it loads as when it is ready; it was 4 lower. App follow-up: none.
- Fixed: a `Link` that stands alone in a `Stack`, a `Cluster`, a bar or a foot has the line of its size (14 on 20), so it stands level with the `Text` beside it; it was 21. Inside a sentence it keeps the line of its paragraph. App follow-up: none.
- Added: `EntryHead` (`identity`, `title`, `description`, `isLoading`), the head of a page that stands before the app: the mark held 40 high, the h1 at 24, one muted line, all centred, with 32 under it. The mark is the app's logo (an `img` or an `svg`) or an `Avatar shape="rounded"`, which draws two letters.
- Breaking: `EntryFrame layout="centred"` takes no `identity`. App follow-up: `identity={<Mark />}` and the `Heading` in the form become one `<EntryHead identity={<Mark />} title="..." description="..." />`, the first child of the form.
- Look, both families: the form column of a centred `EntryFrame` spaces its children by 16. The `footer` stands 32 under the form, no longer at the foot of the page, and the two stand in the middle of the window as one block, a phone's too; a block taller than the window starts at its top. In Offset Pop the button of a job (a `Stack` in the `footer`) stays at the foot of the screen. App follow-up: drop the `Stack` that only spaced the head, the notice, the form and the links.
- Changed: `tools` of `EntryFrame layout="centred"` is optional: left out, there is no top bar and no room for one. App follow-up: delete `tools={null}`.
- Added: `LanguageChoice` (`label`, `options`, `selectedId`, `onChoose`), the names of the languages as words in a row, for the `footer` of a centred `EntryFrame`. App follow-up: a language switch in `tools` or built by hand becomes `footer={<LanguageChoice ... />}`.
- Look, Core: a centred entry with no card in it stands straight on the grey, 360 wide. With a `SurfaceCard` it stays 424. App follow-up: in a sign-in and a sign-up, drop the `SurfaceCard` in the `EntryFrame`.
- Changed: `SocialSignIn` stands under the form: the divider first, its word in the body size (14), then the buttons, 8 apart. `dividerLabel` is optional. App follow-up: move `<SocialSignIn>` from above the `Form` to under it; where no form stands above it, delete `dividerLabel`.
- Rule: a picture on a failure stands only on the two pages Next.js itself falls back to, an address nothing answers (`not-found.tsx`, in the app's frame or without it) and the whole app gone (`global-error.tsx`). A record that is gone from a page that is there, the ordinary 404, is `EmptyNotice isError reason="missing"`, and one page that failed in its frame `scope="page" isError`: an icon. Look: nothing moved. App follow-up: search for `systemPage` and for a plain `EmptyNotice` that says something is gone, and give each its case.

## 0.66.3 - 2027-01-01

- Look, both families: words of somebody else stand in a quiet box (the secondary ground, the item corner, the nested inset) with no line at their start: a `Quote`, a quote in a `Markdown` article, a quote and a callout in a `RichNoteSurface`. A callout keeps its tone in its title. Removed with the line: the CSS value `--starci-core-quote-edge`. App follow-up: none.
- Look, Core: a list pane whose name has views under it starts at the same height beside a chat as beside a page to read. The views moved by 12 between the two (4 on a phone). App follow-up: none.
- Look, Core: a `PaneHeader` with `headingLevel={1}` draws its name at the size of a page's name (18 on a 26 line) in every pane. It was 14 in the pane of a list. App follow-up: a pane that is not named by the page's own name takes level 2.
- Look, both families: the legend of a `Fieldset` and the title of a group in a `SchemaForm` take the group label's type (12 on a 16 line) and the muted ink; they were 16 and 14. The title of a form, the name of a group and the name of a field are told apart again. App follow-up: none.
- Fixed: in a `MessageBubble` the words of an `Alert` wrap and its one button goes under them wherever the message is narrow, no longer on a narrow screen only; a `SurfaceCard` or a `Section` list in the words of a message takes the message's width, no longer none. App follow-up: none.
- Look, both families: a `Section kind="list" trail="aligned"` has columns only where the list is wider than 40rem, no longer 30rem. In a narrower one a row keeps no room for an end it does not carry, and the words keep 12rem at every width. App follow-up: none.
- Fixed: in a step graph, long words on the two sides of an `if` stand clear of its diamond. App follow-up: none.

## 0.66.2 - 2027-01-01

- Fixed: a `TextAction` in a `Text`, a paragraph, a `Timeline` title or a `DescriptionList` is as tall as its words, so one of two lines no longer lies over what follows it. Its press area is unchanged. App follow-up: none.

## 0.66.1 - 2027-01-01

- Fixed: a closed overlay (Drawer, Dialog, menu, tooltip) leaves no hidden element beside its trigger, so what stands before it is the last of its pane again: an `EmptyNotice` in a page with a Drawer stands in the middle. App follow-up: none.
- Fixed: in a `MessageBubble` the one button of an `Alert` goes under the words when they are longer than the room beside it and have no 12rem there; a short name keeps the button at the end of its row. App follow-up: none.

## 0.66.0 - 2027-01-01

- Look, Core: the title of a Dialog or a Drawer stands 8 above what follows it, with or without a description. It was 12 and 21: the close button no longer adds height to the head.
- Look, both families: 14px text stands on a 20 line everywhere (`--grammar-type-body-line`, the description of an overlay or a page header, a Popover, a toast, a caption of a picture). It was 20, 21 or 22. Long reading keeps its own lines.
- Look, both families: the fields of a `Form`, a `Fieldset`, a `SchemaForm` and a `Grid kind="form"` stand 16 apart, no longer 32. The groups of a form (`Fieldset`, `Section`) stand 32 apart.
  App follow-up: a `Stack` that holds fields takes `gap="row"`; `gap-proximity` of `@starci/eslint-grammar` 0.66 names each place.
- Removed: the coloured bar at the start of a row: `edgeTone` and `verdict` of a list row, `edgeTone` of a `DataTable` row, and the type `RowEdgeTone`. App follow-up: the tone goes on the row's round tile (`leading: { icon, tone }`) and its words say what it means; an accent edge on the item being read is `isCurrent`.
- Removed: `gap` of `Grid kind="form"` and the type `FormGridGap`. App follow-up: delete the prop.
- The package's own sheets name every distance: a padding, margin or gap reads a token, and the gap tokens hold the numbers of `spacing.ts` (`starci-grammar/spacing-scale`). Look: nothing moved by it.
- Look, both families: a selected row of a `DataTable`, in the table, the phone list and the cards, takes the neutral fill of a current item and no longer the accent; its tick keeps the accent.
- Look, both families: the detail of an open row in a table wider than its region takes the width of the region and stays in view while the columns scroll. App follow-up: none.

## 0.65.1 - 2027-01-01

- Look, both families: in a step graph on a wide screen the columns of a fork grow, together, until the name and the line of each card stand on one line beside what ends its row, up to the width of a step on the main road (`stepRowWidth`; the boxes give `oneLine`). A phone keeps the stacked cards.
- Changed: the types of a `SurfaceCard` tile are shorter: `mark` and `poster` are two optional props, and a tile has one `badge`, or `badges` with a `figure`. A poster that is one of several pictures compiles again beside optional badges. Look: nothing moved. App follow-up: none.

## 0.65.0 - 2027-01-01

- Look: nothing moved.
- Changed: the line follows `@starci/eslint-grammar` 0.65, whose rules are in three parts (common, core, offset-pop) and hold the elements, classes and tokens that `@starci/eslint-canon-fe` held. The two are taken together.
  App follow-up: raise both in one change.
- Removed: the lint rule `starci-grammar/no-graph-or-animation-library` of the package's own config; `check:libraries` reads the same imports and is the one check. App follow-up: none.
- Changed: README and comments say each rule once: no list of what an app may set beside `GRAMMAR_THEME_CONTRACT`, no dead rule names; the Text role laws are read in the lint and the measured checks. App follow-up: none.
- Removed: the law, role, token and threshold records of `contract/`, which no command reads any more; `contract/vendor/` stays, reduced to what `check:parity` reads.
- The doc comments say when to take a part and what it is; version numbers, doubled lines and the tier before a name are gone from them. No code, style or look changed. App follow-up: none.
- Removed: `tone` of `PaneSection scroll` and of `VerticalScrollRegion`, and the type `VerticalScrollRegionTone`. App follow-up: delete the prop.
- Removed: `size` of `Switch` and the type `SwitchSize`; the switch stamps `data-grammar-switch-kind` alone. App follow-up: delete `size="control"` and `size="lg"`; write `kind="compact"` for `size="md"`, which draws the smaller track.
- Removed: union members that drew as another one: `TextAction size` `sm` and `control` (the default is `md`), `RelativeTime size="md"`, `SkeletonSize` `lg`; `Skeleton shape="button"` takes no size. App follow-up: delete the prop (a `lg` circle is `md`).
- Removed: the graph's second words. App follow-up: a status `waiting`, `failed`, `idle` is `wait`, `error`, `todo`; a kind `trigger`, `execute`, `output` is `event`, `action`, `end`; `FlowStatusInput` is `FlowStatus`, `StepKind` is `FlowKind`, and `normalizeKind` is gone.
- Removed: second names of one export. App follow-up: write `ListRowData` for `SectionRow`, `TileActivity` for `StepCardActivity`, `LayoutPort` for `StepBarPort`, `GROUP_TONES` for `CLUSTER_TONES`, and `COMMON_SPACING_SCALE`, `CommonSpacingStep`, `CommonSpacingValue` for the `STARCI_CORE_` / `StarCiCore` and `OFFSET_POP_` / `OffsetPop` ones.
- Removed: second names of one CSS value. App follow-up: write `--grammar-text-xs` for `--grammar-text-2xs`, `--grammar-text-md` for `--grammar-text-sm`, `--grammar-leading-md` for `--grammar-leading-sm`, and `--info*` for `--informative*`, which left `GRAMMAR_THEME_CONTRACT`.

## 0.64.143 - 2026-12-31

- Look, Core: Core is HeroUI. `core/theme.css` sets only the brand accent pair, the font and the Terminal tokens: every grey, status hue, shadow and field token is HeroUI's own, light and dark.
## 0.64.143 - Look, Core: Core is HeroUI. `core/theme.css` sets only the brand accent pair, the font and the Terminal tokens: every grey, status hue, shadow and field token is HeroUI's own, light and dark.
- Fixed, both families: in a step graph laid by `layoutSteps` the road into a step that wears an edit tag is long enough for its "+" to stand clear of the tag. The boxes say it (`stepCardBox`, `stepShapeSize`, `loopNodeBox` give `hasTag` from the props they are given).
- Added: `PlacedGraph` takes `fitWidth`: the first view fits the frame's width, so a tall flow opens at up to 1 and runs on below. Off unless asked, as the canvas is.
- Fixed, both families: on a phone a `PaneHeader` with one button beside its "..." keeps both beside the name: the name takes up to two lines, broken between words, and the line under it is one line; only a word wider than its room sends them under. Core: the arrow back stands on the pane's inset.
- Fixed, both families: `Section` lists with `trail="aligned"` that stand together in one column share their end columns, so a list without commands puts its times where the list above puts them.
- Fixed, Core: the close button (and every bordered button) of a `Drawer`, `Dialog` or `Popover` opened from a `PaneHeader`, a `TopBar` or another bar keeps its line; it no longer draws as that bar's bare button.
- Look, both families: the name of a `ListBox` row takes up to two lines at every width before it is cut, as a `ListRow` title does.
- Fixed, Core: on a narrow list, when one row's `meta` is too long for the row's end every row's `meta` stands under its words, before its chips; one list, one place.
- Fixed, both families: on a narrow list a row's `Select` in the `pill` or `compact` look keeps its own width under the text, the chevron beside its words; a `field` one still takes the width.
- Look, Core: on a phone a tab has 8 each side and its count stands 4 after its words, so a strip of four counted filters fits its line.
- Fixed, both families: in a column `CheckboxGroup` (and plain `RadioGroup`) the label stands as far from the first row as the rows stand from each other.
- Fixed, both families: on a narrow `PaneHeader` a `status` beside a name takes the next line instead of squeezing a name that fits into two.
- Added: `Drawer` takes `tools`, the head's own controls on the title's line before the close, on a phone too.
- Fixed, Core: a step `Progress` in the `success` tone tells the step in hand from the done ones (blue after green), as the default tone does.
- Look, Core: a message card (`MessageBubble content="card"`, `CardKeyboard`, `ChoiceCard`) is a white card with one thin line, not a grey block; its keys and choices are bordered buttons inside it, its title weight 500.
- Fixed, both families: on a narrow `DescriptionList` a command composed after a value follows its last word instead of taking a line of its own.
- Look, Core: on a narrow container a `DescriptionList` puts each label over its value, both at the start; only in a side pane does the value still stand at the line's end.
- Fixed, both families: on a phone the `summary` of an `Accordion` row with a mark stands under its title, in the text column, not under the mark.
- Fixed, both families: a `FileButton` with a description or an error at the end of a wide row keeps its button at the row's edge, the words under it ending there; the words no longer push the button out of the column.
- Look, both families: on a phone a chat composer whose words run over one line gives them its whole width and stands its commands on a row under them; empty or short it stays one row.
- Fixed, both families: a long placeholder or value of a `ComboBox` ran under its chevron; it is cut before it.
- Look, both families: the focus ring round a `Disclosure` row's head has 8 inside it on both sides; the words stay on their column and the ring is drawn on the head's edge.
- Look, both families: in a wide list on a screen with a pointer, the "..." that shows on hover stands before the row's command (and is met first by the keyboard where the browser has `reading-flow`), so the last visible command of every row ends at the same edge as the head's. Narrow lists and touch screens keep the "..." last.
- Fixed, both families: the edge fade of a scrolling body (drawer, dialog, popover, table, sidebar) faded the first line at the top and not the last under a blanket `animation-duration: 0s !important` (a reduced-motion reset, a picture run). The fade is now timed by the scroll alone.
- Look, Core: in a narrow list (a phone) a `ListRow` with no command keeps its width for the title and the description: a badge with words, and a `meta` longer than a time or a date, stand under the words; a short `meta` and a count badge stay at the end.
- Look, Core: a plain button (`border` Button and IconButton) and a field follow the ground they stand on. On white (card, white pane, dialog, drawer, popover, white list card) a field is white and the button clear (HeroUI's `outline`), both with one thin `--border` line, so a hovered or selected row shows through the button; a floating button stays white; on grey (page, top bar, bare side column) grey with no line; on a grey fill inside white the button is one ink step darker than its ground. A field is HeroUI's default variant, painted by the `--starci-core-` ground properties; no HeroUI token is reassigned. `dna.grounds` gains `line`. Offset Pop, filled buttons, choices, tabs and chips are unchanged.
- App: nothing to change, except that a style keyed on `data-grammar-on-fill` or on `input--secondary` (neither is stamped now) goes.
- Look: in an inline form a field's message no longer moves the button beside it off the control.
- Look, Core: below 48rem a `SurfaceCard` that is a sheet of a standard page runs from edge to edge, square, with no side line or shadow; its label and note stand the page inset in. A card inside a pane, overlay, grid of cards, cluster or another frame is unchanged.
- Look, Core: the soft pair of success, warning, danger, info and pink is clear and fresh (`core/tones-soft.css`): the hue is the app's tone, the lightness and chroma are Core's, so a deep red no longer gives a brownish ground. Chips, notices, toned rows and tiles follow. The solid tones, the accent pair and Offset Pop are unchanged.
- Look, Core: `Alert` is one white sheet: one thin line on white, none on grey; the tone is only in its mark, a 40 disc. On a phone its buttons keep their own width and begin under the words.
- Look, Core: a line stands only between rows that each carry their own command or control, on white. A row that is itself pressed, one that is only read, the options of a `ListBox` and any list on the grey have none.
- Added: `Avatar size="xs"` (16, a logo or a glyph mark; the default stays `md`); `dna.grounds` (ground, sheet, field, quiet) in both families.
- Fixed: Core's `dna` equals HeroUI's default theme with the brand accent, and `check:parity` refuses a HeroUI token in Core's `theme.css`.
- Fixed: the fill of a current or hovered `ListRow` in a flush list (in a `SurfaceCard`, a pane) is one shape in one colour; its reach at both sides was a shade paler.
- Look, Core: the rows of a list are flush with their group's title, its first row 4 under it, title and second line touching. The second line, a value and the end facts are 12 grey. A row that opens wears no chevron, and on a phone keeps one line: words, then its state.
- Look, Core: how many a `Section` holds is a round grey chip after its name, in the red pair with `isAttention` (both families: it was the accent). A `Tabs` count is plain grey figures, red only with attention; the count on an `IconButton` is red.
- Look, Core: the `Sidebar` is 248 wide, its rows 38 with no gap, 32 in a menu of more than 20 lines, icons 20; no line before "more". Both families: the fold button stands at the rail's foot, so the first place is level with the page.
- Look, Core: under the app's bar the white pane begins at the bar's foot.
- Look, Core: the `TopBar` search is 280 wide and its keys are plain grey words. A `Link variant="head"` is 12 grey with no arrow.
- Added: `IdentityLockup kind="person"`, the account of a `TopBar`; as the trigger of a `DropdownMenu` an `IdentityLockup` draws its own caret, fills the brand's place over the sidebar, and a person is the mark alone on a phone. App: drop a hand-drawn caret and an `Avatar` in a `PlainPressable` there.
- Look: an `Avatar` with no image is one of six solid grounds with white letters of weight 500; the letters skip a Vietnamese word of address before a name of two words or more. Core: 32 beside a message and in the app's bar; Zalo's badge is readable.
- Look, Core: a `DescriptionList` in a side pane has the term at the start and the value at the line's end, terms 12. Key figures have no line between them.
- Look, Core: the commands of a `SurfaceCard` have no line over them; the author and time of the reader's own `MessageBubble` stand under it.
- Look: a `ListBox` item with `meta`, a description and `trailing` puts the trailing at the end of the second line, under the meta.
- Look, Core: `Progress steps` is green for the done, blue for the one at hand.
- Added: `Alert` `action.isPending`. Fixed: a second button of a negative `Alert` was solid accent too when one of the two was a link.
- Fixed, Core: on a phone a list in a side pane under the white one stands bare on the grey, as it does beside it.
- Look, both families: a chat composer (a `Textarea` with `onSubmitShortcut`, `send` or an action) is one box that holds the words and every command. Send is a round accent icon button with an arrow up at every width; its label is its name. Added: `Textarea endActions`, the composer's other `IconButton`s before send. App: move the buttons beside a composer into it.
- Look, both families: `MessageActions` floats over the message's top end corner on a small sheet; no room is kept beside a message, so words run the thread's width.
- Look, Core: a `MessageBubble measure="wide"` reaches the thread's width less 24.
- Look, Core: the words of a pane beside the white one stand 16 from its outer side and 8 from its inner one; an aside is 352 and a list 264 wide at 1440.
- Look, Core: in a narrow list a `ListRow` `detail` (buttons, a bar of steps) stands 12 under its words: buttons begin where the words begin, a bar of steps takes the row's whole width from under its mark.
- Look, Core: no line between two sections of a `ListBox`; a short strip of `Tabs` in a side pane fills it.
- Added: a `border` `Button` takes `startContent` when it also has `endContent`: a thing named in a talk, with its state.
- Look, both families: the icon buttons of a `PaneHeader` (back, "...", close, its own) are bare, without a ring. On a phone one `Button` in `actions` stands on the title's row beside the "..." while 9rem are left for the title.
- Look, both families: a `ListRow` with `actionsAtRest: "hidden"` keeps no room for its commands; they stand over the title's end on hover or focus. A touch screen shows them as before.
- Look, Core: `Tabs` that head a side pane stand 12 from its top and 24 over the first section. A neutral count on tabs has no pill of its own.
- Look, both families: the words of a labelled `Divider` (the day in a talk) are 12. In a `ListBox` the count under the time stands 4 from the last message.
- CodeBlock: without line numbers it wraps, so a command is read whole. In Core it is one grey block with Copy inside it, no edge, no line under its head.
- Section: `description` stands under the title, before the body. A note on where the content comes from is `caption`, under the body: move it there.
- Section: `connection` draws the two ends of a connection beside the title and the line between them, whole when open, dashed when not. In Core the one filter ends the line of the title.
- Section `layout="suggestions"`: a row may carry a `control`; on a ground each row is a grey block (Core).
- Grid `kind="form"`: `labels="beside"` puts the names in one column and their controls in the next, also for a field inside a Stack.
- Timeline: `waiting` is a dashed empty circle with its title in full ink (Core), and the line between two steps is pale.
- IconTile: an `artwork` in the 40 size stands on the grey disc (Core); give a logo of 20.
- Accordion: rows 56 high, a line over the first one under other content of a pane (Core); draw no Divider beside it.
- PaneHeader: tabs in `actions` take a line of their own on a phone, and one Button stays before the "..." however many commands that holds.
- PaneGrid: the panes beside a white one hold bare lists also where a phone shows them alone.
- ListRow: the line between rows with buttons also shows when they have a menu (Core).
- Cluster: `wrap={false}` holds for a search field too.
- ErrorView: a failed read in a band of a pane is the alert's white sheet in Core, its tone only in the mark; its description is the caption (12) in every family.
- ListRow `titleNote`: a few muted words beside the title (who answers for it).
- ListRow: a row that is itself pressed takes no line, also when an icon button ends it.
- Timeline `onPress` on an item: the whole entry opens what it tells.
- PaneHeader: on a phone, views that stand beside icon buttons take the line under the title whole.
- ListBox (Core): an option led by a bare `Icon` is a row of 40 as in the menu, its icon 20, its words regular until it is the open one.
- Stories, Page examples/Core: overview, people, inbox, office, settings, log, connect and app settings are the approved pages, composed of the components alone.
- RadioGroup: options that all carry a person's `avatar` stand as round faces with the short name under each, the chosen one ringed.
- Select: an option may carry an `icon` the app draws, where the Grammar has no logo of it.
- PaneGrid (Core): a `list` beside one other column is 300 in a window of 1440; beside two it stays 264.
- Alert in a MessageBubble: its one button stays at the end of the row at every width, centred on the mark and the words; from 48rem the card is as wide as its words need.
- ListRow (Core): the line between rows with a command of their own stands on the white only; on the grey there is none.
- Look, Core: words of somebody else (`Quote`, a quote in `Markdown` or a rich note, `ReplyStrip`) stand behind one thin neutral line, without a mark or a block, in the body's type and colour; the line of a reply keeps its author's tone.
- Look, Core, every width, light and dark: the console has four type sizes (24, 18, 14, 12) and two weights (400, 500). `title.page` is 18 / 26 (was 22) and `label.field` 12 (was 13): table heads, graph card subtitles and counts, Markdown labels, the code block's path. `title.section` is 14 / 500 (was 16) where it heads a group: `Section`, `SurfaceCard` label, `Label`, `Heading` 2 and 3, a side pane's `PaneHeader`, `Wizard` step, `Board` column, `PlaceholderSlot`, an empty state in a section or card; in the white pane a `PaneHeader`, an opening `Heading` and an empty state are 18. The title of `Dialog`, `AlertDialog` and `Drawer` is 18 (was 16), of `PageHeader` 18 (was 24; `titleScale="title"` stays 24). The `amounts` `RadioGroup` label and a `FunnelChart` step count are 14 (were 16), the letters of a large `Avatar` 18. The current name of `BottomNav` is 500 (was 600). `Footer`, articles, code, the reading and site roles and Offset Pop are unchanged.
- Look, Core: the white pane keeps its full size however little it holds, and reaches the foot of the window, on a phone too and with no `Page` round the grid.
- Added: `Pane content="narrow"` (both families), one column of 560 in the middle of the pane, for few rows, settings or an empty state.
- Look, Core: the form of `EntryFrame layout="centred"` is 424 wide; a `SurfaceCard` in it stands 32 in, and below 48rem runs from edge to edge, square, with no shadow.

- Added: `FileDropzone` `image.size="sm"`, a frame of 96 for an optional picture beside other fields: its words stand beside it at every width and take the place of the pill.
- Added: `ProportionBar` tones `ink` and `muted`; with `neutral` they are three greys, dark to pale, for a whole of many parts of which none is good or bad.
  App follow-up: `<Text role="title.section">` that heads a page, a pane or an open item becomes `role="title.page"`. A white `Pane` of few rows, settings or an empty state takes `content="narrow"`, and its own CSS for that width or centring goes. A sign-in is `EntryFrame layout="centred"` with one `SurfaceCard` and no `measure`, headed `Heading level={1} scale="title"`. Where the pane already says `content="cards"`, drop it for `narrow`. CSS an app wrote to stretch or shorten a pane goes.
- Look, Core: a step of a workflow graph is one row of 60: a 40 round tile, its name (14/500) over a muted line, and at its end one short state and the people. It is up to 432 wide on a straight run and 212 to 238 in a branch. If, switch, parallel, wait, loop and end keep their shapes. Roads are solid 2px soft grey with their words on the line; no arrowhead, no dotted ground and no port dot outside the editing view, and no frame inside a white pane. A phone puts the branches under each other at full size. Zoom stands at the bottom right.
- Added: `mark` and `people` on `StepCard`, `StepShape` (a wait), `LoopNode`, `FlowNode` and its `card`: the provider's logo in place of the glyph (a channel's name, a node, or a picture's address), and who the step is given to: three faces, then "+n" that opens the list with `peopleLabel` over it, or `{ placeholder }` while nobody is known. `AvatarGroup` takes `faces`, `listTitle` and a `line` per item; two initials that overlap stay whole.
- Fixed: a `FlowGraph` step moved past a loop's frame no longer lands on its neighbour, and a road never shows through a state's pill.
- Fixed, step graphs: on a phone what the ways of a stack lead to stands on the axis again, inside the screen (it hung under the right edge); the words of a join are clear of its road and of the next step's state; an end has room for a longer reason (200, was 160); the edit tag stands over the port dot on the same edge.
- App follow-up, step graphs: `kindLabel` goes; `waiting` is `state={{ label, tone }}`. `layoutSteps(nodes, links, { across, measure, jumpWidth })` takes each node as `{ id, kind, box: (width) => box }` and gives `{ layout, links, jumps }`; draw every node at the width of its laid box and pass that `width` to its card, shape, loop or jump. On a phone `across` is `useStepsAcross()`. `StepJump` takes `label` ("Back to: Check the stock") for `title`, `icon`, `times`, `backLabel` and `side`. `StepBar look` is `fork` or `join`, and `stepBarSize(count, width)` takes no look. Gone: `LoopNode exits`, `StepWire arrow`, `ZoomBar`, `straightenSteps`, `splitJumps`, `placeJumps`, `stepCardLines`, `stepShapeBody`, `hasTriggersPill`, `loopNodeFrame`, `LOOP_NODE_FOOT`, `STEP_CARD_KIND_TONE`, `STEP_CHIP_RISE`, `FlowLayout.asides` and `LayoutSettings.cycles`: remove their use.
- Look, step graphs: the steps of one row take one form: as soon as one has to put its words under its tile, those beside it do. A flow wider than its frame at the readable zoom opens whole in width, down to half size; a phone is unchanged. One a little too tall for it (down to 0.65) opens whole too, and on every graph with zoom buttons their strip at the foot stays free of the drawing. App: `layoutSteps` asks `box(width, isStacked)` and gives `stacked`, the steps whose words stand under; pass `isStacked` to `stepCardBox`, `loopNodeBox` and `stepShapeSize`, and `isStacked={stacked.has(id)}` to the card, the shape and the loop.

## 0.64.142 - 2026-12-30

- Look: unchanged in both families at every width and in both modes.
- Added: none.
- Fixed: The Tabs documentation names the grouped choice rule.
  App follow-up: none.

## 0.64.141 - 2026-12-30

- Fixed: in offset-pop a heading of the content of a dialog, drawer or popover (a `Section` title, a `Heading`) keeps its own weight; only the overlay's own title is set black.
  App follow-up: none.
- Look, both families: one wider space scale. identity 4 and inline 8 stay; row 16 (was 12), section 32 (was 24), region 48 (was 32). The gap between cards is 16, the page's side on a phone 16 (was 12), the inset of a white pane 24 beside another pane and 16 on a phone. The names of the `gap` prop are the same.
- Look: drawn art stands on two pages only, the 404 and the 500 that took the app's whole frame. A page that failed while the frame round it stands wears the icon of its reason. An `illustration` of `EmptyNotice` that does not load, or that nothing resolves, gives its place to that icon.
- Look, Core: the `Sidebar` draws no line between its groups or above its "more" item; room and the group label part them. A `Switch` that is off wears a ring in the muted ink, seen at 3 to 1 on white and on grey. A dialog or drawer body that opens with a heading stands 24 from the head.
- Look, both families: a column of `CheckboxGroup` or plain `RadioGroup` options on a phone has no gap between its finger-tall rows. A `Link` or `TextAction` among the facts of a `DescriptionList` no longer makes its row taller. An empty `AlertDialog` body takes no room. On a phone the buttons an app wrapped in a `Cluster` or `Stack` in an overlay's foot stack like bare ones, in their order. A `WorkspaceShell` whose compact bar drew nothing shows no bar and no line. An agent's `Avatar` mark keeps its plate. `Avatar shape="rounded"` is a square with soft corners.
- Look, the step graphs: the dot where a line leaves a port is drawn once, whole, in front of the step, in the line's colour. In the edit view a port with no line has the same dot in the quiet line colour, and an arrowhead ends at the dot's edge.
- Added: `RadioGroup` option `icon` and `avatar` beside `logo`, one of the three; a `ListRow` leading `icon` takes `tone`; `Alert` `action.isSecondary` and `Textarea` `send.isSecondary`, for a page that has its own main act.
- Fixed, Core: under a page head the white pane is a card or a flat ground at every width. In a window of 768 to about 1055 beside an open sidebar it stood off both sides and was square, with no shadow; now it is round there, or touches both edges where the room is under 768.
- Fixed: the trail of a `Page chrome="bleed"` keeps the inset of the page at its sides instead of standing at the very edge.
- Fixed: a `PaneSection` that opens with a `PaneHeader` and holds more is no longer cut to the head's height. An `Image` with an empty `src` shows its "no picture" glyph instead of loading for ever.
- Look: `SchemaForm` a list whose item is one text and one number (or one text) stands on one line: number, words, figure, remove. The names stand once over the first line; on a phone the words go under. Fields stand 32 apart, no hairline between lines.
- Look: `SchemaForm` a proposal shows the new words only, in ink, on the grey ground; the two buttons are white, beside the words where there is room, Accept last.
- Look: `SchemaForm readOnly` a list reads as number, words and the figure with its unit at the end of the line, 8 apart; a yes is said by its field's name, a no is not said.
- Look: `Textarea` is as tall as its words, from one line of one control's height, with no grip. `rows` is the fewest lines; source code and a secret keep 4.
- Look: `RadioGroup` cards draw an option's `logo`, `icon` or `avatar` at 40 before both lines, as a list row does.
- Added: `SchemaForm` `isReorderable` on an array field: the two arrows of an item are drawn only with it.
- Added: `SchemaForm` a meter without `max` is a total in words (`reading(sum)`).
- Added: `SchemaForm` `unsaved` (a reason and two ways out under the field), `onLeave(path)`, `onRemove(path)` with the exported `withoutItemAt`; the type `SchemaFormUnsaved`.
- Added: `SchemaForm` an array of `image` or `file` items is one upload field; the slot has `isMany` and `maxItems`. `readOnly: true` on a field draws it as its value, a list of short words as chips.
- Fixed: `Checkbox`, `CheckboxGroup` and a plain `RadioGroup` on a phone: the sentence stands 4 under its label (was 16) and the first words 8 under the group's label (was 20); the sentence starts on the label's edge (was 4 past it). Their loading bones follow.
- Fixed: Offset Pop: the sentence of a radio key and of a checkbox stands under the label's words.
- Removed: `SchemaFormLabels.current` and `SchemaFormLabels.suggested`.
- Fixed: `SearchField` beside other controls in a `Cluster` is 12 to 20rem wide, or up to its own `measure` (it shrank to 75 on a phone, and filled the row where nothing held it); where that does not fit the row wraps, `wrap={false}` too, and on a phone the search has its own line.
- Fixed: `Link` in a `Text`, a paragraph or a list item is as tall as its line on a phone (was 44); a `TextAction` in a `Text` or a paragraph lends its line no height at any width.
- Fixed: a quiet `Button` as a value of a `DescriptionList` starts on the values' edge (was 16 in) and its row is as tall as the others (was 48 against 28).
- Look, Core: on a phone a pane on the page's ground and the pane it meets have no line between them, the change of ground is the edge. The two actions of an `Alert` stand 8 apart there (were 16).
- `Alert`: on a phone two actions that fit share one row and grow to fill it, a longer one takes the next; in a narrow column the buttons wrap and stay in the box; the cross stays at the end of the words' row.
- `EmptyNotice` that ends a `Pane` stands in the middle of the room left, alone, under a `PaneHeader` or under `Tabs`, in a `Pane scroll` and on a phone too; a plain line (`mark="none"`) that is all a growing `PaneSection` holds is centred as a notice with an icon is.
- `PinnedActionBar`: as the `footer` of a `Pane` it takes the pane's inset, Core draws no line and fades what scrolls under it, and the page no longer keeps the bar's height free under the pane; under its summary the actions stand at the end; three actions on a phone share one row, the main one taking what is left.
- `PaneSection`: titled `Section`s in it stand 32 apart and 32 under a `PaneHeader`, tabs 16 under it and what tabs open 16 under them, whatever its `gap`.
- Core: beside a `main` or `room` pane every head begins on the inset (24, a phone 16) and the content 32 under it, tabs 16; the title of a side pane made of `Section`s stands level with it. A `Heading` that opens a pane counts as its head. A raised pane alone has the inset it has beside another, 24.
- `PaneHeader`: an act stays beside the title while the title fits whole there, with a mark or a way back too; the description wraps instead of being cut; the words of a `link` Button end on the edge, in a `Section` head too. A pane squeezed to no width no longer makes the heads beside it taller.
- `Grid kind="cards"` in a pane: one gap of 16 for the columns' width and the gap drawn.
- **Changed**: `ChatFrame` takes `decision` in place of `footer` for a talk that waits for a decision: a ground of its own from edge to edge in Core, its quiet Buttons white. An app that put its decision buttons in `footer` moves them to `decision`.
- `Section`: the head is as tall as its title, with an act or without one, so the title, the act and the rows of two sections side by side stand on the same lines; a long title is read whole on a desk too, its count after the last word, and the act stays at the end of the first line. Over a card on a page, an act with a ground of its own keeps 16 from the card.
- `PaneSection`: a titled `Section` stands 32 under whatever is before it, a field with help or without, and at the head of the next `PaneSection` too.
- `Grid kind="pair"` in a pane: a `Section kind="list"` without a title starts on the line of the words beside it.
- `ChatFrame header={null}` draws no band.
- `PaneGrid`: on a phone the footer of a pane that has another one under it stands at the foot of the screen while its pane is read and rests at that pane's end; the page scrolls once.
- `Tabs` that scroll: the next tab fades out before the arrow in place of an empty gap.
- `TopBar`: a long name in `brand` ends in "…", as plain words, a `Text`, a mark with a `Text`, or an `IdentityLockup`.
- `SurfaceCard`: the label row is as tall as its label, with `labelEnd` or without, so it stands level with the title of a `Section` beside it; an act with a ground of its own keeps 16 from the card.
- `Section` and `SurfaceCard`: a button, a switch or a chip at the end of a head never runs into what stands over it: where the host keeps less than 16 there (a bleed page, a frame, a caption) the head goes down by what the act is taller than the title, and the heads beside it in a `Grid` with it. `Tabs` as the act go under a title that is not whole beside them; a line of words under the title keeps clear of the act; a head is as tall while it loads (after 120).
- Offset Pop: an `Accordion` on the page stands in the sheet a list has there, its words on the list's line; its hairlines are the family's seams everywhere.
- Look, both families: a logo in a `SurfaceCard` tile keeps its own corners; a maker's logo in an `IconTile` stands on the neutral plate; in the `DataTable` phone list the state comes first on its line; a term whose value holds an avatar stands level with it; a `ListBox` on the ground of a pane starts its words on the title's edge; an `InlineStatus` under a `ListBox` label takes that line's size.
- Look, a talk: an `InlineStatus` in a thread or a bubble breaks its words; the footer stands 8 to 9 under the words; a quiet `Disclosure` in a bubble is one 24 line (the finger still has the control's height); a `Markdown` table in a bubble is rows with hairlines and no box, and on a phone one block per row; its line height is the bubble's.
- Look: `Dialog size="full"` is the whole window.
- Added: `Accordion` item `icon`, `tone`, `description` (with it the `summary` stays at the row's end); `ListRow` leading `{ logo }`; `Avatar hasPlate` (kind logo); `Dialog` `badge` and `tools`; `PictureViewer`, a set of pictures over the whole window (labels close, previous, next, actualSize, fit); `useSystemColorScheme()`.
- `ListRow` avatar and `Board` cards take `channel` and `channelLabel`; a board card draws no chevron; board columns stand a row step apart; a `FileTree` row keeps the name over its hint, is chosen on the neutral ground, and every row's "..." now shows only on hover, focus or the chosen row (always on touch), in lists and nav items too.
- An open `Accordion` row's content starts clear of its name; a `Timeline` leaves room when something follows it, stands a longer description and its act on their own lines, and no longer turns for the current entry without a status; note headings in `Markdown` stand 32 over and 12 under; the sort caret of a `DataTable` follows its word.
- `KnowledgeGraph` and `ErdMap` in a pane draw no frame, count as its content and fill a phone pane; the overview shows only while something is out of view; a compact `KnowledgeGraph` is 17rem, has no zoom buttons and never zooms under 0.85.
- `InlineStatus` breaks a sentence under its words, the mark on the first line; its `meta` goes on after the last word, or whole to the next line. In a table cell, at the end of a wide row, in a head, in a chip and on an edge it stays one line.
- `PaneHeader` `secondary`: a command with `tone: "danger"` waits behind the "..." at every width; the others are buttons where there is room. It was a solid red button beside the title.
- `ListRow` `descriptionLines` takes 1, 2, 3 or `wrap`, as on `ListBox`. A row that opens keeps its chevron in a column of its own at one place, whatever the row holds, and the words wrap before it.
- `DescriptionList layout="grid"`: every value stands right under its term. `DataTable`: several columns of `width: "fill"` share what the others leave.
- Added: `Pane` (with `scroll`) and `Board` take `keepPlace`, a name; the scroll is kept for this tab of the browser and set back when a list of that name is drawn again. On a phone the page scrolls and the router keeps its place.
- Added: `FigureFrame isSample`, a sample of a screen in a box of its own: its parts take no press and no focus, and a screen reader hears the caption.
- Added: `Slider` `valueText` (the words in the number's place, spoken too) and `tone="foreground"` (no accent, as `Progress`). `Video` says its time on the seek bar.
- `Kbd` and the `shortcut` of a `DropdownMenu`: named keys read as they are printed on the reader's keyboard, words ("Alt", "Ctrl") everywhere but on a Mac; `command` is Ctrl there. The keys of a chord stand 4 apart.
- A `RadioGroup` option of the segmented look that is off can be read. `ChatFrame` `empty` that holds more than a notice takes the width of the talk. `SelectionToolbar` open at its first render stands over the selection. `ErdMap` opens whole down to 0.85.
- A `Board` card has the item corner in both families, concentric to its lane.
- `ListRow`: every name has one weight, with an icon before it or without.
- Added: `EmptyNotice` and the `error` of a component take `code` (`label`, `value`, `copyLabel`, `copiedLabel`, `copyErrorLabel`): the code of a failure, one quiet line under the buttons with its copy button. The type is `ErrorCode`.
- `FlowGraph`, `PlacedGraph` and `ErdMap`, first view: a graph wider than its frame at the least zoom opens at its first branch, whole, while its focus stands in view there; it was centred on the focus and cut the branch at the left. A graph that only the room of the zoom buttons kept out of the frame now stands whole in it, the buttons over a step.
- App follow-up: (1) delete `current` and `suggested` from the `labels` of `SchemaForm` and `ApprovalCard`. (2) put `isReorderable: true` on every array whose order the person may change; without it the arrows are gone. (3) an `upload` slot reads `isMany`; an array of pictures now reaches it once, with a list as its `value`. (4) a `Textarea` that should start tall names `rows`; the default was 4 lines and is now 1. Delete any CSS that sized a text area, a proposal or a list of `SchemaForm`. (5) delete CSS that sized a `Link` in a sentence, a quiet button in a `DescriptionList` or a `SearchField` in a `Cluster`. (6) decision buttons an app put in the `footer` of a `ChatFrame` move to `decision`. (7) a canvas that draws its own edit view passes `editable` to `StepWire` too, so the arrowhead stops at the arrival dot. (8) delete CSS and utility classes that set 12, 24 or 32 between things by hand to match the old scale; take the `gap` role that says what stands there, and look at every page once at 390 and 1440. (9) one page's own error (`scope="page" isError` inside the frame) drops its `illustration`; only `systemPage="not-found"` and the whole-app `server-error` keep one. (10) a `DropdownMenu` put in the `actions` of a `PaneHeader` only to hide a command that destroys goes back to `secondary` with `tone: "danger"`. (11) words and an icon put together because an `InlineStatus` did not wrap become an `InlineStatus` again; a row whose description was a node only to be read whole takes `descriptionLines="wrap"`. (12) give `keepPlace` to every scrolling list and board whose items open a page. (13) an error code an app drew under an `EmptyNotice` goes into its `code`.

## 0.64.139 - 2026-12-29

- Removed: `isDivided` of `PrimaryRailLayout` and of `Grid kind="main-rail"`, with its line and `data-grammar-layout-divided`. Two separate subjects each stand on their own ground, parted by the region gap. `DescriptionList isDivided` stays.
- Look: a two-column layout draws no line between its columns.
- Changed: the check of the model pages reads `contexts/grammar/<family>/models/`, one folder for each yaml and its picture (was `page/` and `pages/`).
  App follow-up: remove `isDivided` from every `Grid kind="main-rail"` and `PrimaryRailLayout`; the prop is gone and the types refuse it.
  Before: `<G.Grid kind="main-rail" isDivided primary={primary} rail={rail} />`. After: `<G.Grid kind="main-rail" primary={primary} rail={rail} />`.
  Before: `<PrimaryRailLayout isDivided primary={primary} rail={rail} />`. After: `<PrimaryRailLayout primary={primary} rail={rail} />`.
  Each of the two subjects stands on its own ground; an app style or test that reads `data-grammar-layout-divided` goes too.

## 0.64.138 - 2026-12-26

- Fixed: a link inside rendered prose keeps its line on a phone. App follow-up: none.
- Fixed: a `pane` graph no longer makes its pane scroll by the pane's foot, the frame's border and the legend; a `PlacedGraph` longer than its frame opens at the zoom a flow is read at (0.75, was 0.85) and is panned; a plain incoming message with a footer runs as wide as one without. A `ChatFrame` whose empty content is taller than the thread opens at its beginning. App follow-up: none.
- Added: `ChatFrame column="reading"`, a 720px centred column for head, thread and footer; a short talk and a first visit begin under the head. Without it the layout is unchanged.
