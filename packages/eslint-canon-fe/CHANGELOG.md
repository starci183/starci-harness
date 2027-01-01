# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 9.23.6 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.68. App follow-up: raise both in one change.

## 9.23.5 - 2027-01-01

- The peer range follows `@starci/hfs` 6.20. App follow-up: raise both in one change.

## 9.23.4 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.67. App follow-up: raise both in one change.

## 9.23.3 - 2027-01-01

- Fixed: `use-intl-formatter` leaves a package at the root of an app alone. It has no `next-intl` and writes with the locale and the zone it is handed. App follow-up: none.

## 9.23.2 - 2027-01-01

- The line follows `@starci/eslint-grammar` 0.66. App follow-up: raise both in one change.

## 9.23.1 - 2027-01-01

- Fixed: the lockfile holds `@starci/seed` 0.4.0 as npm serves it. App follow-up: none.

## 9.23.0 - 2027-01-01

- Added: `use-intl-formatter` and `browser-global-owner`. App follow-up: `starci app check --gate lint` names what is written another way.
- Joined: `no-emoji-in-source` and `no-vietnamese-in-source` are `no-non-ascii-source`; `no-copy-in-call` is in `no-hardcoded-copy`; `api-client-attaches-the-locale` in `locale-header-belongs-to-the-link`; `no-resting-branch-at-call-site` and `no-placeholder-object` in `no-placeholder-prop`; `no-data-status-prop` and `starci-grammar/slot-status-through-slotview` in `region-reads-through-slot`; `no-inline-parameter-type` in `no-inline-object-type`.
- Removed: `no-inline-literal-prop-in-list`, `function-line-budget`, `component-line-budget` and `unit-hook-budget`.
- Changed: `explicit-export-surface` is said once for each declaration, and `no-inline-object-type` once, of the outermost type.
- Removed: `no-copy-resolution-below-block`; hfs holds what reaches the world below a block. App follow-up: delete the rule name from any config or comment.
- Removed: `no-inline-lint-config`; `noInlineConfig` of the factory stays and hfs reports the markers. App follow-up: delete the rule name.
- Removed: `no-hardcoded-endpoint-fallback`; the environment is read in `modules/config` alone (`browser-global-owner`). App follow-up: delete the rule name.
- Removed: `no-direct-const-alias` and `client-fetch-has-signal`, rules that named no second way. App follow-up: delete the rule names.
- Removed: `no-view-data-status`; `region-reads-through-slot` refuses the string union (message `viewStatus`). App follow-up: delete the rule name.
- Changed: `no-data-status-shape` leaves a flag member to `region-reads-through-slot`; `no-placeholder-prop` leaves a branch on a flag to it. App follow-up: none.
- Changed: `branch-intrinsic-state` leaves reads, navigation, words and the session to hfs; a branch effect that fetches and a leaf with state are still red. App follow-up: none.
- Changed: `renderer-presentation-only` leaves `fetch`, `localStorage` and `sessionStorage` to `browser-global-owner`. App follow-up: none.
- Changed: `no-inline-object-type` and `explicit-export-surface` leave the parameter of an exported component to `public-component-signature`, which no longer judges a `function` export (`prefer-arrow-export` does). App follow-up: none.
- Changed: `no-non-ascii-source` leaves copy to `no-hardcoded-copy` and a typed mark to `starci-grammar/no-typed-arrow`. App follow-up: none.
- Changed: `why` holds the failure code alone; the text of a finding is the rule's `messages`. App follow-up: none.
- Changed: the canon judges front-end code as the back-end canon does, one file at a time and without types. Elements, classes, tokens and looks are judged by `@starci/eslint-grammar`.
- Removed: the Sonar, unicorn and typescript-eslint rules, the rules that only named a plain fault, and those one file cannot show. App follow-up: delete the comments that switch one of them off, and name a moved rule `starci-grammar/<rule>`.

## 9.22.37 - 2026-12-31

- Changed: packing builds the package and no longer runs its specs a second time; no rule changed. App follow-up: none.

## 9.22.36 - 2026-12-31

- Added: `no-version-in-name`, at error.
- Removed: `no-hand-built-panes`, `no-fill-command-in-header`, `no-heading-above-card`, `no-table-in-card`.
  App follow-up: find `git grep -nE "starci-fe/(no-hand-built-panes|no-fill-command-in-header|no-heading-above-card|no-table-in-card)"` and delete the mentions; then `starci app check --gate lint` and rename what carries a version. No command mends it.

## 9.22.35 - 2026-12-31

- Fixed: what a rule keeps of another file is read again when that file changes, so a resident lint worker answers for the tree as it is.
  App follow-up: Use @starci/eslint-grammar 0.64.27 or a later 0.64 patch.

## 9.22.34 - 2026-12-30

- Changed: The rules lie in folders by what they are for, each with its spec beside it, and the spec of one rule loads that rule alone. What a rule reads in other files is noted by the one module of @starci/eslint-grammar, which this version requires at `~0.64.26`. Rule names, levels and findings are as they were.
  App follow-up: Use @starci/eslint-grammar 0.64.26 or a later 0.64 patch.

## 9.22.33 - 2026-12-30

- Changed: Count primary actions separately in open modals. Keep the trigger with its page. Distinguish repeated cards from single cards and exempt direct field projections from the function limit.
  App follow-up: Use @starci/hfs 6.18.132 or a later 6.18 patch.

## 9.22.32 - 2026-12-30

- Changed: The front-end lint messages and documentation identify HFS rules by name.
  App follow-up: none.

## 9.22.31 - 2026-12-29

- The rules about the mold of a file left for the structure machine of `@starci/hfs`, which reports them under `starci app check --gate hfs`. Three stay for trees without HFS. Needs `@starci/hfs` ~6.18.111. App follow-up: remove settings and disable comments that name a rule this canon no longer holds.

## 9.22.30 - 2026-12-27

- Changed: needs `@starci/hfs` ~6.18.101. Findings unchanged. App follow-up: none beyond taking the pin.

- The test preload now opens the rule registry when RuleTester needs it. Specs that never use those rules can reuse their earlier results after a graph change. App follow-up: none.
