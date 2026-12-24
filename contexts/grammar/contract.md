# The grammar contract

Every grammar implements one contract, so a new grammar can be added without touching the others and two apps on
the same grammar come out the same. The data a gate checks is [contract.yaml](contract.yaml); this file is the
reasoning behind each entry. It says what a role IS in every grammar; [ui/components](../ui/README.md) says
WHEN to use it; a grammar file ([core](core/README.md), [offset-pop](offset-pop/README.md)) says how that grammar fills it.

## What a grammar provides

- **A root and a scope.** One `GrammarRoot` replacement that stamps `data-grammar-family`, one stylesheet that
  imports Common first and writes only inside its own layer and scope. A grammar is a scope because that is the
  only way two grammars can share every renderer: paint changes, the DOM never does. Overlay and toast mechanics
  are Common's ([common](common.md#one-root)); a grammar inherits them and never re-portals.
- **Names that describe the UI role.** A component, prop or token name says what it does as a layout or UI role
  (`PaneGrid`, `SurfaceCard`, `PrimaryRailLayout`), never a product feature (chat, customer, order, invoice), so any product
  can reach for it. The grammar is a generic UI/UX layer.
- **The token roles, read from HeroUI and set by the app.** The HeroUI semantic variables are the interface between
  Common's anatomy and the paint. The structure is the same in every app, the paint is the app's: an app sets HeroUI's tokens in its own CSS and every part follows, and a grammar declares no token
  on its root, so no host value loses to the family. A grammar publishes its default palette as an optional `theme.css` of
  HeroUI tokens (`DNA-COMMON-TOKENS-BOUND` reads it with the app's) and writes no private colour name. Spacing and control
  heights are Common's tokens and never a grammar's: a grammar that re-spaced or resized would change layout, and layout
  is the same in every grammar.
- **A DNA module of one shape.** The same keys in every grammar make grammars comparable and let a generator
  read any of them; they name the family's defaults, which an app may replace. Colour is per theme because dark is
  its own palette, not an inversion. The key `accentText` is the token `--accent-soft-foreground`: the accent painted as
  text, because a fill colour that reads well behind text rarely reads well as text, and the accent alone stays `--accent`.
  `accentSoft` is the tint both `accentText` and `muted` stay legible on. The Button variant, arrangement and the item defaults are
  Common's, so they are not in a grammar's DNA.
- **The core's ext, for its own situations only.** `src/core/ext/graph` and `src/core/ext/markdown` (the entries
  `@starci/grammar/core/ext/graph` and `@starci/grammar/core/ext/markdown`) are part of the core: they import the core's
  components and tokens (including `CodeBlock` for fenced code and diff blocks and shared `safeUrls` validation in `ext/markdown`), and the core entry never imports them, so their libraries are optional peers an app installs
  only when it uses an ext (`starci-grammar/ext-boundary`, `DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY`). An ext is used ONLY
  in its situation: a graph when the reader must see a structure of steps, relations or clusters (a run's flow, a data
  ERD, a knowledge map); markdown for long authored documents. Everything else is core: a list, `Timeline`, `Stepper`,
  `StateMark`, and `StepMark` (all compose `IconTile` as the single status-mark owner via `MarkerContext`, with no `plate`
  prop), cards. Offset Pop gets no ext.
- **Context over cross-component overrides (Law 7).** A component owns its own paint, edge, corner, type and shadow in its own stylesheet section. When a child adapts to its host (`Footer` → `Link` via `LinkHostContext`, `Badge` → `InlineStatus` via `ChipHostContext`, `ChatFrame` → `EmptyNotice` via `ChatThreadContext`, `Section` → `EmptyNotice` and `DataTable` footer → `Pagination` and `CommandPalette` → `ListBox` via `PaneHostContext`, `Stepper`/`Timeline`/`StateMark` → `IconTile` via `MarkerContext`), the parent provides a React context and the child stamps a `data-grammar-*` attribute on itself rather than accepting look props or letting parent selectors reach into its classes.
- **A lint factory**, even when it only re-exports Common's checks: a grammar without one would give its apps
  zero grammar rules without anyone noticing.
- **Conformance**: every universal rule id is inherited or carries family evidence that names the mechanism.
  Accounting does not prove behaviour, so a departure also needs its reason in the grammar's file.
- **Vendor parity** in one mode, `strict` or `custom` ([heroui.md](heroui.md)): strict
  keeps HeroUI's paint and arrangement and changes tokens only; custom may re-skin and re-arrange. Neither may
  change anatomy, roles, keyboard or focus.
