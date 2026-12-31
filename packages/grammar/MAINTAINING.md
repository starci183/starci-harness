# Changing the Grammar

For who changes this package.

## Who decides

The agent mends, and says so, what breaks a written rule, can be measured (contrast, overflow, a small target), or is colour with no meaning. The owner decides, from before and after at 390 in light and dark: base colour, typeface, corners, a component added or a used one removed, anything settled before, `children` for a tier that takes none, a disagreement between agents. A new check or dependency needs a yes too.

## Where a fault is mended

Find whose it is: the sample data; this page (right elsewhere); the Grammar (wrong everywhere, mend once); or a rule kept that made it wrong (mend or remove it).

In the Grammar, take the first of these that holds it: a value of the theme or the DNA, a default of the component, the model page, a type or a lint. Never one more written rule.

## Core is HeroUI

- No CSS token of HeroUI is set but the accent, and Core adds no paint of its own. HeroUI's variants are used as they are; a variant of Button or Chip says emphasis, one of a card or overlay says surface level, `secondary` on a field, Tabs or Table is the look inside a surface.
- A HeroUI component is wrapped once, keeping its parts, roles, keyboard, focus and props. Never redrawn. A departure is an override with its reason, for `check:parity`; a part the caller draws is delegated.
- One exception to HeroUI's sizes: every control stands on one height ladder, so a mixed row lines up.
- Common owns props, anatomy, spacing, sizes and behaviour, and no colour. A family changes paint, never layout. A look that needs a new renderer is a role in Common first. Offset Pop may also change arrangement, inside its own scope.

## Adding

In order: compose; a context if only the place differs; one optional prop for a fact the caller knows; a new component only for a new noun, role, required part or state machine.

- One component for one job; two that could do it become one.
- A name says its job in a layout or a UI, never a product feature.
- A value the data knows is a prop, one the place knows is a context, a developer's preference is nothing: mend the default. A prop states a fact or a behaviour, never a look (no `density`, `ground`, `emphasis`).
- At most 8 props on a leaf, 12 on a branch or composite, 10 of its own on a frame. Over that it is two components.
- Content comes as a typed field, else a named slot (at most three); `children` only on a frame.

| Tier (first that holds) | It does |
| --- | --- |
| frame | owns a region (tracks, inset, scroll, ground, overlay), adds no content |
| composite | draws a fixed anatomy from fields, holds no state of its own |
| branch | holds its own interaction state, reads no data |
| leaf | is one element or one vendor part |

Three exceptions and no fourth without the owner: `Text` holds inline `Code`, `Link` and `Kbd`; `Tooltip` through the vendor part for `disabledReason`; `DataTable` `render` per column.

A new component ships whole: folder, CSS, stories, `Use when` line, parity entry if it wraps HeroUI, a lint only where a type cannot stop it. A rename searches every spelling, everywhere.

## Look

- A component's look stands in its own CSS section only. A child that differs inside a parent paints itself from a context the parent provides; a portal resets it. The parent writes only where the child stands.
- Margins: centring a capped container, placing an absolute marker, a vendor offset. Otherwise gaps.
- A tab strip, a section heading and the body under them start on the x of the box below; only a card's inset steps in.
- A custom property of one component starts `--_` and is declared on that component's root.
- Meaning tones never follow the accent. The soft pair of a tone is derived by `tones-soft.css`, never set by a family or an app. There is no per-component theme hook; a family gives other defaults for the public tokens, never new names.
- A family's default theme reaches 4.5:1 for text and 3:1 for large text, needed edges and soft status pairs, on composed pixels in every theme and state.

## Proof

No spec, snapshot or screenshot: a change is proven by its code and stories, read in review; a `play` only drives the state its story needs. A wrong composition should fail as early as it can: compile, lint, a development throw from context, a DNA law. Nesting is read from context, never a depth prop.

A rule lives where it is checked: a DNA law (what renders), `eslint-grammar` (use in an app), the canon lints (any front end), `scripts/lint` or a `check:*` (this package). A DNA law holds only what a render can measure. Its id is `DNA-<SCOPE>-<NAME>`, and a closed id is never used again.

## Tools

- Graph change: its stories and `npm run ext:demo`, 1440 and 390, light and dark; `findOverlaps` lists overlaps.
- Spacing of a running page: `node scripts/audit-gap.mts <url>... --viewport 390x844`, then without it (1440x900), before and after. Mend the outermost box first.
