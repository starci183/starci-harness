# Grammars

A grammar is the visual language an app's UI is drawn in. It is code first: the `@starci/grammar` package
publishes the components, their props and anatomy, the tokens and their values. This folder holds what code
cannot say: the contract every grammar implements, why each grammar looks the way it does, and how to compose
with it. Two apps built from the same package and the same knowledge must come out the same in structure, and paint is each app's own; a structural choice they could make differently is a gap until an API, a lint rule or
one rule here removes it.

**Asked for a screen:** [ui/think.md](../ui/think.md), then the app's own grammar: the top of its layout page and the one model page nearest the job
([core](core/layout.md), [offset-pop](offset-pop/layout.md)), then its choices ([core](core/pick.md), [offset-pop](offset-pop/pick.md)), read whole, and one choice file per part. **Asked to judge one:** [ui/audit.md](../ui/audit.md).

Read by: an agent drawing or implementing UI, a grammar author, an auditor judging a render. Gates read
[contract.yaml](contract.yaml), [vendor](../vendor/README.md) data and the code, never the prose.

## Three layers

A screen on a grammar is decided in three layers. Each decision has exactly one layer, and the layers never
trade work: a gate never judges taste, a reviewer never re-measures a constraint, and the LLM never re-decides
what a gate measures.

| Layer | Who decides | What it decides | Owner | Proof |
|---|---|---|---|---|
| 1. Grammar and gates | the package, its types and lint, and the DNA gate | constraints: what holds on every render of the grammar, whatever was chosen | `@starci/grammar` code; the laws and their measures in [contract.yaml](contract.yaml) `mustKeep` | the compiler and lint refuse a wrong tree; `starci dna check` measures the rendered stories; render baselines detect change; pass or fail, no judgement ([who holds each proof](../ui/proof.md#who-holds-each-proof)) |
| 2. The choice | the LLM drawing or implementing the screen | which component, which Button look (primary, border, danger or link), which spacing step | the choices of the grammar (its `pick.md`), the Choose sections of [ui/components](../ui/components/README.md), [ui/scale](../ui/scale.md) and [ui/presentation](../ui/presentation.md) | the record names the row it took, or why it did otherwise |
| 3. Taste | a reviewer of a different model than the author | whether the whole reads well: hierarchy, balance, density, voice | [ui/proof](../ui/proof.md) scored lenses, asked by [ui/audit](../ui/audit.md) | the review verdict |

**Layer 1 is constraints, never judgement.** A DNA entry is one sentence of law plus one measurement on the DOM
(a selector, a metric, an expected value). Examples: an `md` control is 40px tall
(lint `starci-grammar/one-control-size`); a horizontal divider has inline inset 0px inside its surface; a Badge with its dot has the height of the HeroUI soft Chip of the
same size; no surface sits inside a surface
(`DNA-COMMON-NO-RAISED-SURFACE-IN-SURFACE`); a card's label row sits above its content frame; in `offset-pop` pink is never a text colour
(`DNA-OFFSET-POP-PINK-NEVER-TEXT`). A law nobody can measure is not layer 1: it is a choice rule or taste.

**Layer 2 is a choice, helped by a table.** The LLM reads the choice file or Choose table that owns the decision,
takes the row whose condition the facts meet, and names it as `<anchor>:<row>`. Examples: page tabs or
region tabs (`tabs.choose.level`); which look a command has, primary, border,
danger or link (`button.choose.variant`); a decision with its way out or peer commands
(`action-group.choose.kind`); which gap a relation takes (`space.choose.gap`); which step a control takes
(`scale.choose.step`). The grammar then renders the look the choice implies; the app never passes it. The rows
suggest: where none fits, or the reader needs another promise, choose that and write why.

**Layer 3 is taste.** Whether a correct, cited page is also good is the reviewer's verdict on the render
([ui/audit](../ui/audit.md)). What is ugly is a finding even where no rule names it.

**A rule moves down when it becomes measurable.** A choice rule whose outcome can be read off the DOM becomes a
DNA entry and its Choose row cites the id: "one primary per view" is a choice when the LLM assigns looks, and a
constraint once counted (`DNA-COMMON-ONE-ACCENT-FILL`). A taste verdict that recurs becomes a choice row or a threshold. Movement is only
downward, and each move deletes the sentence it replaces (CONTRIB-6). Every Choose row says whether it is
measured (a DNA id), measurable (a candidate) or a judgement.

## The model: one contract, composed implementations

```
HeroUI (anatomy, behaviour, a11y, default paint)                     ../vendor/
   │ wrapped once
   ▼
Common   renderers, anatomy, spacing, size ladder, the four Button looks, root and portal mechanics; no colour
   │ every grammar implements contract.yaml over Common
   ├── core        strict HeroUI parity: a default palette (theme.css), a few scoped rules
   └── offset-pop  custom parity: a default palette (theme.css) plus its own component sheets
```

- **Common is the base, not a grammar.** It supplies every renderer over HeroUI and assigns no colour, not even a
  literal fallback: the paint is the HeroUI tokens an app sets or a family's `theme.css`, and a page with neither shows
  HeroUI's own defaults.
- **A grammar is a scope, not a subclass.** It replaces only `GrammarRoot`, which stamps
  `data-grammar-family="<id>"`, and ships one stylesheet whose rules sit in its layer under that attribute. Its
  types cannot change a Common prop (`owner: @starci/grammar src/common/registry.tsx`). Grammars are siblings;
  none imports another, and Common imports none except the family switch of the intent resolver ([questions](../harness/questions.md) 33).
- **Nothing is a grammar outside its root** ([common](common.md#one-root)).
- **No default grammar.** The app names its grammar (`hfs.json` `sides.fe.grammar`); unknown fails.

The package stores Common's renderers under `src/core/<tier>/`, where the tier folder (`leaf`, `branch`, `composite`, `frame`) is the tier the renderer
belongs to and the `data-tier` it stamps; `core` here is storage, not the `core` grammar. A tier imports nothing above itself and only a
frame takes `children` (`tiers.grammar` of [hfs/slots.yaml](../hfs/slots.yaml), the machine check `FE_GRAMMAR_TIER_DIRECTION`, `starci-grammar/tier-props`).

## Files

| File | Holds | Read when |
|---|---|---|
| [core/pick.md](core/pick.md), [offset-pop/pick.md](offset-pop/pick.md) | Generated: every choice this grammar answers, one line each, with its components; each opens one file | the app's grammar only, after [ui/think](../ui/think.md) |
| [contract.md](contract.md), [contract.yaml](contract.yaml) | What every grammar provides, per role: slots, variants, sizes, states, what a grammar may change; `mustKeep`, the DNA laws with their measurements, per scope (`common`, `core`, `offset-pop`) | a role is unclear, or a grammar is written |
| [contributing.md](contributing.md) | How a component or prop enters the grammar: the question to ask, tier, naming, props budget, composition, a11y, skeleton parity, proof and review | before adding to the package |
| [common.md](common.md) | The shared layer's reasoning: context over props, spacing, one root, idioms, playbook shapes | composing any screen |
| [theme-contract.md](theme-contract.md) | The closed public theme token contract (`GRAMMAR_THEME_CONTRACT`) and the two-place override rule (`theme.css` at build time, `<BrandTheme accent>` at runtime) | theming an app or tenant brand |
| [core/look.md](core/look.md), [offset-pop/look.md](offset-pop/look.md) | What each kind of thing looks like there: ground, field, button, card, notice and the rest, under the same headings in both | the app's grammar only, with the `ui` page of the thing |
| [core](core/README.md), [offset-pop](offset-pop/README.md) | How each grammar fills the contract and why: material, departures, lint | the app's grammar only |
| [core/layout.md](core/layout.md), [offset-pop/layout.md](offset-pop/layout.md) | How each grammar lays a page out: what a place of LAYOUT-7 looks like there, its ground, width and density, and whole pages: each with its picture, a table of its regions and a link to the file to copy, in the package's `src/stories/pages/<id>` | the app's grammar only, before any page |

Terms: **DNA** is a grammar's material as code (`src/<id>/dna.ts` plus its sheet) and the laws it keeps, each a
`mustKeep` entry with its measurement; knowledge explains the values and never copies one. An **idiom** is a composition chosen at least twice; a **playbook shape** is the
composition for a business situation. Both live in [common](common.md) because they hold in every grammar.

## Who owns what

The grammar package owns everything that is the same in every app; knowledge owns the rule for choosing; the app
decides product facts and layout. A row whose last column is not "nothing" is a product fact, a rule in
[ui](../ui/README.md), or a listed gap.

| Concept | Owner | App author decides |
|---|---|---|
| Component set, props, closed values | `src/common/registry.tsx` and each props type; per role in [contract.yaml](contract.yaml) `roles` | which role the job needs ([ui/components](../ui/README.md)) |
| Anatomy, roles, keyboard, focus | HeroUI through Common's wrappers; [vendor/parity.yaml](../vendor/parity.yaml) | nothing |
| Colour | the app's HeroUI tokens on `:root`, `.light`, `.dark`; a family's optional `src/<id>/theme.css` is the default | the whole palette, in its own CSS, by HeroUI's names only; the mode is its class on `html` |
| Radius, shadow, motion | `src/<id>/dna.ts` and `src/<id>/styles.css`, shaped by contract `tokens` and `dna`; type, corner and stroke ramps in `src/common/ramps.css` | nothing |
| Spacing scale and rhythm | `src/common/spacing.ts`; the defaults of every composition hold the proximity law (children closer than the container's siblings) | which relationship a gap expresses ([ui/presentation](../ui/presentation.md) G6), under lint `gap-proximity` |
| Field rhythm (label 8, help 4, field to field 24) | the form CSS of Common, `Form`, `Grid kind="form"`, `Fieldset` | nothing: the `label` prop, never a hand-made label (lint `field-label`) |
| A list of rows, inside a surface or on the canvas | `Section kind="list"` draws the flat rows (BOUNDARY-7) | `Section kind="list"`, never a card (lint `card-is-object`) and never blocks divided by `Divider` (lint `surface-in-surface`) |
| Control heights | Common tokens `--grammar-control-height-*`, contract `sizes` | nothing; `lg` only for the call to action of a landing hero ([ui/scale](../ui/scale.md)) |
| Hit area | the drawn control; a part drawn smaller gets its room from Common ([contract](contract.md#the-shared-scale)) | nothing |
| Corners | contract `tokens.corner` roles, values from the grammar's base radius | the corner role of an app-owned box ([ui/presentation](../ui/presentation.md)) |
| Button variant | contract `buttonVariant`; `BUTTON_VENDOR_VARIANT` in `src/core/leaf/Button/index.tsx` | `variant`: primary, border (default), danger or link |
| Placement, bar control size | the composing Grammar component | nothing |
| Field, Tabs and Select look | the surface they stand on, read from context | nothing |
| Surface nesting | none: a surface never stands inside another, refused by the types, lint and a development throw | nothing |
| Root, overlay portal, toast region | `GrammarRoot`, `src/core/overlayScope.tsx`, `Toaster` | mount one root and one `Toaster` (placement: gap G-11) |
| Glyph set and sizes | Grammar `Icon`, DNA arrangement; grammar lint | which meaning to show (gap G-16) |
| Type roles | `Text` and `Heading` sizes and weights (`md` and `sm` 14, `xs` 12, `isStrong` 500, titles 600; page title 18 and figure value 20 as display sizes; card title 14), one size per role | the rank by job ([ui/presentation](../ui/presentation.md) FONT-7), one size per line (lint `same-line-size`), no heading in a cell (lint `table-cell-type`); weight is never the app's |
| Composition for a business shape | [common](common.md#playbook-shapes) | product facts, copy and region order from the spec |
| Checks on app code | `@starci/eslint-grammar-common` (Grammar API, every grammar), `@starci/eslint-grammar-<id>` (the grammar's entry; its own paint checks if it ever has any) and `@starci/eslint-canon-fe` (universal) | nothing |

## Theming

An app sets HeroUI's tokens in its own CSS and every part of the grammar follows it. It writes no grammar-private
name and may set nothing and take a family's default. Choice `theme.choose.owner`: who sets a value.

| Row | Value | Owner | Where |
|---|---|---|---|
| palette | every colour role of the contract `tokens.colour`, light and dark | the app, else the family's default | `:root`, `.light`, `.dark` in the app's CSS, else `@starci/grammar/<family>/theme.css` (optional, first layer) |
| mode | light or dark | the app | `.dark` on `html`; `GrammarRoot` sets none |
| status pair | `x`, `x-foreground` of each tone; its soft pair `x-soft`, `x-soft-foreground`, `x-soft-hover` | the tone: the app, else the family; the soft pair: Common, never an app or a family | the soft pair is derived from `x` by `src/common/tones-soft.css` (a solid ground at the tone's lightest stop, words at its darkest readable stop, neutral from its own ramp, mirrored in dark, declared `!important` so an app's own soft lines never decide it); read by name (`tone.choose.pair` in [presentation](../ui/presentation.md#type)) |
| radius | `--radius` (the one corner knob) | the app, else the family | the six corner roles of Common (`--grammar-radius-*`, and HeroUI's `--field-radius` as the surface role) derive from it by `calc`; an app sets no other corner |
| type family | `--font-sans`, `--font-mono` | the app; how it loads the face: [PROJECT-BRAND-5](../project/brand.md#project-brand-5-one-module-loads-the-typeface-body-carries-it-and-the-app-serves-it) | sizes, weights and tracking are Common's ramp (`src/common/ramps.css`) |
| motion, opacity, scrollbar | `--disabled-opacity`, `--tooltip-delay`, `--skeleton-animation`, `--scrollbar*` | the app, else HeroUI's | honoured by the grammar; durations are a Common token |
| spacing, control height, target, rhythm | `--grammar-*` | Common | never an app's and never a family's |
| avatar initials | the seed palette | the grammar | identity art, not a theming violation |

No gate judges an app's colours; a family's defaults are drawn by the package's own stories and read in review ([proof](../ui/proof.md) GRAMMAR-NO-TESTS).

## Reading order for an author

1. Resolve the grammar from the app; verify the installed `@starci/grammar` version and exports.
2. [ui/think](../ui/think.md), the top of the grammar's `layout.md` and one model page, its `pick.md`, then one choice file per part.
3. [contract](contract.md) when a role is unclear; [common](common.md) for root mechanics, idioms and shapes.
4. The grammar's `look.md`; open `dna.ts` only when a value is the question (brand, contrast).
5. [vendor/heroui](../vendor/heroui.md) only when writing a Grammar wrapper or when a vendor variant's meaning
   is the question.
6. Compose; lint with the canon and the grammar lint. Never re-derive what lint enforces.

## Where feedback lands

Feedback is fixed at its root and never accumulates ([contexts/README.md](../README.md#feedback-is-fixed-at-its-root)).
Here it lands as an API that removes the choice (grammar package), a stricter row in the Choose table that owns the
decision, or a stricter sentence in the one section that owns the concept: the contract role, the common section or the
grammar's role row. It is never a case note appended beside a rule.

## Grammar lint

The Grammar package lints its own source with `packages/grammar/scripts/lint` (`npm run lint`, in `npm test`): ESLint over the components and Stylelint over the stylesheets.

| Rule | Id | Refuses |
|---|---|---|
| `starci-grammar/no-literal-look` | R363 | A colour, length, utility class or numeric style value written in a component. |
| `starci-grammar/tier-props` | R26 | `children` or `className` against the tier. |
| `starci/no-grammar-private-token` | R61 (audit R364) | In an app stylesheet, reading or writing `--grammar-*`, `--starci-core-*` or `--offset-pop-*`. |

The stamp of `data-tier` against the folder is R26 / `FE_GRAMMAR_TIER_STAMP` (R365), a machine check.
