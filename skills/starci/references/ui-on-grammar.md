# UI on a grammar

A front end is drawn in its grammar: the `@starci/grammar` package owns every component, prop, token and
value. The app owns only product facts (copy, routes, data) and the layout of boundaries it owns. This holds
for a `draw` contract (the screen's direction), an `audit` contract and any `code` contract that touches the front end.

## Step 0: the canvas page is approved

Before a `draw` contract, an `audit` contract or any `code` contract changes what a screen shows, the app's `.starcistacks/canvas` page for that screen is drawn
(`design.json` page `drafted`; no owner approval is awaited, owner decision 2026-11-25), by `/claude-design`. Code follows the drawn frames, then the gallery is shot
and the page moves `built` to `matches`. [PROJECT-GALLERY-7](../../../contexts/project/gallery.md#project-gallery-7-a-ui-change-goes-board-first-then-code-then-the-gallery-then-one-review) owns the order. A contract with no page to draw from stops and asks for the drawing; it never codes first.

## Step 1: place every region, then write

First which component answers each part: `starci contexts pick "<the request, in the words it was asked in>"` ([contexts/ui/pick](../../../contexts/ui/pick/index.yaml)) gives, for the app's
Grammar family, the component, how to use it and what is wrongly taken in its place. It suggests; another choice needs only its reason.

Before any code of a page, follow the procedure of [LAYOUT-7](../../../contexts/ui/composition.md#layout-7-show-the-decision-fold-the-rest): list every region and action the page has,
give each its place with the reason in the page's `gallery/shapes/pages/<Name>/shape.yaml` (`schema: 2`), and account for everything the old page could do. Then copy the page of
the layout page of the app's grammar ([core](../../../contexts/grammars/core/layout.md), [offset-pop](../../../contexts/grammars/offset-pop/layout.md)) that has the same job. Neither everything on one page nor everything in accordions: a different job is a different tab or page,
and what is wrong or waiting on the reader stands open at the top. Then its ground ([LAYOUT-8](../../../contexts/ui/composition.md#layout-8-words-stand-on-the-ground-a-surface-has-a-reason)): words on the page, a surface only round what is pressed or is an object. A brief for a page names its `screen.yaml`; a builder with no placed list writes it first.

## Resolve the grammar

Read the app's `hfs.json` `sides.fe.grammar`; there is no default grammar, and an unknown one stops you.
Check the installed `@starci/grammar` version and its exports before you name a component or prop. A
capability the package lacks is a gap to record (`COMMON_CAPABILITY_MISSING`), never an API to invent.

## Read in this order

0. The app's `.starcistacks/brand/` first, before any design or image brief ([PROJECT-BRAND-3](../../../contexts/project/brand.md#project-brand-3-a-design-or-image-brief-reads-the-brand-folder-first)).
1. `contexts/README.md` at the runtime root, when it exists, for the map of the knowledge tree.
2. `contexts/ui` for what and why, true in every grammar: [README.md](../../../contexts/ui/README.md) and
   [composition.md](../../../contexts/ui/composition.md) before any DOM, [components/](../../../contexts/ui/components/README.md)`<role>.md`
   for each role the page uses, [scale.md](../../../contexts/ui/scale.md) for every size step and
   [presentation.md](../../../contexts/ui/presentation.md) for gaps, type rank and room on app boundaries.
3. Then ONLY your app's own `contexts/grammars/<family>/` for how it is drawn, never the other family's: README, look, layout
   ([core](../../../contexts/grammars/core/README.md) or [offset-pop](../../../contexts/grammars/offset-pop/README.md)).
4. [contract.md](../../../contexts/grammars/contract.md) and [common.md](../../../contexts/grammars/common.md) when a role or a shared
   mechanic is still unclear.

An auditor reads [proof.md](../../../contexts/ui/proof.md) and its thresholds instead. Product records
(brand direction, accepted archetypes, acceptance assertions) live in the app's `.starciwork/`.

## The app writes layout only

- Set gap, inset, measure and overflow between components on boundaries the app owns, on the grammar's
  spacing scale.
- Pick `Text` and `Heading` rank and tone by information rank, and a component's closed props.
- Never write a colour, a px length or an arbitrary value; never paint, pad or retype inside a grammar
  component; never reach into one with a selector or a passed class; never rebuild what a component owns.
- Glyphs go through the grammar's `Icon`; the app picks the meaning, never the glyph set or size.

## Lint proves it

The app's ESLint config carries `@starci/eslint-canon-fe` and the grammar's `@starci/eslint-grammar-<id>`;
the knowledge cites their rule ids (`starci-fe/*`, `starci-grammar/*`). Run the scoped check; a finding is
fixed in the code, never suppressed or excepted:

```text
starci check run
starci check loosening
```

In a contract this is the `check-run-green` preset, which the `code` label carries by default. Taste
and UX are the owner's review after the checks, never a contract check.

## The end of a UI lane

shoot every shape (`gallery-shooter --shapes`, 1440 and 390) → `starci shape review <kind>s/<Name> --builder <model> --reviewer <model>` → a reviewer subagent (not the builder) reads the brief, opens every picture and fills `findings`, each naming the law or the component it breaks → the builder settles each (`fixed`, or `kept` with why) and shoots again → the next round, until none is open (at most four). Every shape is reviewed ([PROJECT-GALLERY-12](../../../contexts/project/gallery.md#project-gallery-12-every-shape-is-reviewed-on-its-picture-by-someone-who-did-not-build-it)); it reminds and never blocks. A gallery that still has screens: shoot (1440 and 390) → `starci audit run <area>/<screen> --builder <agent>` → an auditor subagent (not the builder) fills the round of seven lenses in `screen.yaml` → fix → shoot → `starci audit run` again until round 2 or later has no open lens (at most 4 rounds, then the owner) → sync the canvas → land. The screen is described by `screen.yaml` alone.
