# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 9.22.30 - 2026-12-27

- Changed: needs `@starci/hfs` ~6.18.101. Findings unchanged. App follow-up: none beyond taking the pin.

- The test preload now opens the rule registry when RuleTester needs it. Specs that never use those rules can reuse their earlier results after a graph change. App follow-up: none.
