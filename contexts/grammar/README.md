# Grammars

A grammar is the visual language an app's UI is drawn in. It is code first: the `@starci/grammar` package
publishes the components, their props and anatomy, the tokens and their values. This folder holds what code
cannot say: the contract every grammar implements, why each grammar looks the way it does, and how to compose
with it. Who decides what on a screen (the machine, the choice, taste) is
[contexts/README.md](../README.md#three-layers-decide-an-interface). Two apps built from the same package and the same knowledge must come out the same in structure, and paint is each app's own; a structural choice they could make differently is a gap until an API, a lint rule or
one rule here removes it.

Read by: an agent drawing or implementing UI, a grammar author, an auditor judging a render. Gates read
[contract.yaml](contract.yaml), [HeroUI data](wrappers.yaml) and the code, never the prose.

## The model: one contract, composed implementations

```
HeroUI (anatomy, behaviour, a11y, default paint)                     ../vendor/
   │ wrapped once
   ▼
Common   renderers, anatomy, spacing, size ladder, the three Button looks, root and portal mechanics; no colour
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
  none imports another, and Common imports none except the family switch of the intent resolver.
- **Nothing is a grammar outside its root** ([common](common.md#one-root)).
- **No default grammar.** The app names its grammar (`hfs.json` `sides.fe.grammar`); unknown fails.

The package stores Common's renderers under `src/core/<tier>/`, where the tier folder (`leaf`, `branch`, `composite`, `frame`) is the tier the renderer
belongs to and the `data-tier` it stamps; `core` here is storage, not the `core` grammar. A tier imports nothing above itself and only a
frame takes `children` (`tiers.grammar` of [hfs/slots.yaml](../hfs/slots.yaml), the machine check `FE_GRAMMAR_TIER_DIRECTION`, `starci-grammar/tier-props`).

## Files

| File | Holds | Read when |
|---|---|---|
| [contract.md](contract.md), [contract.yaml](contract.yaml) | What every grammar provides, per role: slots, variants, sizes, states, what a grammar may change; `mustKeep`, the DNA laws with their measurements, per scope (`common`, `core`, `offset-pop`) | always, before the grammar file |
| [contributing.md](contributing.md) | How a component or prop enters the grammar: the question to ask, tier, naming, props budget, composition, a11y, skeleton parity, proof and review | before adding to the package |
| [common.md](common.md) | The shared layer's reasoning: context over props, spacing, one root, idioms, playbook shapes | composing any screen |
| [theme-contract.md](theme-contract.md) | The closed public theme token contract (`GRAMMAR_THEME_CONTRACT`) and the two-place override rule (`theme.css` at build time, `<BrandTheme accent>` at runtime) | theming an app or tenant brand |
| [core/look.md](core/look.md), [offset-pop/look.md](offset-pop/look.md) | What each kind of thing looks like there: ground, field, button, card, notice and the rest, under the same headings in both | the app's grammar only, with the `ui` page of the thing |
| [core](core/README.md), [offset-pop](offset-pop/README.md) | How each grammar fills the contract and why: material, departures, lint | the app's grammar only |
| [core/layout.md](core/layout.md), [offset-pop/layout.md](offset-pop/layout.md) | How each grammar lays a page out: what a place of LAYOUT-7 looks like there, its ground, width and density, and whole pages to copy, printed from the package's `src/stories/pages/<id>` | the app's grammar only, before any page |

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
| Anatomy, roles, keyboard, focus | HeroUI through Common's wrappers; [heroui.md](heroui.md) | nothing |
| Colour | the app's HeroUI tokens on `:root`, `.light`, `.dark`; a family's optional `src/<id>/theme.css` is the default | the whole palette, in its own CSS, by HeroUI's names only; the mode is its class on `html` |
| Radius, shadow, motion | `src/<id>/dna.ts` and `src/<id>/styles.css`, shaped by contract `tokens` and `dna`; type, corner and stroke ramps in `src/common/ramps.css` | nothing |
| Spacing scale and rhythm | `src/common/spacing.ts`; the defaults of every composition hold the proximity law (children closer than the container's siblings) | which relationship a gap expresses ([ui/presentation](../ui/presentation.md) G6), under lint `gap-proximity` |
| Field rhythm (label 8, help 4, field to field 24) | the form CSS of Common, `Form`, `Grid kind="form"`, `Fieldset` | nothing: the `label` prop, never a hand-made label (lint `field-label`) |
| A list of rows, inside a surface or on the canvas | `Section kind="list"` draws the flat rows (BOUNDARY-7) | `Section kind="list"`, never a card (lint `card-is-object`) and never blocks divided by `Divider` (lint `surface-in-surface`) |
| Control heights | Common tokens `--grammar-control-height-*`, contract `sizes` | `sm` or `lg` by [ui/scale](../ui/scale.md) (gap G-6); `control` never |
| Hit area and target floor | Common tokens `--grammar-target-*`, contract `sizes.target` | nothing |
| Corners | contract `tokens.corner` roles, values from the grammar's base radius | the corner role of an app-owned box ([ui/presentation](../ui/presentation.md)) |
| Button variant | contract `buttonVariant`; `BUTTON_VENDOR_VARIANT` in `src/core/leaf/Button/index.tsx` | `variant`: primary, border (default) or danger |
| Placement, bar control size | the composing Grammar component | nothing |
| Field, Tabs and Select look | the surface they stand on, read from context | nothing |
| Surface nesting | none: a surface never stands inside another, refused by the types, lint and a development throw | nothing |
| Root, overlay portal, toast region | `GrammarRoot`, `src/core/overlayScope.tsx`, `Toaster` | mount one root and one `Toaster` (placement: gap G-11) |
| Glyph set and sizes | Grammar `Icon`, DNA arrangement; grammar lint | which meaning to show (gap G-16) |
| Type roles | `Text` and `Heading` sizes and weights (`md` and `sm` 14, `xs` 12, `isStrong` 500, titles 600; page title 18 and figure value 20 as display sizes; card title 14), one size per role | the rank by job ([ui/presentation](../ui/presentation.md) FONT-7), one size per line (lint `same-line-size`), no heading in a cell (lint `table-cell-type`); weight is never the app's |
| Composition for a business shape | [common](common.md#playbook-shapes) | product facts, copy and region order from the spec |
| Checks on app code | `@starci/eslint-grammar-common` (Grammar API, every grammar), `@starci/eslint-grammar-<id>` (the grammar's entry; its own paint checks if it ever has any) and `@starci/eslint-canon-fe` (universal) | nothing |

## Reading order for an author

1. Resolve the grammar from the app; verify the installed `@starci/grammar` version and exports.
2. [ui](../ui/README.md) for the job's meaning: hierarchy, which role, state.
3. [contract](contract.md) for what the role is; [common](common.md) for root mechanics, idioms and shapes.
4. The grammar file; open `dna.ts` only when a value is the question (brand, contrast).
5. [heroui](heroui.md) only when writing a Grammar wrapper or when a vendor variant's meaning
   is the question.
6. Compose; lint with the canon and the grammar lint. Never re-derive what lint enforces.

## Grammar lint

The Grammar package lints its own source with `packages/grammar/scripts/lint` (`npm run lint`, in `npm test`): ESLint over the components and Stylelint over the stylesheets.

| Rule | Id | Refuses |
|---|---|---|
| `starci-grammar/no-literal-look` | R363 | A colour, length, utility class or numeric style value written in a component. |
| `starci-grammar/tier-props` | R26 | `children` or `className` against the tier. |
| `starci/no-grammar-private-token` | R61 (audit R364) | In an app stylesheet, reading or writing `--grammar-*`, `--starci-core-*` or `--offset-pop-*`. |

The stamp of `data-tier` against the folder is R26 / `FE_GRAMMAR_TIER_STAMP` (R365), a machine check.
