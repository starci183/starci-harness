# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 3.28.33 - 2026-12-27

- Added: `crossFileInputs` names the rules that walk the whole typed program (`kind: "program"`, with the words a file must hold for the rule to report on it), so the lint cache of `@starci/hfs` runs them again when a source they look at moves, a file nobody imports included. Findings unchanged. Needs `@starci/hfs` ~6.18.101. App follow-up: none beyond taking the pin.

- The test preload now opens the rule registry when RuleTester needs it. Specs that never use those rules can reuse their earlier results after a graph change. App follow-up: none.
