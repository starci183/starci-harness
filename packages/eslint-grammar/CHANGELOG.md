# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.64.22 - 2026-12-29

- Every rule writes down which other files it read, so the lint cache judges it again only when one of them moved. Findings unchanged. App follow-up: none.

## 0.64.21 - 2026-12-27

- The unresolved token rule reads the current app's theme only when it encounters a token. It declares both possible theme files even when they are missing. App follow-up: none.