- **Its DNA laws held on every render.** `mustKeep.common` holds in every grammar and `mustKeep.<id>` in that
  grammar only; each entry is a law and the measurement a DNA gate performs (layer 1 of
  [ui/README](../ui/README.md#three-layers-decide-an-interface)). A role lists its ids under `dna`. A grammar that departs from a common law
  does not delete it: the departure is a decision with family evidence, and the law moves from `common` to the
  grammars that keep it.

## The shared scale

A row of controls reads as one object, so every control has one height, `md` (40), at every breakpoint and wherever it stands. `lg` (48) is for the
call to action of a landing hero alone. HeroUI steps controls down on desktop and draws fields one step shorter
than buttons; the contract removes both, because mixed rows are exactly where they disagreed ([heroui](heroui.md#how-sizes-align)).
Badges and glyphs keep their own smaller scales: they label, they are not pressed. The choice is `scale.choose.step` in [ui/scale](../ui/scale.md);
the heights are Common tokens (`--grammar-control-height-*`).

**Drawn height and target are two facts** ([ui/scale](../ui/scale.md#drawn-height-and-target-size-are-two-facts)): a control is pressed where it is
drawn, and nothing widens it. Only a part drawn smaller than a finger gets more room, by a minimum size or an invisible area, never by a taller look:
40 (`--starci-core-control-min-size`) for such parts as a slider's thumb and a field's clear mark, 44 (`--grammar-touch-size`) for such as a text link and a quiet disclosure.

**Corners are roles.** Every corner is one of six roles of Common (`round`, `pill`, `surface`, `item`, `overlay`, `chip`,
contract `tokens.corner`, `--grammar-radius-*`), derived from the one knob `radius`; HeroUI's `field-radius` is the surface role, set by
Common, so a field and a card share a corner ([ui/presentation](../ui/presentation.md#radius) RADIUS-1 to RADIUS-8). An app tunes only
`radius` and never writes a literal corner or a Grammar radius token, which would freeze one grammar's value into every grammar. One corner may stand out: a SurfaceCard names it in
`accentCorner` (a logical corner, `start-start` to `end-end`), drawn at the Common accent radius
`--grammar-accent-corner` while the others keep the family's radius; an app never rounds one
corner itself.

**Space and type are closed scales too.** Spacing is the roles identity 4, inline 8, row 12, section 24 and region 32, plus
the card's own inset 16 (never a gap); a container's children stand at least one step closer than the container stands to
its siblings (the proximity law, [ui/presentation](../ui/presentation.md#space) G6), which every grammar's defaults hold.
Type is one size and one weight per role, on the final scale: 14 for all UI text (`Text` `md`, and `sm`, the same step), 12 for
small names (`xs`), `isStrong` weight 500, titles 600; display sizes flagged: page title 18 and a big figure value 20; card and
section title 14, and every tab label 14 ([ui/presentation](../ui/presentation.md#type) FONT-7). Sizes and weights are
Common tokens (`--grammar-text-*`); a grammar may repaint a face but not move a role to another size.

## Button variant

A Button has four looks, one prop: `variant` is `primary`
(solid, the ONE main action of a card or region), `border` (an outline, every secondary action; the default), `danger` (a destructive action:
delete, disconnect, stop for good, at its entry and at its confirm) or `link` (paints nothing, content dims on hover, accent when selected: only a
button in a tight spot, ui/composition.md CTA-6; 0.64.51, the vendor `ghost` repainted). There is no intent, step, placement, tertiary, secondary, flat, solid-ink or
soft-danger look, and the look never depends on where the Button sits. Common maps the looks onto the vendor: primary is HeroUI `primary`,
border is `outline`, danger is `danger`, link is `ghost` (`BUTTON_VENDOR_VARIANT`, `src/core/leaf/Button/index.tsx`; the props per control are
below). `tone` (`accent`, `info`, `success`, `warning`) is only the colour of a `primary`, never a look of its own: a toned
notice's action (an `Alert`) is its primary in the notice's colour. `IconButton` takes the same four looks. When a `Button` or `IconButton`
sits inside a host surface (`Toast`, `Alert`, `CardKeyboard`, or a header bar — `TopBar`, `EntryFrame`, `SiteHeader`), the parent provides
`GroundContext`; the button reads it, stamps its own `data-grammar-host-ground` / `data-grammar-in-key` attribute, and switches its look in its
own CSS section with no look prop and no parent stylesheet reaching in (Law 7).

The view keeps one primary (lint `single-commit-per-render`, `DNA-COMMON-ONE-ACCENT-FILL`) and a collection item none (lint
`no-commit-in-collection-item`), except the one lead item a set of peers recommends, whose guard picks one item (its `key` or index equal to a
value chosen outside the items; CTA-6b in `packages/eslint-canon-fe/docs/button-intent.md`); only the primary carries a leading icon (the types; a sign-in provider's logo, `startBrand`, is no icon); a retry is `border` (`RETRY_VARIANT`).

Source: `src/core/leaf/Button/index.tsx` (`ButtonVariant`, `ButtonLook`, `BUTTON_VENDOR_VARIANT`) and each control's exported props (0.55.0).

| Component | Prop | Values | Availability |
| --- | --- | --- | --- |
| Button | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border` |
| Button | `tone` | `accent`, `info`, `success`, `warning` | Only with `variant="primary"` |
| IconButton | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border`; `link` is the ghost icon button and only for a tight spot (a row's "...", a narrow head's upload, a side panel tab, attach inside the composer) |
| EmptyNotice | `actionVariant` | `primary`, `border` | Optional; default `primary` |
| ItemAction (ListRow, SurfaceCard tiles) | `variant` | `primary`, `border`, `danger` | Optional; default `border` |
| AlertAction | `isDestructive` | boolean | Optional: the action draws `danger` |

**The ghost icon button is `IconButton variant="link"`** (there is no `ghost` value): a row's "more" is a ghost icon button, never a bordered circle. It paints no plate, no ring and no hover ground, in any state; a `ListRow` or `Section kind="list"` row `menu` draws a row's "..." as that look with the row's reveal, and `variant="link"` is the one spelling for any other glyph action in a tight spot (a hand-built row's "...", `glyph="more"`). A header bar's `border` IconButton is drawn ghost by the bar (`TopBar`, `SiteHeader`, `EntryFrame` tools).

`link` is ONLY for a button in a TIGHT spot: a per-row or per-cell action repeated down a list or table (a row "...", a table cell's actions); an action inside a narrow frame head (the explorer head, a side panel's tab strip, a pane head); an action inside another control (inside an input or the composer: attach, mic); one of several same-kind icon actions side by side. `border` or `primary` is for page header actions, dialog and form footers, an empty state's call to action, and a single row-level action a person must take now ("Sửa" on a broken account). At most one primary per view; text navigation stays a `Link`; every button is 40 tall, and its hover shows the hand cursor (a plated button its tint, `link` its dimming). Lint `starci-grammar/link-placement` warns on `variant="link"` in a `Page` or `PageHeader` `actions`, a `Dialog` or `Drawer` `footer`, and an `EmptyNotice` or `EmptyState` action. A solid ink button is not a Grammar look.

## Roles

Each heading is one role of [contract.yaml](contract.yaml) `roles`.

### Card

A card is ONE object on its own surface (a customer, an agent, a provider, a plan, a message, an approval), a dialog or an
overlay; a collection (a list, a table, facts, figures, disclosures, a choice) is never a card and stands flat in a `Section`
([ui/composition](../ui/composition.md) COLLECTION-2). A card never stands inside another card; a `Dialog`, `Drawer` or `Popover` may
host an object card with the same look, so the card has one depth and no nested edge exists. Its body is a
compiler-checked `kind`: `body` (the default, the object's free content), `spotlight` (a featured showcase object with open inset
`--grammar-inset-open`, `--grammar-radius-overlay` corners, its own soft ground in CSS, and an optional full-bleed `media` half on wide viewports) and `tile`.
The card's own `kind` decides its ground (`SurfaceCard` takes no `groundTone` look prop). `wholeAction` exists only where the card
holds no inner control. A `body` card takes one `actions` band at its foot, under a `--separator` hairline, for the object's
commands (approve and decline, reconnect, choose); `Tabs`, `SearchField` and `Divider` there throw in development
(`useRefuseInCardActions`, `src/core/zoneContext.tsx`). The card holds its content 16 in and its label 8 above the surface (4 in a
cards grid). `measure` is `content` (the default, the card fills its host), `narrow` (30rem, start-aligned) or `formCompact`
(the centred measure of the one form with no page around it). On the public site a card may hold a request form that sends (a
contact, sign-up or quote request; lint `card-is-object` case-2). A featured `SurfaceCard` reads `FeaturedSurfaceContext` (e.g.
inside `Grid kind="featured"` or `<FeaturedSurface>`) and stamps `data-grammar-surface-featured="true"` itself; `SurfaceCard`
takes no `emphasis` look prop (Law 2). Its edge and its whole-action fills are [ui/presentation](../ui/presentation.md#boundary) BOUNDARY-6. A grammar decides the
material (fill, edge, radius); the slots, the kinds and the refusal of nesting are the same everywhere.

Where the name sits follows the card's kind, in every grammar. A card that heads a section
carries its label outside the material, an unpainted row above it, because the label names what follows. A tile, one of
several peers repeated in a grid, carries its name inside, beside its logo or mark, because the tile is the thing named and
an outside label would float away from it. A docked region is a `Pane`, never a card. No prop moves the name, and a family
paints it but never moves it.

A tile (`kind="tile"`) is one peer repeated in a `Grid kind="cards"`: its name stays inside. A compact identity has a
typed mark; a media identity has a typed `poster`, retaining the same frame for its image or localized absence text.
The poster reuses Image-owned data, aspect and fit. Supporting `facts` is plain text. One badge or a typed tuple of
up to three operational badges accompanies it. The primary `ItemAction` remains a native destination or command;
secondary commands use typed `menu` data. `wholeAction` excludes both inner action and menu, so nested interactive
targets do not compile. Loading keeps the poster and action geometry inert. A tile takes no `label`, `fact` or
`labelEnd`; its name and mark or poster carry its identity, and a tile with neither (a table of a floor plan) is named by its `name` alone.
A tile's status `tone` (`accent`, `success`, `info`, `warning`, `danger`) paints the whole tile with the tone's soft pair, its words the pair's
foreground, in both families; the badge still carries the status in words. A marked tile
shorter than its row keeps its rows at the top (`align-content: start`) instead of stretching them to the row's height.
`poster.bleed: true` makes the poster a full-bleed cover: flush to the card's top and both side edges, clipped by the card's top corners
(the card clips; the picture has no radius of its own), while the name, badges, facts and figure keep the card's padding below it. It holds
for every `aspect` and `fit`, the absence frame and the loading skeleton, and in both families (Offset Pop: the picture sits inside the outline,
flush to it, with the outline's weight drawn under it).

### Button

Button is a command (`onPress`) or a destination (`href`) drawn as a button; the kind decides semantics, the shape
only paints. Its look is its `variant` (primary, border, danger or link), its size `md`, or `lg` in a landing
hero. `pending` means this control accepted work: label and box unchanged, a second press refused.
`disabled` means the work cannot start, and its `disabledReason` says why in a tooltip on hover and keyboard focus
that is also the button's accessible description, since a disabled control is otherwise mute; where no pointer can hover, the
same description stands as a helper line under the button, since a tooltip cannot be reached there; `skeleton` means the
content never resolved. A grammar may repaint each vendor variant through its tokens and give the press its own
motion; it keeps the variant names, so the emphasis ladder means the same in every grammar. `IconButton` is the same contract drawn square or round at the step;
`FileButton` is an `IconButton` whose press opens the browser's file picker and reports the files; `TextAction` is the quietest command, set in text.
`IconButton.isPending` keeps its accessible name and box while drawing the native spinner, setting busy state and
refusing duplicate activation. `isLoading` remains unresolved content, not an action's progress.

A button's glyph says one thing. Only the primary button (`variant="primary"`, the CTA) carries a leading icon:
every other look, suggestion pills and row actions are text only, which the types enforce; `IconButton` is unaffected. A sign-in provider's logo
(`startBrand`, drawn by `SocialSignIn`) is a mark, not an icon, and may lead a `border` button. `endArrow` (any look) marks a button that leads somewhere (a page, a tab, a next step): the grammar's
`arrow-end` glyph ends the label, slides one step toward the reading end on hover and focus (still under reduced motion) and
mirrors right to left. `startGlyph` (a named glyph, among them `plus` and `upload`), on the primary only, marks one that does something. A button
never takes both, which the types refuse, and a typed arrow in the label or an arrow passed through `endContent` is refused
by lint `button-arrow`. `EmptyNotice` `actionEndArrow` and `ItemAction.endArrow` carry the same on a notice's action and a
row or tile's action.

A Button (`md` 40, `lg` 48) with a start icon or an end arrow has 16 of padding on both sides, a gap of 8 and HeroUI's -2px inline margin on the icon. In Common the icon beside a label is 16 at either size
(`--grammar-icon-control`), the glyph of an `md` IconButton 20 (`--grammar-icon-alone`; the icon table, `packages/grammar/src/common/ramps.css`); a family may redraw them. Enforcer: story `Controls/Button icon sizes`.

### Tabs

Tabs switch whole panels; each tab owns its panel. HeroUI's `primary` is a segmented pill on a soft track and its
`secondary` is an underline bar; the contract keeps those names one to one. Page tabs, region tabs inside a surface and
filter tabs over a collection (`kind="filter"`) take the underline (Common's drawing; a family may draw a track:
[core](core/look.md#tabs-and-navigation), [offset-pop](offset-pop/look.md#tabs-and-navigation)), with the first label on the content edge (which look a choice takes: [tabs.choose.role](../ui/components/tabs.md#choose)); `primary` is
only the switch of a mode or period of the same data, two to four options, as the `action` of the `Section` that holds that data or a row's `control`. Every label is
one size, 14 (the selected one 500 plus the underline, 40 high), in every layer and in the pill. A page stacks at most two tab rows, written as one tuple
`Page header.tabs: [views] | [views, filter]`: row 1 on the band's line, row 2 compact filter tabs on the toolbar tier
with no full-width line of its own (a region set inside a page tab's panel draws its own separator). `end` puts a command at the strip's end, inside the strip frame, so the
strip's line spans the column under it. The bar lands on the `md` height, which is why Tabs have no size.

Each item accepts `isDisabled`, forwarded to HeroUI's tab: unavailable tabs retain the vendor's disabled semantics,
are skipped by keyboard traversal and cannot select or navigate their `href`. The controlled `selectedKey` still
owns the visible panel, including when every item is temporarily disabled.

An auto-advancing underline strip (a reel of demos, a story, or a carousel of cases) passes `advance={{ every }}` (in
milliseconds, with optional `isPaused`): `Tabs` cycles through enabled tabs on that interval, draws the active tab's
filling progress line automatically (replacing the static selected underline), and pauses on pointer hover, focus inside
the strip, a hidden document, `isPaused`, and `prefers-reduced-motion: reduce` (where the active tab shows a static mark).
When an external player owns the clock, items may instead pass per-tab `progress` (`0..1`).

No size prop: the bar lands on `md` ([ui/scale](../ui/scale.md)). Every tab is 14 with a 40 high target (the control step) and one
selected weight, 500, plus the underline, whatever the layer: page tabs, region tabs, filter tabs, the pill and level 2 in the
toolbar tier alike (FONT-7 in
[ui/presentation](../ui/presentation.md#type); measure `check:type`, `packages/grammar/scripts/check-type-roles.mts`). A set is never drawn one size smaller than the set above it; the layer is
told by position and by the separator, not by type size, so a second row never reads as a footnote of the first. The pane line rule: region tabs inside a pane (a `Tabs` strip that ends a `PaneSection`) sit on ONE full-width separator, the
band's bottom edge through the pane inset; the strip draws no short line of its own, no padding stands under it, and the
neighbouring pane loses its block-start border, so there is no second border 12px lower. A tab
without a leading glyph always shows its label, at every width. Overflowing tabs scroll with edge carets (OVERFLOW-4), and the
selected tab opens fully in view on the first render and on every change of the selection, the list or the box: clear of the carets'
gutter and of the strip's fading edge on a side where more tabs wait, centred when it is wider than that room.

A command that belongs at the end of a strip (an "Add region" button) is the strip's `end` slot, inside the strip frame
after the tabs and centred in its height, so the strip's line (its own, or the page band's) spans the full column under it;
a `Cluster` placed beside the strip for this is refused by review, because it cuts the line. Story `navigation-data-tabs-end-slot--end-slot`.

Spacing under a tab line (`--grammar-tab-line-gap`, 16): under a `Page` header that carries row 1 alone, the body starts 16 below the band's bottom
border (the line the page tabs stand on), not a region step. Owner: `packages/grammar/src/common/styles.css` (the page body rule beside `--grammar-tab-line-gap`).

The second layer is row 2 of the tuple, drawn on the toolbar tier: inside the sticky band, 8 under row 1's line, its compact filter
tabs (no full-width line of their own, the first label on the content edge, the same x as row 1) on one row with `end` pushed to the end, 8
above the band's closing hairline; the list follows 8 below that line. A level-2 strip never stands loose in the
page body or in a pane body: lint `starci-grammar/tabs-in-well` refuses an underline `Tabs` written in the body of a
`Page`, `Pane` or `PaneSection` outside a header row of its own or, `kind="filter"`, a `Section`'s `filter` row ([list-table](../ui/components/list-table.md) "Filter row").

A strip wider than its box scrolls to bring the selected tab into view and stops at the start of a tab: what is left of the one before is never a bare count. With the first tab selected it stands at the very start. A strip the reader scrolled stays where they put it until the selection or the window changes. A page control stands only when the tabs are wider than the room the strip has without the control's gutter.

### Removable filter chips

Peer values that filter a collection which stays in place are `Tabs kind="filter"`. A removable group may end with `onClearAll` and `clearAllLabel`: a "Clear all" text action
after the last chip, for a row of active filter values under a toolbar; it wraps under the chips when the row is full and leaves with
the last chip.

### Chip

A chip is a label, not a target, on two axes: tone (which settled fact) and emphasis. Its label starts with an
uppercase letter. A grammar's Badge is the vendor chip at soft emphasis and below the ramp, so status reads as
non-interactive; with `kind="count"` it is the single owner of every numeric/overflow count pill (Tabs, Sidebar, BottomNav, DropdownMenu, Board, IconButton, TopBar, Ribbon, and AvatarGroup), adapting opaque overlay backing, board-header ground, and avatar-overflow geometry through `OverlayCountContext`.
tinted text, never as a filled button-like shape; its `muted` tone drops the fill for a quiet marker.

`StatusDot` is a status drawn as a dot alone, static or `echo`, named by its `aria-label`; the dot is a solid disc in its tone (never a ring), 6px, and it and its size token are shared with `Badge isDot`, the status with its words, whose `isLive` makes it the state of a live feed. A dot is the live state of a system process (an agent, a connection, a run, a sync, presence): a record's business status or result is a `Badge tone` without a dot, and one entity carries at most one dotted `Badge`.

A `TagGroup` holds values the user entered, to remove, reorder, or append to (`onAdd` with `addLabel` draws the dashed 40px trailing add control at the group's end), and has no selection: its tag is interactive and
keyboard reachable, `md` by default, and a
reorderable group moves tags by drag and by Alt+arrow keys and announces each move. Peer values that filter a collection
are `Tabs kind="filter"`.

### Input

A field is a label, a control, a description and an error slot, drawn in that order, HeroUI's: the label is the
accessible name and sits on the control, the description is standing guidance under the control, and the error
lives in the field's own slot last. Label and control stay adjacent so a row of fields can align on its controls:
`Grid kind="form"` lays fields in rows whose label, control, description and error are shared tracks, so neighbouring
controls stand on one line whatever their neighbours carry, and its columns come from its own width. Groups
(`RadioGroup`, `CheckboxGroup`, `Fieldset`) keep HeroUI's group order, their description before the options they
explain. Its look comes from context: `primary` on the canvas, `secondary` inside a surface, so a field never
vanishes into its surface; the app omits `variant`. A field has one step, `md`, so a field and its submit align and
mobile text stays at the size that prevents focus zoom.

The field rule spaces every control alike, whatever it is (Input, Select, NumberField, Textarea, ComboBox, the date and time
fields, Search, CopyField, Checkbox and Radio groups, Switch, Slider): the label (md 14 / 500) stands 8 above the
control, the help, error or counter 4 below it, and fields stand 24 apart, set by the `Form`, the form `Grid` and the
`Fieldset`, never by a field; a `Fieldset` legend stands 8 above its fields and its actions 24 below them
([ui/components/field](../ui/components/field.md) FIELD-1..4). A hand-made label beside a control is refused by lint
`field-label`.

A `RadioGroup` tile with a price (`detail`) draws its `description` under the price. An option of a `RadioGroup` or a `Select` that names a tool, a provider or a channel may carry its `logo`: one of the
Grammar's closed registry (`LogoName`, `src/core/logos`: identity providers, AI vendors, channels, technologies). The few every
page carries are given by name (`claude`, `openai`, `google`, `github`, `messenger`, `zalo`); any other is given as its own
constant (`logo: redisLogo`), so only the page that names it carries its weight. The logo is plain data, drawn on the server too, by
`BrandMark` as the plain mark beside the name and hidden from a screen reader, because the name says it. A mark whose brand
colour is black takes the ink of the words, so it reads in the dark. Options with a logo and no sentence are tiles: two or three
stand side by side in equal widths at every size of screen.

### CopyField

A copy field is a read-only value the reader takes away: a field whose control is the value and, at its end inside
the frame, the copy action, at the height and in the anatomy of every field so it sits level with them in a row.
The value is a read-only textbox whose text is the whole value; a value too long for its box gives up its middle
under an ellipsis and keeps its end, because the end is what tells two keys or URLs apart, and the whole value
shows in a tooltip on hover and focus. A masked field is a secret: bullets and the last four characters, no
tooltip; a longer text that carries the secret (a command, a header) is drawn as the app passes it in `shown`,
the secret already hidden, truncated and read out as any value. Either way the clear value exists only in the app's `onCopy`, so the page never holds it. The action names
itself in the app's words; a copy confirms for about two seconds (glyph and name swap, announced politely), and a
refused copy is the field's error.

### Select

A select is a field whose control opens a list in a popover. It keeps the vendor's required trigger and popover;
the popover portals into the root so it keeps the grammar; its options are list rows. An option may carry a `logo`, drawn before its label in
the list and in the trigger. Inside a `Section` filter row,
`Select` reads `SectionFilterContext` and owns its single-line trigger wrapping in its own section. One step, `md`.

### Dialog

A dialog, an alert dialog, a drawer, a popover or a tooltip. Every modal overlay is named and closable, traps
focus, closes on Escape and returns focus to its trigger. A dialog's size is its maximum width, not a control
size. Enter in the only typed field of a `Dialog` presses its footer's one primary button (story `Overlays/Dialog enter`): not while that button is locked or
busy, not from a `Textarea`, not with a second typed field, and not where the body is a `Form`, which submits itself. A drawer comes from an edge. An alert dialog confirms one irreversible decision: dismiss first and
focused, confirm last. `Dialog presentation="inline"` draws the dialog's own panel in place, in the flow of its box, with no
backdrop, portal, trap or scroll lock: a picture of a dialog for a demo frame, a reel or a design board, a labelled group that
nothing dismisses; passing `progress={0..1}` on `presentation="inline"` scrubs the inline backdrop dimming, panel opacity and
entrance rise/scale inside the positioned frame through `--_dialog-progress`, so a reel never hand-builds a dialog. The default
`modal` is every other rule of this section.

### Menu

A menu is a list of commands behind a trigger. Sections are separated by the vendor's separator; a destructive
item carries the danger tone because its consequence, not its label, decides. Arrangement (which side the
selection mark sits on, the leading glyph size) is the grammar's to declare.

### List

A list is rows of peers: a `ListBox` when picking is the task, `Section kind="list"` wherever the rows report (an existing
surface or the page canvas, bounded or searched, filtered or paged), a data table when columns matter. A list is never a card. The chosen owner carries one heading and accessible name.
n rows have n-1 seams, separators are full bleed, and rows and captions share
one content edge. A static row's description takes two lines (three on a phone) before it is cut, because the row is scanned; a `settings` row's is never cut; an option's description in
a `ListBox` wraps, because it is read before picking, and a list clamps it only by `descriptionLines`. A table row
with `href` is one link to its record; a column with `editor` hosts its field in the cell; `isMultiline` marks a column whose cells hold wrapping prose sentences (cells wrap naturally and align to the top instead of truncating on one line); `low`-priority columns
fold into the first column as stacked secondary text on a narrow table. Below 768 px (or inside a narrow container when `phone="cards"`), `DataTable` answers narrow widths through `phone`: `list` draws compact rows where each value but the row's title and its status says its column name before it, `cards` draws each row as a card with its row-header column as the title and every remaining column stacked below with its column label (`<dl>`), and `table` keeps horizontal scroll with an optional `scrollHint` shown while the scroll region overflows. The leading slot follows the ramp, so a
row's identity mark matches the controls beside it. A `ListRowData` title remains text; `href` turns that title into a
native `Link`, whose `onFollow` reports navigation to its owning region. Without `href`, `onFollow` is unrepresentable.
The title link and any row command or menu are separate targets, never nested. A row that opens something (`onPress`,
`onAction`, `href`, `chevron`, or `onRowAction` on a table) is itself the one pressable and its title is plain text, never a
`Link` (lint `row-title-link`); a table's pressable row takes the pointer cursor and the secondary hover fill, and its row
commands stay separate presses. A list has one look wherever it stands, rows divided by hairlines ([ui/presentation](../ui/presentation.md#boundary)
BOUNDARY-7; lint `surface-in-surface`), bare or in one surface (LAYOUT-8). Loading shows the same rows at rest and
removes the title link.

**Selected and hover.** A navigation item (a `Sidebar` item, the current one) and a selectable list row (a `ListBox` option, a selected table row and its phone list row) mark the selected state with the accent soft pair: the `--accent-soft` fill, `--accent-soft-foreground` words and glyph, rounded like the item, and NO bar on any one edge. Hover is the neutral soft fill (`--default`; a table row `--surface-secondary`) with the words unchanged, and a selected item under the pointer keeps its accent soft fill. Keyboard focus keeps its ring. A status `edgeTone` bar is not a selected mark and stays. This is Common's paint; a family may fill it another way ([core](core/look.md#tabs-and-navigation), [offset-pop](offset-pop/look.md#tabs-and-navigation)).

### Link

`Link` is a native destination carried by text or one image. An inline text link takes the size of the text around it
(`size` defaults to `inherit`) and the foreground colour with an underline; the external glyph `↗` ends an EXTERNAL destination (`kind="external"`) only: an internal text link has none, and `variant="plain"` (a navigation row's title, a shell brand) has no colour, underline or glyph because the component around it is the affordance. Its text form takes string `children`; its media form
takes `media` as the existing `ImageProps` data and a required accessible destination `label`, with no children.
The compiler rejects mixing the forms. Image owns aspect, fit, dimensions, provenance, load state and fallback;
In a media destination, `plate="none"` preserves a cut-out mark's transparent, unclipped shape. Navigation, disabled state, external-tab safety,
focus and `onFollow` are the same for both forms. Media keeps its supplied destination name while the image loads or fails.
On coarse pointers (`@media (pointer: coarse)`), text links automatically maintain a `min-block-size` of `--grammar-touch-size` (44px) with no prop.

### Grid

`Grid` names a track layout by the content it carries: peer `cards`, aligned `form` fields, `main-rail`, independent
working `sections`, a reading `pair`, one `featured` focus with symmetric support, a dated event `week` or a
`week-summary` of daily metrics. `sections` holds children whose named regions remain independent. `pair` requires
`leading` and `trailing`; `featured` requires `leading`, `featured` and `trailing`. Both slot forms reject children,
arbitrary column counts and look props. Their DOM and focus order remains the supplied reading order. A pair's
portions are equal by default (`relation="equal"`), or `relation="narrative-media"` when narrative copy stands beside a wider media, demo or summary frame (5/7 tracks from 48rem); a featured focus stays between symmetric support tracks. These roles use the section gap and
keep one reading column when constrained (a `main-rail` takes the region gap); independent sections follow the wide workspace viewport, while a pair
and featured layout answer their own container. Choose by the content relation, never the desired breakpoint. A `main-rail` whose two columns are separate subjects
of one page takes `isDivided`: one rule in the `--border` token in the middle of the region gap, vertical side by side and horizontal once stacked; no column draws its own rule.

### DocsFrame

`DocsFrame` is a documentation reading frame that arranges a primary reading article (`children`) beside an optional
leading contents rail (`navigation`) and an optional trailing on-this-page aside (`aside`). Track geometry and sticky
rail positioning follow solely from which content slots are supplied (`both`, `navigation`, `aside`, `none`): single
column in reading order below 64rem, multi-column with sticky side rails from 64rem. No caller passes column widths or
breakpoint overrides.

`Grid kind="cards"` takes `size`: `card` (the default) holds a track floor of 16rem, so a phone shows one card per row; `tile` lowers
the floor to 9rem for small peers (a product, a table), so two stand side by side at 390 and a wide page fits as many as `columns` allows.
The floor narrows the track, never the controls inside it (their touch floors stay). A `tile` grid whose cells are all bare `Image`s holds
no words: in a host too narrow for three tracks of 9rem the pictures stand three to a row, never under 5rem each.

Week kinds take a region `label` and seven consecutive day regions in
reading order, including empty days; the development check refuses another count. The shared week renderer owns its
container queries. A week is an agenda in a narrow container and seven tracks at the medium width, at the inline gap.
A week summary wraps through one, four and seven tracks, at the inline gap, like a cards grid. The exact thresholds belong to
`packages/grammar/src/common/styles.css`; an app takes no breakpoint, gap or arbitrary column count. Existing day
content, empty states and actions remain inside their day regions. `Calendar` remains the date-selection control.

### Marketing motion

Six pieces give a public page its movement, over one set of ramps: `Reveal`, `Marquee`, `CountUp`, `StickyStory`, `ScrollStage` and `LayerStack`. The ramps are Common's
(`--grammar-motion-ease-out`, `-ease-in-out`, `-duration-base`, `-duration-reveal`, `-duration-count`, `-stagger`, `-distance-reveal`, `-distance-step`,
`--grammar-loop-marquee`, `-compact`, `--grammar-story-pin-top`, `-height`, `--grammar-scroll-stage-pin-top`, `-viewport`, `-step-height`, `-tail-height`, `-dot-size`); a family overrides a step on its own root (Offset Pop settles a rise with a small overshoot and
reaches further), and no piece, and no app, writes a duration or a distance of its own. Every piece draws its static, complete content first and adds movement only under
`prefers-reduced-motion: no-preference`, so reduced motion, a failed script and a browser without scroll timelines all land on the same complete content.

`Reveal` (`kind`: `rise` or `stagger`; `finishBy`, a `vh`, `px` or `%` length, the distance into the viewport by which the rise is done, an early finish for a band that is mostly on screen as it arrives) fades a region, or each direct child in turn, up as it enters the viewport: by `animation-timeline: view()` with no script where the
browser has it, otherwise by a small observer that marks only a region that starts below the fold. `Marquee` (`label`, its items) is an endless strip that pauses under the pointer
and while focus is inside; it draws its content twice and the repeat is `aria-hidden` and `inert`; under reduced motion it is one wrapped run. `CountUp` (`value`, `locale`,
`format`, `prefix`, `suffix`) counts to its value the first time it is seen; the final value is the text from the server's first byte, the moving figure is `aria-hidden` while it
runs, and under reduced motion it never counts. `StickyStory` (`label`, `steps` of `id`, `content` and `panel`, `stage`) pins a stage on a wide screen and shows the panel of the step
in the middle of the viewport; on a phone and under reduced motion there is no stage and each step shows its own panel below its text. `ScrollStage` (`steps`, `label`, optional controlled `step`, `onStepChange`, `onReducedMotionChange`, `children`) is a `frame` that pins a viewport-height stage under the site header across a discrete scroll runway, reporting the active step and drawing a vertical step-progress indicator on wide screens (`--accent` on the active dot, `--border` on inactive dots) while collapsing to an unpinned static flow under reduced motion. `LayerStack` (`label`, `layers` of `id` and `src`, the first on top, `spread` 0 to 1, `activeId`) is a `composite` that draws the layers of a system as stacked slabs in one picture (`role="img"`): `spread` opens them from packed to apart, `activeId` slides one out with a halo while the others fade to `--grammar-opacity-faded`, and spread with none singled out a beam joins them; it is the stage content a `ScrollStage` drives from its step, and under reduced motion it is spread, unfaded and still (`--grammar-layer-stack-*` in `ramps.css`). The picture-led marketing card is not a seventh
piece: it is a `SurfaceCard kind="tile"` with `poster.bleed`.

- **Context instead of props (Law 7).** `PaneGrid`, `Pane`, `Section` (`FilterRow`) and `PrimaryRailLayout` publish
  `PaneHostContext` and `PaneHeadRowContext` (`src/core/paneContext.tsx`). `PaneSection` and `Tabs` read
  their host context, self-stamp (`data-grammar-pane-head`, `data-grammar-pane-host`, `data-grammar-tabs-host`)
  and own their look in their own stylesheet sections with no look props (`band`,
  `line`, `divided`) and no parent-to-child descendant overrides.

`ScrollStage` (`core/frame/ScrollStage`, `common/components-scroll-stage.css`) sizes its scroll runway from the
discrete `steps` count and draws its progress indicator from `48rem`; under reduced motion the runway collapses to its
natural height, the frame unpins, the dots are hidden and `onReducedMotionChange` tells the stage content to render its
still layout.

`LayerStack` (`core/composite/LayerStack`, `common/components-layer-stack.css`) takes its layers top first and paints
them bottom first (the DOM reverses them, so no layer carries a z-index), each placed by its share of the stack
(`--grammar-layer-stack-position`) between the packed and the spread offsets of `ramps.css` "LAYER STACK", mixed by
`spread`. With motion allowed the layers ease between steps in the reveal time and float gently in turn, and the
`activeId` layer slides out (`--grammar-layer-stack-slide`, `-grow`) over an accent halo.

### Graph tile and avatar convergence

Diagram logo chips (`LogoChip`) and edit chips in `core/ext/graph` compose `IconTile` directly; `MermaidDiagram`
provides `DiagramChipContext` (`src/core/diagramChipContext.tsx`) so `IconTile` self-stamps
`data-grammar-in-diagram` and owns its diagram chip sizing in its own CSS section while remaining round. Graph
legend kind marks compose `StatusDotMark` instead of custom `[data-tile-tone]` swatches, and `FlowGraph` renders
agent avatars at Grammar's own size ramp (`Avatar size="sm"`, 24px) with no external cropping wrapper.

### EntryFrame

`EntryFrame` owns one full-height entry task. Its required `label` names the main landmark. Required named frame
slots `artwork`, `intro`, `identity`, `tools` and `footer` preserve the app's content, while `children` holds its
bounded form or outcome. The desktop context and task panes are equal; on a phone the context pane is hidden and
the compact identity remains above the form. Tools stay at the top trailing edge and supporting navigation below
the vertically centred form. The frame takes no width, gap, class or breakpoint prop. Artwork crop and paint stay
with the app's asset composition inside `artwork`; no content slot owns the surrounding page layout.

### ProductFrame

`ProductFrame` is a `frame`-tier container that holds a product screen at its design viewport size (`width` and
`height`, in CSS pixels) and scales the whole block proportionally to fit its host container via `ResizeObserver`
(capped at 1:1 so it never upscales blurrily). Its viewport reserves the exact `width / height` aspect ratio from
the first byte so layout never shifts, and Grammar owns its border edge (`--grammar-border-edge`), surface corner
radius (`--grammar-radius-surface`), elevation shadow (`--grammar-shadow-popover`) and clipping (`overflow: hidden`).
Optional `title` and `actions` draw a window header bar above the viewport, optional `footer` draws a foot band
below it, and optional `label` names the region for assistive technology. It accepts no `className`, `style` or
look props, and resets surface nesting for its inner stage so real Grammar screens render cleanly inside demos and
showcases.

Source: `src/core/frame/ProductFrame`, stylesheet `src/common/components-product-frame.css`. Families inherit the
frame through Common's root tokens.

### Editor menus (`CaretMenu` and `SelectionToolbar`)

`CaretMenu` and `SelectionToolbar` are `branch`-tier floating overlays (`NoChildren`) for rich text editors.
`CaretMenu` composes `ListBox` to show caret-anchored suggestions (slash commands, note links, mentions, tags),
keeping editor caret focus intact on pointer press and scrolling the active item into view. `SelectionToolbar`
exposes `role="toolbar"` and composes `IconButton` (`variant="link"`) with horizontal arrow-key navigation plus an
optional `inlinePrompt` (`Input` + confirm/remove actions) for inline editing such as link URLs. Both accept
optional viewport `anchor` coordinates to portal into the nearest `.grammar-common-root` clamped inside the
viewport, or omit `anchor` when hosted inside an editor-managed portal, and accept no `className`, `style` or look
props.

Source: `src/core/branch/CaretMenu` and `src/core/branch/SelectionToolbar`, stylesheet
`src/common/components-editor-menus.css`; the overlays are painted over `--overlay`, `--grammar-border-edge`,
`--grammar-radius-surface` and `--grammar-shadow-popover`.

### Wizard

`Wizard` is a `composite`-tier multi-step flow (`NoChildren`) that owns the step state machine, progress indicator,
active step body, Back/Next/Finish navigation bar, per-step validation gating and optional completed `result` panel.
It composes `Stepper`, `Heading`, `Text` and `Button` without re-skinning them: strictly sequential flows draw
`Stepper kind="bar"`, while flows with `allowStepSelect` draw interactive `Stepper` markers. Active step and
completion state work either uncontrolled (starting at `steps[0]`) or controlled (`activeStepId`, `onStepChange`,
`isComplete`, `onComplete`, `onRestart`). All UI copy comes from `labels`, and the component takes no `className`,
`style` or look props.

Source: `src/core/composite/Wizard`, stylesheet `src/common/components-wizard.css`. A step gates its Next with
`isNextDisabled` and `nextDisabledReason`, and the flow has submitting and loading states and `onRestart` on the result.

### ColorSwatch

`ColorSwatch` previews either an actual color value as content (`color`, delegated to HeroUI's swatch with its
checkerboard) or a registered CSS design token (`token="--accent"`, painted directly from the active theme without raw
hex literals in app code). Both forms require an accessible `label` and take no children or appearance props. A token
swatch may carry a `description` and a `copiedLabel`: when `copiedLabel` is supplied, pressing the swatch copies its
computed colour to the clipboard and announces the copied value in a polite status badge. Loading preserves its geometry
under the inert skeleton.

### SpecimenCard

`SpecimenCard` displays either a brand artwork lockup (`kind="artwork"`, with an `artwork` slot, required `label`,
optional `caption`, and `artworkInk`: `"dark"`, `"light"`, or `"accent"` stating the artwork's ink so `SpecimenCard`
selects a high-contrast surface automatically) or a typography specimen (`kind="type"`, with display `glyph`,
real-language `sample`, and optional `marks`). It is a `composite` (`NoChildren`) that takes no `className`, `style`,
or look props, and honours region loading with an inert skeleton.

### PlaceholderSlot

`PlaceholderSlot` marks an unfilled example slot with a dashed `--separator` boundary and a Grammar `Badge` example tag
so readers never mistake it for live customer data. `kind="mark"` frames a placeholder mark (`label`, optional `tag`);
`kind="card"` frames a story-card format (`tag` required, `eyebrow`, `headline`, optional `meta`, `summary`, `footnote`).
It is a `composite` (`NoChildren`) and honours region loading with an inert skeleton.

### Figure destinations

Each `Figure` may carry a native `href`, optional `Link.onFollow` and `isDisabled`. Its whole cell is one named keyboard
target through the root router and draws no chevron or arrow (the pointer cursor and the row hover surface are the cue); values retain their default-tone figure treatment (DISCIPLINE-2). Loading, disabled
figures and pending cards open nothing. A figure without `href` carries no follow handler or disabled destination state.
### Item actions

`ListRowData.actionsInert` draws a row's command, menu and control as a picture (a demo, a reel): they take no pointer, no focus and no place in the accessibility tree, and a press over them reaches the row. The
chevron-only end of a pressable row is the same kind of mark and never takes a press itself.

`ItemAction.isPending` forwards the Button's action-owned spinner and duplicate-press guard in both row and tile actions;
it differs from the unresolved-content `isLoading` geometry.

### Alert

An alert is feedback in the page; a toast is the same anatomy in the one region. The tone is a settled fact.
Common draws it as its soft pair, the tint under the glyph, title and description in its foreground, with no shadow and no border; a family may keep
the tone for the glyph alone ([core](core/look.md#notice), [offset-pop](offset-pop/look.md#notice)). A negative tone is announced assertively, everything else politely. A toast with an action, or a
negative one, stays until dismissed. With `kind="callout"` the band is a static contextual or editorial note (`role="note"`, not a live
announcement) and omits the default status glyph unless `leading` is supplied; paired with `tone="accent"` (`--accent-soft` /
`--accent-soft-foreground`) it serves brand callouts and context strips while meaning notices keep their meaning tones.
A page heading kicker is passed as the `eyebrow?: string` data field on `PageHeader` (never a standalone `Eyebrow` component).

### Quote

A quote is words taken from a source, drawn as a `<blockquote>` on a tinted ground at the nested inset, one radius below
the surface that hosts it. It is not a surface: it has no shadow, no outline and no action, so it stands in a pane, a card
or a drawer without putting a surface inside a surface. It names its source in one short word and, optionally, where and
when the words were said. It reports no outcome (that is an alert) and carries no thread (that is a message bubble). Replied-to
chat messages inside a bubble use `ReplyStrip`, never `Quote`.

`Inset` is the same ground around anything else: a tinted box at the nested inset, one radius below the surface, with an optional
muted label above its content that also names the group. It is not a surface (a card inside it is refused like a card in a card). A
loading `Inset` is a loading region: its children draw the geometry of their ready boxes and it carries the one `aria-busy`.

`Disclosure` takes a `leading` step mark (the same mark as an accordion row) and its `summary` stays the meta at the end of the trigger row; `kind="quiet"` handles quiet optional details (such as "Evidence (2)" or "Chi tiết kỹ thuật" with a mono/code body).
`Accordion` joins sibling disclosures into one list divided by full-bleed lines (with optional `allowsMultipleExpanded`, item `leading` step mark, and trailing `summary`). A loading region keeps
the titles and draws each step mark and summary as geometry. `Expandable` owns only clamped prose (`content`, `lines`, `moreLabel`, `lessLabel`), hiding its text-link toggle when the text already fits.

### Editorial primitives (`Clause`, `FigureFrame`, `ChangelogEntry`)

`Clause` is a numbered clause or passage of an editorial or legal document (`composite`, `NoChildren`), pairing its tabular `number` with its `body` (and optional `heading` and anchor `id`). `kind="paragraph"` (default) draws a run-in numbered paragraph (`1.1 ...`); `kind="entry"` draws a standalone numbered passage (`01`) in a reading column with its number in the start track over a hairline. Loading draws skeleton lines inside the unchanged container.

`FigureFrame` is a semantic `<figure>` frame (`frame`, takes `children`) pairing arbitrary Grammar content (a product window, card, table, code block or media) with its required `<figcaption>`, plus optional reference `label`, `source` attribution and anchor `id`. Unlike `Image` (a leaf that crops bitmaps to a declared aspect ratio), `FigureFrame` never clips or re-frames its subject (named `FigureFrame` to avoid colliding with the KPI `Figure` data type).

`ChangelogEntry` is one dated release or product changelog article (`composite`, `NoChildren`), pairing `<time dateTime>` with optional `version` and `category` `Badge`, a `Heading` at `headingLevel` (default 3), an optional muted `summary` and an optional bullet list of `items`. Loading draws skeleton lines inside the article container. Lead introductory prose on editorial and site pages uses the existing `Text role="lead"`.

### MessageBubble

Message receipts and transport outcomes use `MessageStatus` in the existing footer slot, without widening the bubble's
props. Its `kind="receipt"` has `sent`, `delivered` and `seen` facts, with typed readers only for `seen`;
`kind="transport"` has `queued`, `sent`, `failed` and `unknown`. Localized `label` remains visible beside native
marks; readers retain accessible names and localized overflow copy. Its announcement is polite and atomic.

A message bubble is one message of a conversation; every conversation is `MessageBubble`s in a thread the app keeps, and no screen draws its own
bubble. Common draws three faces, and a family may draw them its own way ([core](core/look.md#conversation), [offset-pop](offset-pop/look.md#conversation)):
the thread stands on the one white ground (`--background`, which is `--surface`),
the reader's own message (`side="outgoing"`) is the brand fill (`--accent`) with its foreground (`--accent-foreground`), and the
other party's (incoming, text or `content="card"`) is one flat look on every host, the `--surface` fill with the 1px edge line and no shadow.
A chat is one `ChatFrame` on any host: the header, the thread and the footer
on that ground, two 1px lines between them, a `Pane content="chat"`, a `Drawer` body or a page section as its host; the thread is
the only scroller. When `ChatFrame` mounts inside a `Drawer`, it registers through `DrawerChatContext` so `Drawer` self-stamps `data-grammar-drawer-chat` and owns its chat-host ground and gap. `MessageBubble` provides `OutgoingBubbleContext` (`onAccent`, `isPicking`) so `Text`, `Badge`, `Quote` and `ReplyStrip` self-stamp `data-grammar-on-accent` and `MessageActions` self-stamps `data-grammar-picking`, each owning its own paint in its own stylesheet section (Law 7). The replies a card offers are `Section kind="list" layout="suggestions"`. The
corner on the author's side tightens to point at the avatar. An app never restyles a face.

A card's bottom area is its keyboard (`CardKeyboard`, role `card-keyboard`), drawn by the card face from `MessageBubble content="card"` `keyboard` and `replyKeyboard` data, never placed by an app: rows of 1 to 3 keys edge to edge of the card with a seam above, between rows and between keys, each key
44 tall at least, the primary filled, a danger key in the danger look, a plain key neutral; a pick list (label start, meta end); an input row (the app's
field and the send key); the settled line of an answered card; and a reply keyboard attached under the face (one shared edge, its own rounded bottom
corners). A text bubble refuses both props.

### EmptyState

An empty state is the one answer for a region or a page with nothing to show, a no-match, or a failure: a centred stack of media, a
title, a description and actions, in the place of what is missing inside the unchanged surface. Its title composes `Text` directly (`title.page` on `scope="page"`, `title.section` on a region, `body` muted on `mark="none"`), so no parent rule reaches into `Text`. The actions are one primary and at most one
secondary, and only when a real next step exists. The media is an icon on a neutral circle: the
subject's own, or the tray. A failed read takes the icon of its reason, from a closed set the Grammar owns: the server did not answer, the reader is offline, the reader has no right, the record is gone.
Only the not-found page (404) and the server failure (500) take an `illustration`, drawn by Illustration at the state step (160px, 120px below 48rem), decorative and
tied to its asset slot; the type refuses an illustration without its `systemPage`. The loading of its illustration never
changes the stack's size, and a failed file keeps the stack and its actions.

### Image

An image is one picture that carries content, in a box that claims its ratio before the bytes arrive. Its `alt` is required (empty only
for decorative art); its `ratio` is one of 1:1, 4:3, 3:4, 16:9, 9:16, 21:9 or auto; its renditions become `srcset` and `sizes`; it is lazy and
async-decoded by default (inline `data:` URIs such as browser-generated QR codes decode synchronously and paint immediately without shimmer);
a shimmer stands in the box while a remote image loads and a neutral glyph on the plate when it fails; a caption makes it a
figure, and `zoom` opens it in a lightbox on the Grammar's overlay mechanics. The corner is the theme's one radius; when rendered inside a
framed-ground host (media `Link` via `FramedGroundContext`), `Image` stamps `data-grammar-in-framed-ground` and owns its plate-less
look in its own CSS section rather than being restyled by the parent. The file is a `src`
or a `staticsKey` resolved by the nearest `StaticsProvider` (an app's statics, addressed by key, never by host); a raw `img` is refused
(R442). `Image` frames pictures directly at `measure="full"` (default), `"compact"` or `"reading"`.

### Video

A `Video` (tier `branch`) is one element for every recording: MP4 and WebM natively, HLS natively where the platform reads it and through
hls.js elsewhere, and MPEG-DASH through dash.js. Its `sources` are listed in order of preference and the first one the browser can play is
loaded; the player libraries are the Grammar's own dependencies, imported dynamically only when a source needs them and never fetched from a
CDN. The box claims its ratio (16:9, 9:16 or 1:1), shows the poster, requests no stream until it nears the viewport, and ends in an in-place
notice when the stream fails or nothing listed can play. When `controls !== false` (the default), `Video` renders Grammar-owned transport
controls: play/pause (`IconButton`), elapsed/total time, seek scrubber (`Slider`), mute/unmute, WebVTT captions toggle when `tracks` are
supplied, optional playback speed selector (`rates` as a `radiogroup`), optional `chapters` strip with per-chapter progress and jump-to-time
buttons, and a poster play cue; `controls={false}` renders a bare video frame for ambient loops. An optional `caption` renders beneath the
player. `Video` takes `NoChildren`, accepts no `className`, `style`, or look props, honours `isLoading` via `withRegionGeometry`, disables
controls cleanly on `error` or `unsupported`, and skips `autoPlay` (always muted and inline) under reduced motion. A raw `video` is refused
(R442).

### CompositionPlayer

A `CompositionPlayer` (A21, `@starci/grammar/core/ext/remotion`, tier `branch`) plays a Remotion composition, a moving picture drawn by code rather
than read from a file (a file is `Video`'s). It takes the composition (`component`, `inputProps`, `durationInFrames`, `fps`, `compositionWidth`,
`compositionHeight`) and its playback facts (`playbackRate`, `initialFrame`, `loop`, `autoPlay`, `acknowledgeRemotionLicense`), fills its container's
width at the composition's aspect ratio (`DNA-COMMON-COMPOSITION-PLAYER-FILLS-WIDTH`, `DNA-COMMON-COMPOSITION-PLAYER-RATIO`), is a labelled region
(`label`), draws no controls of its own (no click to play, double click to full screen or space key; the app's controls drive its `ref`,
`CompositionPlayerRef`, Remotion's `PlayerRef`), and drops `autoPlay` under reduced motion so the reader sees `initialFrame` still. `@remotion/player`
and `remotion` are optional peers; only the ext imports `@remotion/player`, and an app imports `remotion` only to write its compositions.

Source: `core/ext/remotion`, stylesheet `core/ext/remotion/styles.css`. The library boundary of the ext is
`EXT_LIBRARIES.remotion`, checked by `npm run check:libraries`.

### Illustration

An illustration is decorative or generated character art for a hero, a marketing band or a page-level state: it says nothing the words beside it do not and is hidden
from assistive technology unless its `alt` names it. It claims a ratio (or fills its host), paints no plate in any fit (so transparent character art with `fit="contain"` stands directly on the ground under it), and below 48rem a `compact` source and ratio may
replace the wide crop (art direction through `picture`). Its states are a shimmer while it loads and the empty box when it fails. Generated art
reaches the page through `Illustration` or `Image` (R338), carrying `AssetSlotProps` provenance. A raw `picture` is refused (R442).

### Avatar

An avatar is an identity mark at `md` (40, the height of the controls beside it), `sm` (24, an icon's size) or `lg` (56, the one identity being edited; a
family may set its own `lg`). Without an image it draws initials coloured by a stable seed, which Grammar writes itself (nothing is fetched, no name leaves the page), or, as a MARK, an icon on a round brand-colour plate (a
provider or a channel); an agent's avatar is initials only with an accessible name that says so, and its "AI" is the neutral Chip that
follows the NAME (`AgentName`, `isAgent` on the name slots); avatars in a row or from a list are one `AvatarGroup` of people and marks
at one size, with `max - 1` items then a "+N" tile (lint `avatar-row-uses-group`). The provider connections something uses are an `AvatarGroup` of `kind: "logo"` items (a
brand logo as the plain image, fitted inside, with no plate and no edge), and a lone logo an `Avatar kind="logo"` of the same
`size`; logos are sized by `size` alone. Where an avatar is given as data (`AvatarData`: a list row's `leading`, a tile's `mark`, a `DescriptionList` `lead`) it takes the same
`mark` as `Avatar`, so a provider whose picture is not there yet shows its logo. `AvatarGroup` publishes `AvatarGroupContext` so each `Avatar` inside a `row` or `grid` cluster stamps `data-grammar-in-avatar-group` and owns its own ring, clip and danger outline in `Avatar`'s own CSS section (no `ring`, `stacked` or `xs` props). Passing `onPress` (with optional `isDisabled` and `status`) turns `Avatar` into a circle `PlainPressable` (`size="control"`, 40px touch target, named once) with an optional top-end status dot. The exported `PlainPressable` lets an app wrap its own content as a menu trigger.

### CalendarDay

`CalendarDay` is a passive calendar-region heading, not a date-selection control. Its vendor-owned date-only `value`
provides the day number and `<time dateTime>` value; the app supplies the full localized `label` and authoritative
`isToday`. Only that current date receives `aria-current="date"` and the current-date emphasis. The app's cell actions
remain separate; the leaf selects nothing and adds no scheduler behavior.

### PaneGrid

A pane grid divides a bounded height into named areas (`["a b c", "d d d"]`): A, B and C side by side with D below. Panes
sit flush with no gap and one divider between neighbours (vertical between columns, horizontal between rows, n-1 lines,
none on an outer edge), all in the same border colour and weight as every other divider. Columns and rows are track roles (`auto`,
`fill`, `fill-2`, `fill-3`, `compact`, `standard`, `wide`, `list`), and `areas`, `columns` and `rows` may be given per breakpoint
(`base`, `medium` from 48rem, `wide` from 70rem), chosen by container query on the grid's own width. Each `Pane` is a
borderless surface (`surface`) or a plain div, may be its own scroll owner, and may collapse into a drawer where its
area is not arranged. A pane owns its content inset (`inset`: `content`, the default, or `flush` for a nested grid or
a full-bleed canvas): it never pads itself, so dividers, nested grids and scrollbars stay full-bleed, and it publishes
the clearance of each side by contact (the content clearance inline on both sides and at an outer block end, the
separator clearance at the block start and facing a divider) to its `PaneSection` bands. A `PaneSection` is the one
band of a pane: it pads inline by the pane inset, stacks with the row gap between its siblings, may take the remaining
height (`grow`), be its own full-bleed scroll owner with the inset inside it (`scroll`), centre a head band (`align`),
let one horizontal scroller reach both pane edges (`bleed`), and space its own children (`gap`); a pane and a section
take no class and no style. Inside a pane, a list resolves the panel inset and an unpainted secondary tab track drops its
track padding, so every box starts at the content edge while the text inside a box keeps the vendor's own padding.
The grid refuses a child that is not a pane, and a pane holds sections or one nested grid.

`PaneHeader` is the head band of one pane, the content of a `PaneSection align="center"`: the back control of a phone
(drawn only where the grid shows one pane at a time, below 48rem), an identity mark, the title with one status beside
it and one muted line under it, and the pane's commands at the trailing end. The row is as tall as a touch target, so
the heads across one grid row share a height whether or not they hold a command; a long title truncates, and a loading
head lays its slots out unseen under a shimmer so the band keeps its box. It paints no surface or rule.

A region that fails reads its message as the title, the way out as one muted line and the retry as an alternative
command: in a pane (not in a card or an overlay) as a soft danger band across the region, elsewhere as the centred
notice. An empty region reads the same way, its message as the title and its description as the muted line.

### Data views

Three data views answer situations no other component does, each in the four states of a region. A `Board` is peer
columns of rows (stages; a column's `fact` is what the stage comes to, on its own line under the name; each column carries `data-grammar-board-column` with its id and each card `data-grammar-row-id` with its row id, the documented handle `boardCardOf(root, id)` selects by; `carriedId` marks the carried source card with `data-grammar-board-carried` and hides it in place while preserving layout space, and `BoardCardGhost` or `boardCardGhostHtml` draw a card again, lifted, outside any column; `Board` and `BoardCardGhost` provide `BoardCardContext` so `ListRow` stamps `data-grammar-board-card="card" | "ghost"` on itself and is the single owner of the board card face in both Common and Offset Pop with zero look props) that scroll as one row and snap, one stage at a time on a phone; each column is one recessed lane, a section step from the next, and its items are object cards, 8 apart, with
its title and count, answers for its own empty state, and a loading board keeps its titles and draws its rows as geometry. A
`ScheduleGrid` places entries by row and column (a week by hour, people by day, a month by week) in a real table with a
caption, column headings and a heading per row; below 48rem of its own width it reads as an agenda in which each entry names
its column and empty cells are not drawn, and a loading grid keeps its headings and draws shimmering entries. Every measure bar and chart (`Progress`, `Meter`, `ProportionBar`, `SegmentBar`, `FunnelChart`, `IntervalChart`) shares one internal track-and-fill anatomy (`--grammar-bar-track`, `--_bar-fill`, `--grammar-bar-{sm,md,lg}` and `--grammar-bar-radius-{sm,md,lg}`), with brand `--accent` as the default measure fill (Decision 9). Bars, lines and
sparklines are the charts extension's (`@starci/grammar/core/ext/recharts`); core draws no chart of its own.

The Grammar has no group of attached buttons: a choice among a few has one component by meaning. `Tabs` switches a view or, with
`kind="filter"`, narrows a list that stays in place (the same underline at the same size, inside the list pane under its search field, a `count` per tab drawn as a grey chip, an attention count (`isAttention`) on the accent soft pair, a strip wider than its row scrolls sideways with the selected tab always visible). On a phone a tab track inside a page fills its row and its tabs share it equally, never narrower than their words, and the loading strip has the same width; a `Select` or `RadioGroup` chooses a value
of a form, since a tablist is not a form field; a date is the `Calendar` and a time a `Select` of its free times; actions are separate `Button`s or a
`DropdownMenu`.

The `Calendar` takes a controlled `value`, `minValue` and `maxValue`, `isDateUnavailable` with an `unavailableReason` (a full day says so
on hover and to a screen reader), a `locale` (and so the week's first day: Monday for Vietnamese) with `firstDayOfWeek` to override,
and `isLoading` (header and cells kept, numbers as geometry, nothing focusable). A taken time is a disabled option of the `Select` of times, with a `disabledReason`.

### Fragment

Fragment is Common's escape hatch, so its law is stated once in [common](common.md#fragment), not per grammar: every grammar has it, and a grammar changes none of it. By default it renders no wrapper element; `box="fill"` renders a plain fill-container box in Grammar's own common layer with no paint, inset or radius, so external regions fill their host without opening `@layer starci-grammar-common`.

### VisuallyHidden

`VisuallyHidden` is Common's accessibility leaf: it renders screen-reader-only text (`children: string`, optional `as="span" | "div"`, `id`, `live`) clipped to a 1px off-flow box so assistive technology reads it without affecting layout. It replaces direct `.starci-core-visually-hidden` class use in app code. For portalled app overlays that need the nearest `.grammar-common-root` host, Common exports `overlayRootOf(el)`.

The class is `.starci-core-visually-hidden`; an app uses the component instead of writing it.
`overlayRootOf(el: Element | null): HTMLElement | null` (`src/common/overlayRoot.ts`) returns the nearest
`.grammar-common-root` around `el`, falls back to `el.ownerDocument.body` and returns `null` for `null`, so an
app-managed portal (an editor bubble menu, a caret-anchored picker) inherits the family's tokens and CSS.

### Page

A page is one route's frame, and its `header` is data: the trail, the page heading (the document's one h1) with the subject's mark,
status chips and summary, the page's commands, and the page tabs. The header is a band, not a card: a surface across the
primary region, whose content shares the page's measure so header and body share their edges, and which ends in its own
full-width separator, drawn with or without tabs. Page tabs stand on that separator and the selected underline lies over it,
so the tabs read as the switch of everything below. A grammar decides the band's paint and the separator's weight; the slots,
the inset, the separator and where tabs stand are the same everywhere. The page is the single owner of the page inset and the
vertical rhythm: the band and the body, and the body's sections, sit a region step apart, and the body clips past its content
box so nothing in it reaches across the gutter. Layout frames place regions and never inset a page. A page without a band
starts its body one region step down, a `bleed` or `panes` page at the very top. A bleed page is an app surface: no gutter, no block padding and no clip, its body filling
the region, under the band or the trail alone. A document page (`chrome="document"`) is a long scrolling document, a public site page or a landing: its body is as tall as its content and never clips, with no gutter, no block padding and no measure of its own, so its sections own their measure and the document scrolls. It is laid out as the same children with no Page: a page with no band and no trail draws no box (`display: contents`), and under a band or the trail alone the body follows one region step down in one plain block. A bleed or panes page fills the window by default; `fill="container"` fills its parent box instead (a bounded frame, a demo window, a framed preview): the page is 100% of the parent, takes the compact container inset (`--grammar-inset-open`, 1.5rem) automatically so apps never override `--grammar-page-inset`, the fill box takes what the band leaves, and no viewport height, fill measure or `minHeight` floor applies. A `Footer` owns its default group label emphasis (foreground ink, section-title size, semibold weight) with no look prop (`columns`, `brandPlacement` and `linkTone` cover directory structure and link tone). A panes page (`chrome="panes"`) is a tabbed app page whose body is one pane grid:
the band (with or without tabs) or the trail, then the grid attached to the band's separator with no gap, block padding, radius
or card, reaching both content edges and the viewport bottom less the grammar's bottom chrome (the page measures the fill box
itself). `isLoading` passes to the band; the body's blocks own their loading. Every console page states its trail: `header.breadcrumbs`,
or `breadcrumbs: "root"` for the console's root page, which draws nothing (lint `page-breadcrumbs`). `header.tabs` is the
tuple of one or two tab rows, see Tabs.

### Section

A titled section is a named region whose title is its heading and its landmark name; no free heading exists. `kind="list"` holds rows of typed items (`ListRow`), with a `filter` slot for
`Tabs kind="filter"` and a `layout` (`rows`, `keyValue`, `suggestions`, `settings`; `trail="aligned"` stands the ends of `rows` in columns); it is the one list owner, within a surface and on the
canvas. Its head, filter and content stand one row step (12) apart, because the page body stands its sections a region step apart and
a container's children stand closer than its siblings, and its page command hugs its label at the end of the head row, its
text at `md`. The head carries `title`, `count` (marked `isAttention` when the number is work waiting for the reader), `fact`,
`meta` and that one `action`; the `caption` stands under the content. A card heads itself with its `label`, so a section around one card is refused.

A region (`kind="region"`, the default) holds children under an optional `filter` that narrows all of them. A list's filter and a
region's are one flat wrapping row: the filter tabs, the search and its selects share a line on one bottom edge; below the narrow
step the tabs and the search take a line each and the compact selects share the next at their content width. A region the page title already names supplies `ariaLabel` in place of `title`, as a headless list or strip does.

A full-width top-level page section passes `sectionRole` (`content` for primary reading or document flow, where adjacent `content` bands under `Page chrome="document"` alternate automatically onto `--surface-secondary` with `--grammar-seam-width` seams in CSS; `callout` for a high-contrast emphasis or commitment region; or `brand` for a brand call-to-action region only). Each role centres its inner content within `--starci-core-page-measure` with horizontal page inset and keeps `overflow: visible` (`DNA-COMMON-SECTION-ROLE-OVERFLOW`) so sticky descendants such as a legal or docs table of contents keep sticking. Any section that serves as an in-page jump target passes standard `id`, which applies sticky-header scroll clearance (`scroll-margin-block-start`, `DNA-COMMON-SECTION-ANCHOR-OFFSET`). A titled section may also pass `eyebrow` (`Q04=B`) for a short kicker line directly above the title. A `callout` or `brand` band hands its own ink to the copy inside it through `BandInkScope` (A21): `Text` and `Heading` stamp `data-grammar-on-band` and take the band's colour (`--background` on callout, `--accent-foreground` on brand; a muted line at the secondary emphasis, a status tone keeps its own words), the section head and caption follow, and every surface (`SurfaceNesting`: a card, a dialog, a popover) resets it, so a card on the band keeps its own ink (`DNA-COMMON-SECTION-BAND-INK-CALLOUT`, `-BRAND`, `-SURFACE-RESET`). There is no inverse tone prop: the band is the fact.

`kind="figures"` is the one look of key figures, FLAT, wherever it stands (the page, a pane, a drawer;
held on `SectionFigures` stories): no tile, no ground, no outer border and no drop shadow; the figures touch and are parted by inner 1px `--border`
hairlines only (a vertical one between two figures of a row, a horizontal one between rows, a plus sign on a phone 2 x 2, none on the strip's edge),
each figure padded 18 from a vertical line and 12 from a horizontal one; the figures of a row share their rows through a subgrid (label, value, flag,
meta, trend), so values stand on one line even when a label wraps, and a short last row keeps its columns, never stretched. Each figure is a small `--muted` label over a large `--foreground` value in tabular numerals:
a figure's `flag` (`{ text, tone }`, tone warning, danger, info or success; the app passes it only when the figure needs the reader) is a soft chip on the foot line under the value, saying what to do; it never tints the value, and there is no tone dot. A figure's `delta` (signed words
and a stated tone: `success`, `danger` or `neutral`) is a soft chip right after the value, the Grammar `Badge`: chips are the only place
a soft ramp paints ([ui/presentation](../ui/presentation.md) "Soft ramps are for marks"). A figure's type is
[ui/presentation](../ui/presentation.md) FONT-5, and a figure may be a native destination.
The strip answers its own width (container query, no script): one row from 40rem, 2 x 2 from 18rem (a phone), one column below; **three
figures never leave a hole**: one row from 30rem, and on a phone too when every value fits a third of it (`FigureCells` counts the characters, `data-grammar-figure-fit`), else one
column; five figures take one row from 52rem, 3 + 2 from 30rem and 2 + 2 + 1 below. The strip stands in its own
`Section`, above the section it summarises. Loading uses the same known cells or the shared default three-cell shape; error
replaces the strip. A strip that owns its visible heading supplies `title`. An already-headed strip supplies required
`ariaLabel` and adds no heading; the compiler rejects mixing the forms or supplying head controls to a headless strip.

### Diagram

A diagram draws a structure the reader follows: `MermaidDiagram` renders an article's Mermaid source on the core's graph ext canvas
(`@starci/grammar/core/ext/graph`, Mermaid the parser, xyflow the renderer, in the grammar's tokens); a node graph is the core's graph ext (`@starci/grammar/core/ext/graph`: a run's flow, a data ERD, a knowledge map, and
`PlacedGraph` for caller-laid-out step canvases with typed node/edge/edge-label slots, camera bridge, `height` facts `frame | content | inline | panel | stage | pane` and a keyed visually hidden `reader` list (steps with the current one `aria-current="step"`, then roads; A21); a step card frame states `isSelected`, `isDimmed` and `isPlaceholder` through `stepCardFrame` facts and the card takes typed `actions`; [graph](../ui/components/graph.md)), never a `Fragment` and never an app's own xyflow. Graph pills and descriptions compose core `Badge`, `InlineStatus` (reading `EdgeSlotContext` when straddling a border or line so each owns its own surface mask and hairline border), and `Text` tones (`tone="muted"`) with no cross-component CSS overrides. On a workflow step node, a read-only triggers pill (`onTriggersPress` omitted) renders the core `Badge` inside `EdgeSlotContext`, while a pressable triggers pill renders a `<button>`. A
diagram is one named image in a frame that reserves its height in every state: the loading skeleton keeps that box,
and a source the renderer refuses stays in the region as code under an error. A grammar decides the frame and the paint; the reserved box and the error carrier are the same
everywhere.

### Charts

A chart or a sparkline is drawn by the charts extension of the core grammar (`@starci/grammar/core/ext/recharts`), never by hand-drawn SVG and never by a chart library imported in an app. The library is imported only inside that extension; core never imports it; it is an optional peer dependency. A chart is one named image in a box that keeps its height in loading, empty and ready; its series are tone tokens, its axes and grid muted tokens, its tooltip a shadowless surface. An area's soft fill is its series token through the opacity tokens; a donut draws at most six parts, the rest folded into Other under the app's label, with its legend of values and shares as text beside the image.

### Upload

Every upload is taken by the upload extension of the core grammar (`@starci/grammar/core/ext/dropzone`, `Dropzone` over react-dropzone, loaded lazily), never by react-dropzone or another upload library imported in an app. The library is imported only inside that extension; core never imports it; it is an optional peer dependency. The zone is a surface with a 1px dashed edge and no shadow that takes files and folders (a folder flattens into its files with their relative paths); drag-over paints the info soft surface, a refused drop the danger soft surface with the reason in words (too big, wrong type, too many). One picture is not the extension's: `FileDropzone` with `image` makes the frame itself the drop zone (idle, drag over, uploading, done, failed, disabled). Each upload the app runs is a row: a 24px file-type icon, the name, an info Progress and an inline status of the three glyphs. Every word comes from the app's `labels`.

### AI chat

A chat with an assistant is the chat extension of the core grammar (`@starci/grammar/core/ext/chat`, `AiChatThread` over assistant-ui's headless primitives and its external store runtime), never assistant-ui or another chat library imported in an app and never a hand-built thread for an assistant. The library is imported only inside that extension; core never imports it; it is an optional peer dependency. The app owns the messages and the run; every part is Grammar: the chat frame on `--background`, the reader's turns neutral soft bubbles at the end side, an assistant turn plain markdown across a centred reading column, a tool call a folded row with its status mark, the proposed result a card whose approve is its one primary, and one bordered composer box, the core Textarea over a foot row with the hint and a send that turns into stop while an answer runs. Every word comes from the app's `labels`.

### Demo choreography

Choreographed product walkthroughs and Remotion reels use the optional demo extension of the core grammar (`@starci/grammar/core/ext/demo` and `@starci/grammar/core/ext/demo.css`, wrapped in `@layer starci-grammar-ext`): `DemoStage` (`width`, `height`, `label`, optional `camera`, `presence`, `isAmbientFloat`, `children`) and its parts (`DemoStageScene`, `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`, `DemoStageTiles`, `DemoStageCarry`). `DemoStageTiles` (`label`, `tiles` of `id`, `x`, `y`, `turn`, `image`, `name`, `note`; `frame`, `stageWidth`, `stageHeight`, `tangle` paths, `outcome` `fuse` or `scatter`, `resolveAt`) is a frame-driven field of tiles: they enter one after another, lean and bob, may be tangled by dashed paths whose dash runs with the frame, then fuse into the centre in an accent flash or scatter outward; it is one picture (`role="img"`), and under reduced motion the tiles rest fully drawn with no flash. `DemoStageCarry` (`card`, `from`, `to`, `progress`, `lift`) carries a card picture (a `BoardCardGhost`) from one stage rectangle to another under the stage pointer, lifted by `lift` (rise, lean, growth and shadow from the stage's tokens), below the pointer layer; the live card stays the Board's, hidden while its row is `carriedId`. Core and Common never import it; apps that render product demos import the subpath entry and its sheet directly. Decorative overlays are `aria-hidden` and non-interactive, inactive scenes are `aria-hidden` and `inert`, and ambient float stops under reduced motion.

### Shell

The shell is the frame of an app: one shell owns the bar, the navigation and the mobile drawer, and one owner
scrolls each axis. Every bar control is `control`. The only bottom bar is the `BottomNav` in `WorkspaceShell`
`compactNavigation` (three to five places); otherwise on a phone the navigation is the drawer. A page that ends in one action
pins it with `PinnedActionBar`; one that ends in a payment passes the amount as data, `total={{ label, amount }}` instead of `summary`: the word small, the
amount large in full ink, so an app never picks a type for it (story `Catalog/Picture audit repairs`).

### CheckList

A check-bullet list (`CheckList`, composite tier) renders a semantic `<ul>`/`<li>` of typed `items`, each led by a required
round 20px mark disc (`--grammar-tile-item-size`, `--grammar-radius-round`) carrying a Heroicons outline glyph through `Icon`
(`HeroCheck` for `kind="included"`, the default; `HeroMinus` for `kind="excluded"` — never a Unicode check or dash character).
An included item may state its own glyph (`icon`, an `IconSource` from the app's icon map, A21): the icon bullet list, where each point says
what it is about; the glyph stands on the same toned disc in place of the check (`DNA-COMMON-CHECKLIST-ICON-DISC`), and an excluded item takes
no `icon` (the type refuses it). A short bullet's strong lead and the sentence after it are one `label`.
Each disc reads its tone's soft ground and soft-foreground ink (`--<tone>-soft` / `--<tone>-soft-foreground`, or `--default` / `--muted`
for `neutral`), with `accent` as the default for plan and feature lists and meaning tones (`success`, `info`, `warning`, `danger`, `neutral`)
for factual status lists. `CheckList` accepts no `children` (`NoChildren`), no `className`, no `style` and no look props; it reads
`SurfaceHostContext` (`useSurfaceHost`) and tightens its item gap automatically when seated inside a `SurfaceCard` (`data-grammar-in-surface`).
`isLoading` preserves the ready item boxes under a shimmer (`SkeletonPlaceholder`) or draws three shimmer rows when no items are present yet.

### ResizableSplitPane, Sticky Aside and Anchor Nav

- **`ResizableSplitPane`** (frame): a two- or three-column workspace split (`leading?`, primary `children`, `trailing?`) with interactive pointer-capture and keyboard-accessible vertical separators (`role="separator"`, Arrow/Shift+Arrow/Home/End keys, clamped between `minWidth` and `maxWidth`).
- **`PrimaryRailLayout` sticky aside (`isRailSticky`)**: pins the rail region at Common's sticky rail offset when laid out side by side and stacks naturally in reading order on narrow containers.
- **`TableOfContents` anchor nav (`groups`, `count`, `footer`)**: supports flat `items` or named `groups` of anchors, an optional tabular `count` per item (such as FAQ group counts), and an optional `footer` slot (such as an article share row), with scroll-spy and `aria-current="location"` across both forms. In the rail of a `main-rail` layout the default `rail` outline is responsive (0.64.112): the rail side by side, the sticky contents bar (its own box and nothing behind it: no band, no line; its position line drops a `meta` that is only the section's own number) leading the column once the layout collapses (`DNA-COMMON-TOC-COLLAPSED-BAR`, `DNA-COMMON-TOC-WIDE-RAIL`); `kind="bar"` stays for an outline that is a bar at every width.

Sources: `src/core/frame/ResizableSplitPane` with `src/common/components-split-pane.css` (resize is coalesced per
animation frame; paint and focus rings read Common tokens only), `src/core/frame/PrimaryRailLayout` (`isRailSticky` pins
`.starci-core-rail-region` at `var(--starci-core-rail-offset, var(--starci-core-band-offset))` inside the wide container
query, on a leading or a trailing rail) and `src/core/composite/TableOfContents` with
`src/common/components-lesson.css`. The responsive rail outline draws its bar and its rail once and the layout's
container query picks the form, reading `PaneHostContext` `primary-rail`: collapsed at 56rem the bar names the section
in view, the list and footer fold under it, and the collapsed column's rail region leads and sticks for the layout's whole
length.

### Markdown

`Markdown` takes a content-kind fact prop `kind`: `"note"` (the default, for console notes, comments and
inline documents on the 14px UI text step with 14px `h2`–`h4`) or `"article"` (for standalone long-form published articles,
guides and help docs, which read Grammar's reading type ramp `--grammar-type-reading-body-*`, with headings at 22, 18 and the prose size, under the page's title,
and render paragraphs with `Text role="reading.body"` so no app overrides Markdown styles with `!` utilities).

### Step sequence

`IconTile` (`step` arm) draws a round numbered tile (`1`–`99`, tabular numerals) defaulting to `item` (20px) for inline checklists and supporting the existing place ramp (`item` 20px, `row` 40px, `head` 48px) directly or via `StepHostContext`, with `tone="neutral"` or `tone="accent"` for a focal step. `StepSequence` (composite) provides `StepHostContext` (`row`) and composes `IconTile` (`step` arm) into an ordered list of numbered stages whose `relation` states the fact of how the steps connect: `ordered` (independent numbered steps), `chained` (linked stages with connectors, optional per-stage `meta` and `facts`, and optional `footerNote`), or `cycle` (a repeating cycle whose last step returns to the first with `cycleNote`). A single focal step is named by `focalStepId`. An `ordered` sequence with `orientation="vertical"` is only read: its steps stand on the ground with a hairline between them, no card; a focal or lit step keeps its box. A `chained` stage may state the hole between it and the next stage (`gap`): the hole stands between the two stages as its own item of the list, a warning mark and words on the warning soft ground with a dashed warning edge, and the last stage's `gap` is never drawn. A step may name its owner (`avatar`: `name`, optional `src` and `kind`), drawn as an `md` `Avatar` beside its number. A narrated sequence (`currentStepId`: a scroll story pinned in `ScrollStage`, a walkthrough) lights the step the reader is on (accent number and edge, `aria-current="step"`) and fades every other step to `--grammar-opacity-faded`; without it no step fades. Horizontal sequences stack automatically below 48rem with zero horizontal scroll, and `isLoading` preserves box geometry with skeleton parity. Unlike `Stepper`, `StepSequence` presents a timeless sequence rather than live run or form progress.

### BentoGrid, TierScale and MediaRow

- **`BentoGrid` + `BentoCell`** (frame, layout only): a 6-column container-responsive asymmetric grid where each `BentoCell` declares its relative prominence (`span: 2 | 3 | 4 | 6`) and optional `isFeatured` (communicated via `BentoContext`, which every cell publishes, so a nested `SurfaceCard` owns its featured edge in its own CSS section and a `CheckList` of more than three rows or a `Meter` owns its tile motion, still under reduced motion; `BentoCell` draws no card chrome).
- **`TierScale`** (composite): an ordered `<ol>` scale of ranked levels (`kind="levels"`) or cumulative stepped rungs (`kind="ladder"`), where each rung carries a marker, title, description, and semantic state (`default`, `current` with `aria-current="step"`, or `tentative` dashed edge).
- **`MediaRow`** (frame): pairs a `media` slot beside its copy (`children`) inside cards, panes or message frames, collapsing to a vertical stack below `24rem` container width.

Sources: `src/core/frame/BentoGrid` with `src/core/bentoContext.tsx` and `src/common/components-bento-scale.css`,
`src/core/composite/TierScale`, `src/core/frame/MediaRow`. In a featured tile the `CheckList` slides through its rows
once per `--grammar-loop-bento-track` (the track view is `--grammar-bento-track-view`) and a `Meter` fill rises to its
reading in the reveal time, both only under `prefers-reduced-motion: no-preference`, so the static base shows every row
and the final reading. The grid collapses to two columns on a tablet and one on a narrow container.

### Hero

`Hero` (`composite`, `NoChildren`) is the opening or closing hero of a page: optional `breadcrumbs` and `eyebrow`, a
display `title`, optional `description`, `primaryAction` and `secondaryAction`, optional `note`, and up to two named
content slots (`supporting` and `media`). It takes no `align`, `className`, or `style` look prop: when `media` is
omitted, `Hero` centres its copy column, actions, and supporting slot automatically (`data-has-media="false"`); when
`media` is present, it lays out copy beside media in a two-column split from `64rem` and stacks on narrow viewports.
`isLoading` preserves layout parity via skeleton leaves and inherits any surrounding loading region.

### Brand theme and tones

`BrandTheme` is the sanctioned runtime brand API: an optional `#RGB`/`#RRGGBB` `accent` derives every light and dark accent token (`deriveBrandAccent`), accepting only `accent`, `scope`, `mode`, and `children`. Build-time app palette overrides belong in `fe/apps/<app>/src/app/theme.css` using the closed public token contract `GRAMMAR_THEME_CONTRACT` ([theme-contract.md](theme-contract.md)) — never family-private `--starci-core-*`, `--grammar-*`, or `--offset-pop-*` variables. `ToneSlot` accepts only strict `var(--token-name)` references (`TokenVarRef`), rejecting raw colour literals with `GRAMMAR_TONE_SLOT_INVALID`. Custom tones registered in `GrammarToneRegistry` are verified in development by `assertToneDeclared` and `checkToneContrast` against WCAG AA (minimum 4.5:1, throwing `GRAMMAR_TONE_CONTRAST_LOW`). Per Principle 6 and Decision 9, `--accent` is reserved for brand roles (primary actions, accent Alert bands, and `Meter` measure fills), while meaning tones (`info`, `success`, `warning`, `danger`) stay fixed across every brand and never fall back to `--accent`.
