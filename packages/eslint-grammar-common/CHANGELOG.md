# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.64.0 - 2026-12-17

- New package: the lint of the Common layer of the Grammar. Common owns every renderer, prop and anatomy, the spacing rhythm, the size ladder, the presentation states and the Fragment law, so every rule of `@starci/eslint-grammar-core` 0.64.12 moved here unchanged (same rule ids under `starci-grammar/`, same levels, same counting cohort, specs, docs, fixtures and runtime): none of them judged one grammar's paint.
- `commonGrammarConfig` and `commonGrammarPackagesConfig` take the selected family (`core` or `offset-pop`); `@starci/eslint-grammar-core` and `@starci/eslint-grammar-offset-pop` extend this package by selecting theirs.
- The Fragment law is whole here: `starci-grammar/fragment-only-library` and `starci-grammar/fragment-css-import` arrive from `@starci/eslint-canon-fe` (9.22.14, `starci-fe/` namespace) beside `fragment-has-reason` and the inventory; bodies, findings and error level are unchanged.
- A config-diff spec resolves the factories over a representative file set and proves the rule levels equal those of 0.64.12, plus the two moved rules.
