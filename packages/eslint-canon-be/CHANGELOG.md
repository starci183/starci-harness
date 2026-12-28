# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 3.28.34 - 2026-12-29

- The rules about the mold of a file left for the structure machine of `@starci/hfs`, which reports them under `starci app check --gate hfs`; the logic halves of split rules stay. Lint judges fewer files after an edit. Needs `@starci/hfs` ~6.18.111. App follow-up: remove settings and disable comments that name a rule this canon no longer holds.

## 3.28.33 - 2026-12-27

- Added: `crossFileInputs` names the rules that walk the whole typed program (`kind: "program"`, with the words a file must hold for the rule to report on it), so the lint cache of `@starci/hfs` runs them again when a source they look at moves, a file nobody imports included. Findings unchanged. Needs `@starci/hfs` ~6.18.101. App follow-up: none beyond taking the pin.

- The test preload now opens the rule registry when RuleTester needs it. Specs that never use those rules can reuse their earlier results after a graph change. App follow-up: none.
