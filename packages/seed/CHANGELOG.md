# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.4.0 - 2027-01-01

- Removed: the entry `@starci/seed/postgres`. No app imports it: a database is backed up by `starci app db dump`.
- Removed: helpers of the root entry that no app imports and the README does not name.
  App follow-up: find `git grep -n "seed/postgres"`.

## 0.3.7 - 2026-12-31

- Changed: comments and README name the pages of 2.0.0. The code is as it was.
  App follow-up: none.

## 0.3.6 - 2026-12-30

- Changed: The data adapter and seed documentation cite HFS rules by name.
  App follow-up: none.
