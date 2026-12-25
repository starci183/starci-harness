# Changelog

Versioned history starts at beta; earlier history is in git.

## 2.13.0 - 2026-12-25

- Changed: `process.exit`, `process.reallyExit` and `process.abort` throw `JEST_PRESET_PROCESS_ENDED` in a spec of every project, with the file and the test that called. Before, `process.exit(0)` in one spec, or in the code it runs, ended the whole run with code 0 and no report, green even with a red spec beside it. App follow-up: a spec of code that exits puts a mock on the call (`jest.spyOn(process, "exit").mockImplementation(...)`, which replaces the refusal until it is restored) or runs the code in a child process. `process.exitCode` is untouched. Read on their dev, no spec of nivoos, miamia or starci-next-app needs a change.

## 2.12.9 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`. App follow-up: none.
- Changed: the README and the refusals name the managed templates where they named `starci app sync`; a refusal says to run `starci app check` and apply what it shows.

## 2.12.8 - 2026-12-18

- Fixed (h-jest-preset-esm-k8s): back-end unit suites that import `@starci/kubernetes` or `@starci/swarm` (0.2.1) no longer fail with "Unexpected token 'export'" (about 40 suites of nivoos).
- Changed: no list; jest-preset compiles every ESM-only package it finds installed. `ESM_ONLY_DEPENDENCIES` is deleted. The transform and `transformIgnorePatterns` are built from a scan of the installed packages (every `node_modules` from the back end up, nested ones included), by what each package.json says: an entry point (each `exports` subpath, or `main`) that a `require` reaches no CommonJS file of, judged by the target's extension (`.mjs`, `.cjs`) or, for `.js`, the nearest `type`. `.mjs` files are compiled too; a path is judged at its last `node_modules` segment; names are regex-escaped into one alternation; the scan is cached under `node_modules/.cache/starci-jest-preset` by the lockfile content.
- Added: `import.meta` in a compiled ESM-only dependency is rewritten to `{ url, filename, dirname }` of the CommonJS file (`dist/import-meta.js`, a ts-jest wrapper that rewrites the output), so a package that reads its own location (`createRequire(import.meta.url)`) loads under jest.
- Changed: `nats` 2.x and `@starci/common` (its `require` entry is `dist/cjs`, marked CommonJS by its own package.json) are CommonJS as installed and are no longer compiled; everything else of the old list is detected.
- Added specs: a fixture unit suite per kind of ESM-only dependency, the old list found from real package.json shapes, and a check through jest itself (not Node's `require`) that every back-end `@starci` package of the repository is loadable, with a known undetected ESM-only package that must fail it.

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
