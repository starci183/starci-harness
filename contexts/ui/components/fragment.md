# Fragment

Contract: [Fragment](../../grammar/contract.md#fragment); its law, its box and its stylesheet: [common](../../grammar/common.md#fragment). Vendor: none (a Common region).

## Job
Give the app one region where anything goes: its own elements and CSS, any markup, class name or library, because no Grammar component fits. A last resort; the
rest of the page stays on the Grammar, and every use is listed for audit.

## Choose

Which component: [pick/read/fragment.region](../pick/read/fragment.region.yaml) `fragment.choose.region`.

What looks like a Fragment and is not: a chart ([charts](charts.md)), a graph ([graph](graph.md)), long authored markdown ([markdown](markdown.md)).

## Write a region
Wrap the one region, not the page, and say in `reason` why nothing fits, in a few words. The box is the app's own element inside it:

```tsx
<Fragment reason="sign-in brand art">
  <div className="signin-art">...</div>
</Fragment>
```

- **The region must fill its host:** `box="fill"`, never a wrapper of the app's own for that alone.
- **Its CSS** lives in a [Fragment stylesheet](../../grammar/common.md#the-fragment-stylesheet). A block's sheet goes with its block, because Next loads it only with that component; what several
  regions share (`site-*` animations) goes to the app-wide sheet, which the layout loads once for every route.
- **A file that also needs React's `Fragment`** imports this one as `import { Fragment as GrammarFragment } from "@starci/grammar"`; the lint follows the alias. React's `Fragment`, `<>` and an app component
  that is merely named `Fragment` open no region.

## What lint does inside and outside
- **Inside** (its `reason` and everything it renders) neither the Grammar lint ([fragment.lint](../../grammar/rule/fragment/fragment.lint.yaml)) nor a canon front-end rule that judges markup, look or libraries reports.
- **What counts as inside:** an import whose every use is there; a constant of class names or a component of the same file that is not exported and that only a region reads or renders (a function, an arrow,
  a `memo` or `forwardRef`), so a canvas written as `const Canvas = () => ...` may call its library's hooks. A use outside, an unused import, a side-effect import and an exported helper are judged.
- **Outside** every rule stays. The repository's integrity laws (inline lint directives, comments, type safety, translation, transport, project graph) hold in a region too.

## Rules
Lint `starci-grammar/fragment-has-reason`, `fragment-css-import`, `fragment-only-library` (a type-only import is free); stylelint `starci/fragment-scope`.

## Inventory (audit, never a failure)
`node node_modules/@starci/eslint-grammar/dist/lib/fragment-inventory-cli.js [root] [--json]` lists every `<Fragment reason="...">` of the source under `root`: file, position, reason, the third-party libraries
it uses and the `*.fragment.css` files its module imports. It always exits 0. The same report is `fragmentInventory(root)` and `formatFragmentInventory(uses)` of `@starci/eslint-grammar`.
