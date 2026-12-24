# core

`core` is the product and workspace grammar and looks exactly like HeroUI: a soft neutral ground, white raised surfaces, one accent. It keeps
HeroUI's paint and arrangement (`parity: strict`) and expresses itself almost entirely through the token roles,
so it is the closest grammar to the vendor and the reference the contract is checked against.

**Way in.** A screen: [think](../../ui/think.md), then the top of [layout.md](layout.md) and its one page nearest the job, then [pick.md](pick.md) (every choice, one line each) and one choice file per part.
An audit: [audit](../../ui/audit.md). The rest of this file is for whoever asks why.

Owners: values `@starci/grammar src/core/dna.ts` (`STARCI_CORE_DNA`, the family's default palette and geometry),
the default palette as HeroUI tokens `src/core/theme.css` (optional: an app sets its own), the corner steps
`src/core/styles.css`, the paint `src/core/look-*.css`, root `CoreGrammarRoot` (`src/core/index.ts`). The laws
`core` keeps beyond the common ones, with their measurements, are [contract.yaml](../contract.yaml) `mustKeep.core`
(`DNA-CORE-*`); this file says why.

## Material and why

How each thing is drawn is [look.md](look.md); whole pages are [layout.md](layout.md). This section says why.

- **One violet, as a fill.** The accent fills the commit and draws the focus ring, with white text on it. The same violet is too dark to read as text on the dark canvas and a hair too
  light on the secondary surface, so an accent tint takes its words from `--accent-soft-foreground`; `--accent-soft` is the tint that both that foreground and `muted` stay legible on.
  Navigation spends no accent at all: the current place is told by fill and ink, so the accent is left for the commit, a chosen value and a measure. Every pair the default palette
  combines clears AA in light and dark; an app that sets its own tokens owns its contrast.
- **A soft ground, white where there is something to do.** On a grey ground a surface needs no line to be seen, and white can mean "you can act here"
  ([LAYOUT-8](../../ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason)). Status hues appear only for settled facts. Dark is its own palette.
- **One edge.** The surface shadow already draws a ring, so a border beside it would be a second edge ([ui/presentation](../../ui/presentation.md#boundary) BOUNDARY-6). The bar, the sidebar,
  the page header and the page share one ground, so there is nothing for a hairline to part.
- **Radius from one token.** Every corner is a multiple of `--radius`, so one number restyles the family and the corners keep their order.
- **Calm motion.** A product is used all day: motion confirms a change and never carries the meaning.
- **HeroUI's look, said once.** The palette is HeroUI's tokens in `theme.css`; the `look-*.css` sheets only undo Common's paint where it is not HeroUI's.

## How core fills the contract

The look of a role is under the heading named here; the row adds only what is not paint.

| Role | Look | What core adds |
|---|---|---|
| Card | [Card](look.md#card) | a card that heads a section carries its label outside the material; a tile carries its name inside with its mark |
| Button | [Button](look.md#button) | the vendor's variants and press, through the tokens |
| Tabs | [Tabs and navigation](look.md#tabs-and-navigation) | one look inside a page, one for going from page to page |
| Chip | [Chip and status](look.md#chip-and-status) | the vendor's soft chip |
| Figure unit | [Type](look.md#type) | `Text unit` (0.64.79), as a figure cell's unit |
| Input, Select, CopyField | [Field](look.md#field) | HeroUI's primary and secondary field, picked by the host; option rows as List |
| Dialog, Menu | [Layers](look.md#layers) | overlays keep the grammar through the root; the menu keeps Common's arrangement: a text-sized submenu caret and the glyphs of the icon size table |
| List | [List and table](look.md#list-and-table) | vendor rows; a navigation-like list is selected by its fill, with no check; unread rows at the Common unread weight |
| Alert, EmptyState | [Notice](look.md#notice) | Common's notice; the page-level artwork is Common's `Illustration` |
| Choice, Upload | [Choice](look.md#choice) | the shape marks the chosen one, never colour alone |
| Avatar | [Marks and media](look.md#marks-and-media) | Common's initials; an agent is named by the chip after its name, no badge is drawn |
| Shell, Page header, Page | [Ground and surfaces](look.md#ground-and-surfaces) | Common's shell and frame: the band, then the body in the measure and gutter a region step below it |
| Code block | [Marks and media](look.md#marks-and-media) | Shiki tokens through the css-variables theme, from the server (`highlightCode`) or lazily in the browser (`useCodeTokens` of the markdown ext; the core imports no Shiki); a `diff` tints added rows `inserted-bg` and removed rows `deleted-bg` with a +/− gutter and the row kind in hidden words, never colour only; `tokenSpans` of `MarkdownArticle` colours both |
| Icon tile | [Marks and media](look.md#marks-and-media) | Common's identity tile, status mark (B), subject tile (C) and step tile (D): `step={n}` puts the number on the identity plate and names it `Step N`; the subject tile `activity` is one of the eight run states or rest (`TILE_ACTIVITIES`) at 48, 40 or the 20 item size ([identity-mark](../../ui/components/identity-mark.md#c-the-subject-tile-of-a-workflow)) |
| Diagram | [Data views](look.md#data-views) | the diagram frame; Mermaid is drawn in the root's `surface`, `foreground`, `border` and `muted` tokens |
| Vault | [Data views](look.md#data-views) | Common's vault parts (0.64.43); in the editor note chips take the accent soft pair, record chips the success soft pair and callouts their tone's soft colour; in the graph view notes are muted, the open note accent, records success |
| Card keyboard | [Conversation](look.md#conversation) | Common's keyboard: the vendor Button squared into cells, parted by `separator` hairlines |

## Departures

None. `core` inherits every universal rule id and claims no family evidence.

## Lint

`@starci/eslint-grammar-core` (`coreGrammarConfig`) is the core family's lint entry: [Common's lint](../common.md#lint) (`@starci/eslint-grammar-common`) with the `core` family
selected, which it extends and re-exports. Every rule is a Common-API check that holds in every grammar, so `core` has no rule of its own (its decisions are paint, owned by its
sheets and tokens); a rule that judged `core`'s own paint would live in this package, and none does today ([questions](../../harness/questions.md) 34, decided).

- Optional demo choreography extension (`@starci/grammar/core/ext/demo` + `@starci/grammar/core/ext/demo.css`, in `@layer starci-grammar-ext`): exports `DemoStage`, `DemoStageScene`, `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`, `DemoStageTiles` (a frame-driven tile field that fuses or scatters) and `DemoStageCarry` (a card carried by the pointer) for choreographed product walkthroughs without adding demo runtime or CSS to `@starci/grammar/common` or `@starci/grammar/core`.
