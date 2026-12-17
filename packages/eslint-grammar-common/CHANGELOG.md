# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.64.1 - 2026-12-17

- Common is now the base: the package depends on neither lint canon. The shared source readers (`ast`, `bindings`, `scope`, `hfs`, `owner-source`, `root-page`, `page-body`, `fe-stack`, `class-text`, `typed-class-values`, `drawing-scope`, `rule`, `eslint-boundary`, the lint scope of `config-scope`) and the Fragment region detection (`fragment`: `isGrammarFragment`, `fragmentContext`, `exemptFragment`, the same-file helper and constant exemption) moved here from `@starci/eslint-canon-fe` and are exported as `@starci/eslint-grammar-common/lib/<name>.mjs`; the canon peers this package and re-exports them.
- New `@starci/eslint-grammar-common/families`: the family registry (families, entries, token prefixes, class namespaces, stamps), a dependency-free module read by the Fragment region detection and by `@starci/stylelint-canon`. A spec proves it against the `@starci/grammar` source folders.
- No rule, level or id changed: the config-diff spec still resolves the factories to the rule levels of 0.64.0.

## 0.64.0 - 2026-12-17

- New package: the lint of the Common layer of the Grammar. Common owns every renderer, prop and anatomy, the spacing rhythm, the size ladder, the presentation states and the Fragment law, so every rule of `@starci/eslint-grammar-core` 0.64.12 moved here unchanged (same rule ids under `starci-grammar/`, same levels, same counting cohort, specs, docs, fixtures and runtime): none of them judged one grammar's paint.
- `commonGrammarConfig` and `commonGrammarPackagesConfig` take the selected family (`core` or `offset-pop`); `@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` extend this package by selecting theirs.
- The Fragment law is whole here: `starci-grammar/fragment-only-library` and `starci-grammar/fragment-css-import` arrive from `@starci/eslint-canon-fe` (9.22.14, `starci-fe/` namespace) beside `fragment-has-reason` and the inventory; bodies, findings and error level are unchanged.
- A config-diff spec resolves the factories over a representative file set and proves the rule levels equal those of 0.64.12, plus the two moved rules.
