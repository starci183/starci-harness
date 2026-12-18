# @starci/eslint-grammar-core

The core Grammar's lint entry. The core grammar changes paint inside its scope and nothing else, so it judges nothing differently from any other grammar: this package is
the Common lint (`@starci/eslint-grammar-common`, which holds every rule, its docs and specs) with the `core` family selected. It adds no rule of its own; a rule that judged
the core grammar's own paint would live here, and none does today ([contexts/grammars/core.md](../../contexts/grammars/core.md#lint)).

The managed `fe/eslint.config.mjs` consumes the universal canon and the selected family:

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { coreGrammarConfig } from "@starci/eslint-grammar-core"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...coreGrammarConfig({ hfs })]
```

`coreGrammarConfig` and `coreGrammarPackagesConfig` are Common's factories with `core` as the family; `rules`, `recommended`, `COUNTING`, `ruleOwners`, `lawOwners`, `ruleDeclarations`,
`why`, `crossFileInputs`, the default plugin and the Fragment inventory (`fragmentInventory`, `formatFragmentInventory`, `fragmentUsesOf`) are Common's objects, re-exported. Every rule uses
the `starci-grammar` namespace and runs at error, except the counting cohort at warn (`COUNTING` in the Common package).

The package peers `@starci/eslint-grammar-common` by a same-minor range; Common peers `@starci/hfs` (with `eslint` and `typescript`) and no longer `@starci/eslint-canon-fe`, which it does not use. `npm test` runs the config-diff spec, which proves the
factory resolves, over a representative file set, the rule levels `@starci/eslint-grammar-core` 0.64.12 resolved before Common was split out (plus the two Fragment rules that moved from the
canon to Common). Its spec resolves `@starci/eslint-grammar-common` through its built `dist/`, so build that package first (`npm run build` in `packages/eslint-grammar-common`), then `npm install` here.
