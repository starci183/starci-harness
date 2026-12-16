# Changelog

Versioned history starts at beta; earlier history is in git.

## 2.12.7 - 2026-12-16

- Compile `@starci/bus` and `nats` as ESM-only dependencies in the Jest preset transform.

## 2.12.6 - 2026-12-15

- Merge coverage from separate self-hosted runner workspaces by the full path within the same repository.

## 2.12.5 - 2026-12-11

- Fixed (h-world-cache-plan): the result-cache plan no longer re-resolves shared imports for every spec. One run shares a module resolution cache per tsconfig, reads and resolves each file's imports once, and memoises each spec's closure; the file hashes were already memoised. Keys are unchanged. `planSpecs` plans exactly the files jest will run in the invocation and says "planning N specs..." when a plan is long (8 or more).

## 2.12.4 - 2026-12-11

- Changed: version only, for the lite-word removal and doc edits of h-no-lite and h-no-lite-2; no behaviour change.

## 2.12.3 - 2026-12-10

- Changed (train 2026-12-10): the README example provides `entityManagerToken("core")` (h-multi-db); no code changes.

## 2.12.2 - 2026-11-25

- Changed (h-coverage-tiers, owner 2026-11-25, BE-TEST-13): the per-file threshold is the rendered `coverage.perFile` ({ lines, branches, functions, statements }, the canon floor of @starci/hfs knowledge/sonar-gate.yaml) instead of a fixed 100; a scope rendered without it is refused (run `starci app sync`). `COVERAGE_THRESHOLD` is removed.

## 2.12.1 - 2026-11-25

- The StarCi jest config for Nest repositories and the shared unit-test double kit.
- The ESM-only dependency list names @starci/auth alone for both sign-ins.
