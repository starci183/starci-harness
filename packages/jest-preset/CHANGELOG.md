# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 3.2.1 - 2027-01-02

- Changed: the cache of jest lies in the checkout, `be/node_modules/.cache/jest`, and goes when the checkout is removed; it was one folder of the whole machine that nothing emptied. `--cacheDirectory` on the command line wins as before. App follow-up: none.

## 3.2.0 - 2027-01-01

- Removed: `STARCI_SPEC_COVERAGE_DIR`, the reporter it switched on and the sub-path `@starci/jest-preset/spec-coverage`. They wrote the coverage and the reads of each spec file for the kept results of `@starci/hfs`, which keeps none since 6.20.0; the shared runtime notes no reads any more. `straightImportsOf` no longer returns `imports`.
  App follow-up: none.

## 3.1.0 - 2027-01-01

- Removed: the sub-paths `./mock`, `./clock`, `./query-builder`, `./ids`, `./matchers`, `./cache`, `./lock`, `./event-bus`, `./queue`, `./inbox` and `./builders`; the doubles come from `@starci/jest-preset`. App follow-up: `git grep "@starci/jest-preset/"` and import from the root.
- Changed: the unit specs of one process load each library once and share one environment; the app's files are still loaded for every spec. What a spec leaves on the globals, `process.env`, the prototypes, the timers or a library is taken back. A spec that is green only in an environment of its own carries the warning `JEST_PRESET_SHARED_STATE`; `STARCI_SPEC_ALONE=1` gives every spec its own.
- Changed: in the unit project an import of a barrel loads the file that defines the name, not the whole barrel. A spec that mocks a file of the app keeps the imports as written.
- Added: `@starci/jest-preset/straight-imports`, which `@starci/hfs` reads for the key of a spec.
  App follow-up: none.
- Changed: the refusal of a mismatched state file and the comments say only what the pair reads and writes. App follow-up: none.

## 3.0.4 - 2026-12-31

- Changed: a hidden read is noted by its kind only (the `!child` marker is gone); comments name the pages of 2.0.0.
  App follow-up: none.

## 3.0.3 - 2026-12-30

- Changed: The coverage and test clock documentation now names each HFS rule.
  App follow-up: none.

## 3.0.2 - 2026-12-30

- Fixed: the world's global setup and teardown load an import-only export of an installed ES module (`@starci/execa`), as a spec does since 3.0.1. App follow-up: none.

## 3.0.1 - 2026-12-29

- Fixed: load import-only Node exports from ESM dependencies compiled by Jest while preserving CommonJS resolution. App follow-up: upgrade the preset when using @starci/execa.

## 3.0.0 - 2026-12-29

- Removed: world result records, the world-cache subpath and CACHE_RUNNER. Every selected integration, e2e or contract file runs again. Slot isolation and unit coverage remain in place. App follow-up: upgrade starci-harness and this preset together. Use SERIAL_RUNNER for unslotted projects and remove preflight calls.

## 2.14.0 - 2026-12-27

- The unit reporter records the files each spec reads in `@starci` packages so the check cache can compare them with the package's file manifest. App follow-up: none.
- The unit reporter distinguishes processes, workers, globs and cluster access while preserving the marker earlier cache readers use. App follow-up: none.

- Changed: when every selected spec is cached, jest starts no world: no container, migration or app. App follow-up: none.
- Changed: the preset stands in the key by what it ships, not by its number. App follow-up: none.
- Changed: a record holds no digest of a sandbox account or address by itself; they stand in its combined key only. App follow-up: none.
- Changed: contract specs are cached like integration and e2e specs; the key of a spec of a live provider holds the digest of the sandbox values it names, never a value. App follow-up: commit the records below `.starcistacks/cache/test/contract/`; run `starci test contract --fresh` before a version tag.
- Fixed: every file of a workspace package the lock file links is in the key, built output included (a `fe/` package when the back end imports it): an edit there left the old green. App follow-up: none.
- Changed: `@starci/test-world` stands in the key by what it ships, not by its number. App follow-up: none.
- Changed: the key also holds the version of Node and the image id of every tag that is not pinned by digest, of the images `@starci/test-world` says it started (2.2.12 and later), else of every tag of the stack definition. Every record made before runs once again. App follow-up: none.
- Fixed: a tree whose install is not the one `package-lock.json` names, or is linked from another tree, reads no record and writes none. App follow-up: run `npm ci`.
- Fixed: a file that passed only on a retry, a live spec that skipped a test, an interrupted run and a file edited while the specs ran leave no record.
- Changed: `cached` carries the day of the green run; `starci test ... --full` is `--fresh`. App follow-up: say `--fresh`.

- Changed: the preset notes what a spec reads through `fs`, and that it listed a folder or started a program, so the check cache of `@starci/hfs` judges that spec again when what it read moves. With an older preset no unit spec is kept. App follow-up: take `@starci/jest-preset` 2.14.0 together with `@starci/hfs` 6.18.101.
