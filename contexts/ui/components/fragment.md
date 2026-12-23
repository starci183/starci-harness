# Fragment

Contract: [Fragment](../../grammars/contract.md#fragment); the law, the stylesheet and its pattern are Common's: [common](../../grammars/common.md#fragment). Vendor: none (a Common region).

## Job
Give the app and its fans the Grammar's ONE sanctioned escape hatch, a place where anything goes: the app's own plain elements and
CSS (layout, paint, radius, arbitrary values, absolutely positioned art), any markup, any class name and any library (a graph
editor, an animation library; a chart is NOT such a case: [charts](charts.md)) when no grammar component fits. The Grammar draws nothing inside it and its
lint reports nothing inside it. It is a last resort: the rest of the page stays on the grammar, and every use is listed for audit.

`Fragment` renders NO wrapper element, only its children, like React's `Fragment`: there is no `as`, no `className` and no
DOM stamp. `reason` is required and serves the lint and the inventory.

## The app's own plain region
A region of the app's own plain elements and CSS (a sign-in brand art composed of absolutely positioned pieces) is the app's own
div inside the region, and that div is the box:

```tsx
<Fragment reason="sign-in brand art">
  <div className="signin-art">...</div>
</Fragment>
```

Fragment adds no box, so a region that must fill its host gives its own div the fill (`inline-size: 100%; block-size: 100%` in its
class, or Tailwind `size-full`); a CSS selector targets the app's own class, and the app's own CSS lives in a Fragment stylesheet ([below](#the-fragments-own-css)), never in `globals.css`.

## The Fragment's own CSS
The stylesheet law is stated once in [common](../../grammars/common.md#the-fragment-stylesheet); this is its working summary. A Fragment region may have custom CSS, and that CSS never goes into `globals.css` (which keeps tokens only). It lives in a **Fragment stylesheet**,
a file named `<kebab-name>.fragment.css` inside an app's or package's `src/` tree:

- **Per block:** `site-hero.fragment.css` sits next to the block's TSX and is imported (`import "./site-hero.fragment.css"`) only by a module that
  renders a Grammar `Fragment` (recognised as `fragment-has-reason` does: the `Fragment` export of `@starci/grammar`, or its alias). Its classes
  are used inside that region.
- **App-wide:** `src/app/site.fragment.css`, beside `globals.css`, holds what several regions share (the `site-*` animations and keyframes). It is imported
  by the root-segment layout (`src/app/layout.tsx`, or `src/app/[locale]/layout.tsx` of a localized app) next to `globals.css`, or by a module that
  renders a Grammar `Fragment`. Next loads a stylesheet imported by the layout once for every route, and one imported by a component only with that
  component, so the shared sheet goes to the layout and a block's sheet goes with its block.
- **Prefix = the file's kebab name.** In `site-hero.fragment.css` every top-level selector starts with a class named `.site-hero`, or `.site-hero-...`
  or `.site-hero_...`; every `@keyframes`, `@property` and custom property it defines starts with `site-hero`. In `site.fragment.css` that is `site`
  (`.site-float`, `@keyframes site-float`, `--site-glow`). An `@layer` wrapper is allowed; its rules carry the prefix too.
- **Refused:** `:root`, `html`, `body`, a bare element or an id first, any Grammar stamp (`[data-grammar-*]`, `[data-starci-*]`, `[data-slot]`) and any Grammar-owned class
  (`.starci-*`, `.grammar-*`, a family's own prefix) anywhere in a selector, descendants included (`.site-demo .starci-core-page-fill` is refused: region CSS never restyles a
  Grammar component), and any unprefixed name. There is no allowlist.
- **Look rules off** (`token-only`, `raw-brand-value`, `no-class-selector`, `spacing-scale`, `radius-role`, `breakpoint-scale`, `no-apply-raw`): raw `px`, hex
  and arbitrary values are the app's. **Integrity rules stay on** (`no-important`, `no-inline-lint-config`, `no-token-redefinition`,
  `no-grammar-private-token`, `source-resolves`, `no-css-module`): a Fragment stylesheet writes or reads no Grammar token, private or published.
- **Enforced by** `starci-grammar/fragment-css-import` (who imports), stylelint `starci/fragment-scope` (what is inside) and HFS R446, which lets `*.fragment.css` through as no second global sheet.

A constant of the same file that carries class names (`const PAINT = "..."`, not exported) and is read only inside a Fragment region counts as inside it,
like an import used only there.

## Choose

Choice `fragment.choose.region`: whether a region is written by hand.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| grammar | a grammar component or composition expresses the region | that component, never `Fragment` | judgement |
| fragment | the region needs the app's own plain elements and CSS, a library the Grammar does not ship (an animation library such as `motion`), or markup and classes the Grammar does not allow | `Fragment` with a `reason` that names why nothing fits, around that region only | judgement; lint `starci-grammar/fragment-has-reason` |

Wrap the one region, not the page. A graph is never a Fragment: a graph (a run's flow, a data ERD, a knowledge map) is no Fragment: it is the core's graph ext,
`@starci/grammar/core/ext/graph` ([graph](graph.md)), drawn in the Grammar's tokens; long authored markdown is the markdown ext
([markdown](markdown.md)).

## Variants
None. The only props are `reason` (required string) and `children`.

## Size and states
None: it renders no element of its own, so it has no size, paint, inset, radius or state.

## Name clash with React's Fragment
A file that needs React's `Fragment` as well imports the Grammar's one under an alias:

```tsx
import { Fragment } from "react"
import { Fragment as GrammarFragment } from "@starci/grammar"
```

The lint follows the local alias. A region is recognised only when the element is the `Fragment` export of `@starci/grammar`
(`Fragment`, an alias such as `GrammarFragment`, or `<G.Fragment>` of a Grammar namespace import). React's `Fragment` and `<>`
open no region, and neither does an app component that is merely named `Fragment`.

## Owner split
- **Grammar owns:** the component itself: children in, children out, the required `reason`. Nothing else.
- **Knowledge decides:** grammar vs fragment (the table above); that it is a last resort.
- **App author decides:** the region, its markup, CSS and libraries, and the reason in a few words.

## What lint does inside and outside
- **Inside the subtree of a `Fragment`** (its `reason` attribute and everything it renders) no Grammar rule and no canon front-end
  rule that judges markup, look or libraries reports anything: `@starci/eslint-grammar-common` rules (so in every grammar), and the canon
  `starci-fe` laws of the look (`class-names`, `tokens`, `spacing`, `type-scale`, `surface-rules`, `native-controls`, `fe-stack`, ...).
- **Imports.** An import whose every use is inside a `Fragment` is not judged (`import { ReactFlow } from "@xyflow/react"`, a HeroUI
  primitive, a library the fe-stack forbids). A same-file component that is not exported and that only a `Fragment` renders (a plain function, an arrow or a `memo` / `forwardRef` wrapper) counts as inside,
  so a canvas written as `const Canvas = () => ...` and rendered as `<GrammarFragment reason="..."><Canvas /></GrammarFragment>` may call the
  library's hooks. A use outside the region, an unused import, a side-effect import and an exported helper keep the import judged.
- **Outside a `Fragment`** every rule stays as it was. The repository's own integrity laws (inline lint directives, comments, type
  safety, translation, transport, project graph) are never switched off by any region.

## Rules
- `starci-grammar/fragment-has-reason`: the `reason` is a non-empty string literal.
- `starci-grammar/fragment-css-import`: a `*.fragment.css` file is imported only by a module that renders a Grammar `Fragment`, or by the root-segment layout for a sheet of `src/app/`.
- `starci/fragment-scope` (stylelint): the prefix and no-global law of a Fragment stylesheet.
- `starci-grammar/fragment-only-library` (like the two above, a rule of `@starci/eslint-grammar-common`): `motion`, `motion/react`, `framer-motion`, `@xyflow/react`, `reactflow` and `@reactflow/*` are imported only
  for use inside a `Fragment` (a type-only import is free). An app has no reason to import the graph toolkits any more: the core's graph
  ext draws its graphs. The Grammar imports an animation library nowhere, and a graph or markdown library only inside its own core ext
  (`starci-grammar/no-graph-or-animation-library`, `starci-grammar/ext-boundary` and `npm run check:libraries` in `packages/grammar`;
  DNA `DNA-COMMON-NO-GRAPH-OR-MOTION-LIBRARY`). Grammar's own motion is the CSS transitions its tokens drive and stays.

## Inventory (audit, never a failure)
`node node_modules/@starci/eslint-grammar-common/dist/lib/fragment-inventory-cli.js [root] [--json]` lists every `<Fragment reason="...">`
of the source under `root`: file, position, reason and the third-party libraries the region uses (it follows the import alias).
Each region also lists the `*.fragment.css` files its module imports (`css: ...`, relative to `root`). It always exits 0. The same report is `fragmentInventory(root)` / `formatFragmentInventory(uses)` from `@starci/eslint-grammar-common` (re-exported by the family packages).
