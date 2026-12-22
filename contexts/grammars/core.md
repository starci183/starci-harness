# core

`core` is the product and workspace grammar and looks exactly like HeroUI: a soft neutral ground, white raised surfaces, one accent. It keeps
HeroUI's paint and arrangement (`parity: strict`) and expresses itself almost entirely through the token roles,
so it is the closest grammar to the vendor and the reference the contract is checked against.

Owners: values `@starci/grammar src/core/dna.ts` (`STARCI_CORE_DNA`, the family's default palette and geometry),
the default palette as HeroUI tokens `src/core/theme.css` (optional: an app sets its own), the few
scoped rules `src/core/styles.css`, root `CoreGrammarRoot` (`src/core/index.ts`). The laws
`core` keeps beyond the common ones, with their measurements, are [contract.yaml](contract.yaml) `mustKeep.core`
(`DNA-CORE-*`); this file says why.

## Material and why

- **One violet, as a fill.** The accent fills the commit and draws the focus ring, with white text on it. The
  same violet is too dark to read as text on the dark canvas and a hair too light on the secondary surface, so
  every place Common paints the accent as text (the current tab, the section eyebrow, the soft accent
  pairing) reads `--accent-soft-foreground` instead; a text Link is the exception, the exact brand `--accent` underlined. `--accent-soft` is the selected tint that both that foreground and
  `muted` stay legible on. Every pair the default palette combines clears AA in light and dark; an app that sets its
  own tokens owns its contrast.
- **A soft ground, white where there is something to do.** The page is a light neutral grey (`--background`); words, facts and a list that is only read stand on it, and what the
  reader presses, changes or picks stands on it in white (`--surface`), [LAYOUT-8](../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason). Status hues appear
  only for settled facts. Dark is its own palette, its surface lighter than its ground.
- **One edge.** A surface has HeroUI's `--surface-shadow`, a 1px ring and a small drop, instead of a border ([ui/presentation](../ui/presentation.md#boundary) BOUNDARY-6). No hairline
  stands between the bar, the sidebar, the page header and the page: they share the ground. Captions and titles stay outside the card.
- **Radius from one token.** `--radius` is the control radius, so fields and tooltips take it and the Button
  corner (three times it) exceeds half of every height: Buttons are pills, and a Button skeleton is a pill too.
  Surfaces take the larger surface radius. A Button drawn with the control corner is a defect.
- **Calm motion.** One short duration with a decelerating curve; no meaning rides on motion.
- **Almost no component CSS.** The palette is HeroUI's tokens in `theme.css`, and the sheet keeps a scoped rule for a
  card region the family treats on its own. A card keeps the name where its kind puts it.

## How core fills the contract

| Role | core |
|---|---|
| Card | White material with `--surface-shadow` (BOUNDARY-6); surface radius; a card that heads a section carries its label outside the material, above it; a tile carries its name inside with its mark; the `actions` hairline runs full-bleed |
| Button | Vendor variants through the tokens: commit is the violet fill with white text, alternative the neutral `--fill` with the foreground text; pill corner; vendor press; a disabled button keeps its variant's paint and dims to `--disabled-opacity`, as HeroUI's does (a dimmed primary is not an accent wash) |
| Tabs | A segmented track on `--fill`, the current one a white pill; in the second layer of `TopBar` the underline in ink on one full-width line (page to page) |
| Chip | Badge as the vendor soft chip: its words in the soft foreground on the tone tint, never a dot before them; a dot stands alone only (`StatusDot`) |
| Figure unit | `Text unit` (0.64.79): the unit after a `figure` value in the `--muted` ink at the body step, on the value's line, as a figure cell's unit |
| Input | The primary field on the ground (white, `--field-shadow`), the secondary one inside a white host (`--fill`, no shadow); `--grammar-radius-field` |
| Select | As Input; selection indicator at the end; option rows as List |
| CopyField | As Input; the copy action a muted in-field glyph at the end, the success foreground while copied, danger when the copy failed |
| Dialog | Surface material with the soft shadow; vendor backdrop; overlays keep the grammar through the root |
| Menu | Selection mark at the start (submenu mark at the end), 20px glyphs beside the words, a text-sized submenu caret (the icon size table), separators between sections (Common arrangement) |
| List | A white surface as tall as its rows when a row can be pressed, else flat on the ground; vendor rows; selection as a fill without a check where the list is navigation-like; unread rows at the Common unread weight |
| Alert | No tinted ground: in the open the white raised card, on a card no box at all, inside an overlay a `--default` grey box. The title is ink, the words muted, only the glyph keeps the tone; buttons are grey on white and white on the grey box, the way out of a negative alert stays filled; toasts keep the vendor surface |
| Choice | `RadioGroup` draws no dot but in the bare list: sentences are separate cards (2px ink edge and a check, a locked one states its reason), pictures and amounts are tiles with the ink edge, colours are swatches with an ink ring, two or three short words are the Tabs segmented track |
| Upload | The one-image frame and the wide `Dropzone` are a quiet field with a 2px dashed edge; drag over is a solid ink edge on `--default`; a file row is bare, an extension badge, an ink bar |
| EmptyState | Common's notice on the region's surface; the page-level artwork is Common's `Illustration` |
| Avatar | Common initials coloured by seed; members ringed in the surface colour; the agent badge hidden below the `sm` step |
| Shell | Common shell on the ground itself, no separator; the main pane of a workspace is the raised surface |
| Page header | On the ground, no band and no hairline; its tabs are the segmented track |
| Page | Common's frame: the core band, the body in the measure and gutter a region step below it |
| Code block | The lesson `CodeBlock` on the code palette (`--grammar-code-*`, never the brand): Shiki tokens through the css-variables theme, from the server (`highlightCode`) or lazily in the browser (`useCodeTokens` of the markdown ext; the core imports no Shiki); a `diff` tints added rows `inserted-bg` and removed rows `deleted-bg` with a +/− gutter and the row kind in hidden words, never colour only; `tokenSpans` of `MarkdownArticle` colours both |
| Icon tile | Identity tile, status mark (B), subject tile (C) and step tile (D): `step={n}` puts the number (tabular, glyph-sized) on the identity plate and tone, named `Step N`; a step list wears accent for the current step, neutral for a pending one, the done status mark for a finished one; the subject tile `activity` is one of the eight run states or rest (`TILE_ACTIVITIES`: running blue and still (its status beside it turns), needsYou amber pulsing, ask pink, pending, done, error, expired dimmed, stopped, idle) at 48, 40 or the 20 item size |
| Diagram | The diagram frame (`separator` edge, surface radius, `surface` fill); Mermaid drawn in the root's `surface`, `foreground`, `border` and `muted` tokens |
| Vault | Common's vault parts (0.64.43) on the ground: panes split by the `separator` hairline, the ribbon and the head row on `surface-secondary`, glyph buttons square at the control radius, the current place, tab, row and side tab on the accent soft pair, the current tab underlined in the accent; the editor's note chips on the accent soft pair and record chips on the success soft pair (weight 400), callouts on their tone's soft colour; the graph view's notes muted, the open note accent, records success |
| Card keyboard | Common's keyboard: the vendor Button looks squared into cells (no radius, no outline), seams the 1px `separator` hairline, the reply keyboard on the `surface` with the 1px `border` edge and the bubble's radius at its bottom corners |

## Departures

None. `core` inherits every universal rule id and claims no family evidence.

A field has HeroUI's two looks, and the ground picks which, never the app: on the page's grey ground it is the **primary** field (white, the 1px ring and the small
drop of `--field-shadow`), a filter `Select` and a search included; inside a card, a dialog or another white host it is the **secondary** field (the `--fill` ground, no shadow).

## Lint

`@starci/eslint-grammar-core` (`coreGrammarConfig`) is the core family's lint entry: [Common's lint](common.md#lint) (`@starci/eslint-grammar-common`) with the `core` family
selected, which it extends and re-exports. Every rule is a Common-API check that holds in every grammar, so `core` has no rule of its own (its decisions are paint, owned by its
sheets and tokens); a rule that judged `core`'s own paint would live in this package, and none does today ([questions](../harness/questions.md) 34, decided).

- Optional demo choreography extension (`@starci/grammar/core/ext/demo` + `@starci/grammar/core/ext/demo.css`, in `@layer starci-grammar-ext`): exports `DemoStage`, `DemoStageScene`, `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`, `DemoStageTiles` (a frame-driven tile field that fuses or scatters) and `DemoStageCarry` (a card carried by the pointer) for choreographed product walkthroughs without adding demo runtime or CSS to `@starci/grammar/common` or `@starci/grammar/core`.
