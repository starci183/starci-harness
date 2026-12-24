# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.64.8 - 2026-12-24

- README only: it names the managed templates where it named `starci app sync`. No rule changed.

## 0.64.7 - 2026-12-23

- README only: the path to the family's pages follows their move to `contexts/grammars/offset-pop/README.md`. No rule changed.

## 0.64.6 - 2026-12-19

- Landed in h-batch-30: h-gx-a18-catalog-self-stories-1, h-gx-a18-self-stories-batch1, h-gx-a18-self-stories-batch3, h-gx-a18-self-stories-batch2, h-gx-a18-self-stories-batch4, h-gx-a18-missing-stories-1, h-gx-a18-loading-gap-stories, h-gx-w3-contract-post-m-fix, h-gx-a18-heroui-parity-ci, h-gx-a18-warn-flip-counting.

## 0.64.5 - 2026-12-18

- README: `@starci/eslint-grammar-common` peers `@starci/hfs`, not `@starci/eslint-canon-fe`. No rule, level or id changed.

## 0.64.4 - 2026-12-17

- Follows `@starci/eslint-grammar-common` 0.64.1 (the shared readers and the Fragment region detection moved into Common). No rule, level or id changed.

## 0.64.3 - 2026-12-17

- Extends `@starci/eslint-grammar-common` 0.64.0 directly instead of `@starci/eslint-grammar-core`: `offsetPopGrammarConfig` and `offsetPopGrammarPackagesConfig` are Common's factories with the `offset-pop` family selected. Same rules at the same levels (a config-diff spec proves it over a representative file set); the package no longer depends on the core grammar's lint.

## 0.64.2 - 2026-12-16

- Require ESLint `>=10` (`10.17.0`) and align `@typescript-eslint/parser` to `8.76.0`.

## 0.64.1 - 2026-11-28

- Changed: peers @starci/eslint-grammar-core `~0.64.0`, the same-minor range the canon pins hold (a patch of the core lint, 0.64.1 with `starci-grammar/type-nesting`, stays inside it and needs no new pin); it peered 0.64.0 exactly, which refused core 0.64.1 beside it. No rule of its own changed.

## 0.64.0 - 2026-11-26

- Versioned with @starci/grammar 0.64 (h-grammar-flowgraph-midpoint): the family minor moved with the FlowGraph spine layout (a centred spine, midpoint ports, edge kinds, merge points and bars, the step drawer); no rule changed.

## 0.63.0 - 2026-11-26

- Versioned with @starci/grammar 0.63 (h-grammar-graph-v2): the family minor moved with the MermaidDiagram graph v2 (brand-coloured logo chips, ports, the edit mark, calls and data, hover focus); no rule changed.

## 0.62.0 - 2026-11-26

- Versioned with @starci/grammar 0.62 (h-grammar-board-touch): the family minor moved with the Board drag and drop on react-aria (touch, keyboard and screen reader); no rule changed.

## 0.61.0 - 2026-11-26

- Versioned with @starci/grammar 0.61 (h-grammar-chat-avatars): the family minor moved with the chat card, the avatar cluster and the channel badge; no rule changed.

## 0.60.0 - 2026-11-26

- Versioned with @starci/grammar 0.60 and @starci/eslint-grammar-core 0.60.0 (h-ci-red-1126); no rule changed.

## 0.59.0 - 2026-11-24

- Lint rules of the Offset Pop family, versioned with @starci/grammar and @starci/eslint-grammar-core.
