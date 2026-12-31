# Fragment

Law module: `boundary/fragment.ts` (the three rules), `lib/fragment-inventory.ts` (the report), and `shared/fragment.ts`, exported as `@starci/eslint-grammar/lib/fragment.mjs` (the region detection and the exemption every other rule gets). Common is the base: this package depends on neither lint canon, and `@starci/eslint-canon-fe` imports the region detection from here for the canon laws that leave a region alone too. Which modules count as the Grammar is the family registry, `families.ts` (`@starci/eslint-grammar/families`), read also by `@starci/stylelint-canon`.

Fragment is Common's: the law holds in every grammar, so all of it is in this package. The stylesheet half of the law, stylelint `starci/fragment-scope` (what a `*.fragment.css` file may hold), runs in `@starci/stylelint-canon`, the one stylelint package.

`<Fragment reason="...">` from `@starci/grammar` is the escape hatch: a region where any markup, any class name and any library may be used because no Grammar component fits. See `contexts/ui/use/fragment/write.yaml`.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/fragment-reason-form`

Law module: `boundary/fragment-reason-form.ts`. The `reason` of a Grammar `<Fragment>` is a static string literal of one of two forms:

- `external: <product>`: another company's product is depicted (`external: Zalo`), or a third-party editor is embedded (`external: Monaco`);
- `own: <the thing only this page has>`: the one drawing no other page has. `own:` once a page; a second page that needs it asks the Grammar for a component.

`"needs Grammar"`, a description of another shape, a blank, a computed or a spread reason is a finding. The rule reads one file: that `own:` stands once a page is read in review.

```tsx
<Fragment reason="own: seat map of the hall"><SeatMap /></Fragment>
```

## `starci-grammar/fragment-has-reason`

A Fragment region names its reason, a non-empty string literal saying why no Grammar component fits. A spread attribute may carry it and is not judged. The rule judges the `<Fragment>` element itself, so it is the one rule the region does not silence.

**Invalid** (`src/components/blocks/Runs/component.tsx`)

```ts
export const A = () => <Fragment />
```

**Valid** (`src/components/blocks/Runs/component.tsx`)

```ts
export const A = () => <Fragment reason="workflow graph editor"><Canvas /></Fragment>
```

## `starci-grammar/fragment-css-import`

A Fragment stylesheet, `<kebab-name>.fragment.css`, holds the app's own CSS of a Grammar `<Fragment reason>` region (`contexts/grammar/rule` "Fragment"). It is imported (static
import, side-effect import, re-export, `import()` or `require`; a `?query` is ignored) only by a module that renders a Grammar `Fragment` (the `Fragment` export of `@starci/grammar`,
its alias or `<G.Fragment>`; React's Fragment and `<>` do not count), or by the root-segment layout (`src/app/layout.tsx`, `src/app/[locale]/layout.tsx`) for a sheet that sits in `src/app/`
beside `globals.css` (`./site.fragment.css`, `../site.fragment.css` or `@/app/site.fragment.css`). The rule verifies that the importing module renders a Fragment; it does not verify
that every class of the sheet is used inside the region (that needs the stylesheet read from the lint, which stylelint `fragment-scope` and the inventory report cover instead).
What the sheet may hold is stylelint `starci/fragment-scope`. The rule judges the stylesheet import, not the region's code, so the region does not silence it.

A non-exported top-level `const` whose every read is inside a Fragment region counts as inside it, like an import used only there (the exemption of `shared/fragment.ts`).

## `starci-grammar/fragment-only-library`

No import (static, re-export, dynamic `import()` or `require`) of `motion`, `motion/*`, `framer-motion`, `@xyflow/react`, `reactflow`, `@reactflow/*` or `react-flow-renderer` unless every use of the import is inside a `<Fragment>` region. A same-file component that is not exported and that only a region renders counts as inside. A type-only import (`import type`) is free. These two rules were `starci-fe/fragment-only-library` and `starci-fe/fragment-css-import` in `@starci/eslint-canon-fe` up to 9.22.14; the rule bodies and findings are unchanged, only the namespace moved.

**Invalid** (`src/components/blocks/Runs/component.tsx`)

```ts
import { motion } from "framer-motion"
export const A = () => <motion.div animate={{ opacity: 1 }} />
```

**Valid** (`src/components/blocks/Runs/component.tsx`)

```ts
import { Fragment } from "@starci/grammar/core"
import { motion } from "motion/react"
export const A = () => <Fragment reason="entrance motion"><motion.div animate={{ opacity: 1 }} /></Fragment>
```

## The exemption (every other rule of this plugin)

Inside the subtree of a `<Fragment>` element (its `reason` attribute and everything it renders) no rule of this plugin reports (but `fragment-has-reason` and `fragment-css-import`, which judge the element and the stylesheet import). A finding on an import whose every use is inside a `<Fragment>`, or inside a same-file component that is not exported and that only a `<Fragment>` renders, is dropped too. Outside a region every rule is judged as before. `Fragment` is recognised by its import from `@starci/grammar`, followed through the local alias (`import { Fragment as GrammarFragment }`, the way a file that also needs React's Fragment writes it): React's Fragment, `<>` and an app component of the same name open no region.

## The inventory (not a rule)

`node node_modules/@starci/eslint-grammar/dist/lib/fragment-inventory-cli.js [root] [--json]` lists every `<Fragment reason="...">` under `root` (file, position, reason, libraries). It is a report for audit and always exits 0; each region also lists the `*.fragment.css` files its module imports (`stylesheets` in `--json`, `css: ...` in the text); a region with no reason is listed as such and `fragment-has-reason` is what fails it. The same report is `fragmentInventory` and `formatFragmentInventory`, exported from the package.
