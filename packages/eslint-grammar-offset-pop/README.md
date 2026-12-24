# @starci/eslint-grammar-offset-pop

Offset Pop composes the Common renderers and types. This package extends the Common lint (`@starci/eslint-grammar-common`), which holds every rule, and selects the `offset-pop` family over it, so it inherits their checks from the exact matching `@starci/eslint-grammar-common` release; the rule implementations and shared infrastructure have one owner. Offset Pop has no additional component API rules yet. Its visual choices belong to its DNA and packaged stylesheet.

Rule ownership follows `FE-RULE-OWNERSHIP` in `contexts/code/fe/README.md` of the StarCi harness. The family's inheritance is declared in `contexts/grammars/offset-pop/README.md`; the app-shell law is `contexts/ui/composition.md`.

The managed `fe/eslint.config.mjs` consumes the universal canon and the selected family:

```js
import { loadHfs, starciFeConfig } from "@starci/eslint-canon-fe"
import { offsetPopGrammarConfig } from "@starci/eslint-grammar-offset-pop"

const hfs = loadHfs(import.meta.url)
export default [...starciFeConfig({ hfs }), ...offsetPopGrammarConfig({ hfs })]
```

The inherited rule IDs use the `starci-grammar` prefix. It depends on Common directly and not on the core grammar's lint package. Common peers only `@starci/hfs` (with `eslint` and `typescript`), never `@starci/eslint-canon-fe`. `rules`, `recommended`, `ruleOwners`, `lawOwners`, `ruleDeclarations`, `why` and the default plugin expose the same authoritative objects as the matching Common contract. The package has its own canon pin and generated runtime copy and follows the Grammar version.

## Migrating from @starci/eslint-canon-fe 8.x

The pinned canon-fe release moved the twenty Grammar component rules (listed in the `@starci/eslint-grammar-common`
README and the pinned canon-fe changelog) out of the universal canon. An Offset Pop app receives them
through this package under the `starci-grammar/` namespace with unchanged IDs, codes and severity.

1. Set `sides.fe.grammar` to `offset-pop` in `hfs.json`; no family is inferred.
2. Install this package at its canon-pins version beside `@starci/eslint-canon-fe` 9 in the app
   root `devDependencies`; it brings the matching `@starci/eslint-grammar-common`; without it the Grammar
   component rules do not run.
3. Compose `starciFeConfig({ hfs })` first and `offsetPopGrammarConfig({ hfs })` second (the block
   above); the managed templates render that managed `fe/eslint.config.mjs`.
4. Rename references to the moved rules from `starci-fe/` to `starci-grammar/`.

Consuming apps migrate in their own release.

`npm test` runs package regression specs. Grammar and application front ends carry no specs.

The source is TypeScript in `src/`; `npm run build` emits `dist/`, which the package ships beside `runtime/`. The spec resolves `@starci/eslint-grammar-common` through its built `dist/`, so build that package first (`npm run build` in `packages/eslint-grammar-common`), then `npm install` here.
