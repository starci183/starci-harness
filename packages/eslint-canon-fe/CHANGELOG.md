# Changelog

Earlier release notes are in Git at `85624cbbe`.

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
