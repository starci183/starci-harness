# Fragment-only libraries

Law module: `fragment-libraries.ts`. The exemption itself is `lib/fragment.ts` (`fragmentContext`, `exemptFragment`, `exemptFragmentRules`).

The Grammar draws motion with CSS transitions its tokens drive and ships no graph component, so a motion library or a graph toolkit is not part of an app's stack. An app that needs one writes it inside `<Fragment reason="...">` (`@starci/grammar`), where any library may be used.

Every rule below is an error in `starciFeConfig`; none can be switched off or suppressed inline.

## `starci-fe/fragment-css-import`

A Fragment stylesheet, `<kebab-name>.fragment.css`, holds the app's own CSS of a Grammar `<Fragment reason>` region (`contexts/ui/components/fragment.md`). It is imported (static
import, side-effect import, re-export, `import()` or `require`; a `?query` is ignored) only by a module that renders a Grammar `Fragment` (the `Fragment` export of `@starci/grammar`,
its alias or `<G.Fragment>`; React's Fragment and `<>` do not count), or by the root-segment layout (`src/app/layout.tsx`, `src/app/[locale]/layout.tsx`) for a sheet that sits in `src/app/`
beside `globals.css` (`./site.fragment.css`, `../site.fragment.css` or `@/app/site.fragment.css`). The rule verifies that the importing module renders a Fragment; it does not verify
that every class of the sheet is used inside the region (that needs the stylesheet read from the lint, which stylelint `fragment-scope` and the inventory report cover instead).
What the sheet may hold is stylelint `starci/fragment-scope`.

A non-exported top-level `const` whose every read is inside a Fragment region counts as inside it, like an import used only there.

## `starci-fe/fragment-only-library`

No import (static, re-export, dynamic `import()` or `require`) of `motion`, `motion/*`, `framer-motion`, `@xyflow/react`, `reactflow`, `@reactflow/*` or `react-flow-renderer` unless every use of the import is inside a `<Fragment>` region. A same-file component that is not exported and that only a region renders counts as inside. A type-only import (`import type`) is free.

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

## The Fragment exemption

The canon laws that judge markup, look and libraries (`ui-rulings`, `brand-values`, `type-scale`, `button-intent`, `control-height`, `class-names`, `explicit-surface`, `grammar-shim`, `landmark`, `lists`, `loading`, `native-controls`, `drawing`, `surface-rules`, `tokens`, `spacing`, `renderer-purity`, `skeleton-states`, `fe-stack`, `fragment-libraries`) report nothing inside a `<Fragment>` subtree, nor on an import used only there. The repository's integrity laws (inline lint directives, comments, type safety, translation, transport, project graph, size budgets) are never exempted.
