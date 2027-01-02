# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 3.29.3 - 2027-01-02

- Added, as the owner decided on 2027-01-02: `query-needs-limit`, `text-input-bounded` and `job-failure-reaches-runner`. Each holds one way where people took several: the bound stands at the read and at the property, and the runner answers a failure. `query-needs-limit` lets a read by `id` through, which its form before 3.29.0 did not. App follow-up: `starci app check --gate lint` names each place. `manager.find(Order, { where })` becomes `manager.find(Order, { where, order, take })`, page by page where every row is needed; `@IsString() name` becomes `@IsString() @MaxLength(120) name`; `catch { return ok() }` in a job goes, or names the failure it answers and throws the rest.

## 3.29.2 - 2027-01-01

- The peer range follows `@starci/hfs` 6.20. App follow-up: raise both in one change.

## 3.29.1 - 2027-01-01

- Fixed: the lockfile holds `@starci/seed` 0.4.0 as npm serves it. App follow-up: none.

## 3.29.0 - 2027-01-01

- Removed: `no-inline-suppression`; `noInlineConfig` stays and hfs reports every suppression comment (`HFS_BYPASS_MARKER`). App follow-up: delete the rule name.
- Changed: `app-env-required` also refuses `env` imported from `node:process` outside `platform/config`, `main.ts` and `<app>.env.ts`. App follow-up: read the key in `<app>.env.ts`.
- Changed: `no-raw-sql` also refuses an import of `sql`, `ident`, `SqlText` or `SqlIdent` that no tag uses, and a `*.sql.ts` file outside the test world. App follow-up: delete the import or rename the file.
- Added: `throw-domain-error`, `no-interpolated-log-message`, `network-through-http-client`, `app-env-required` and `spec-builds-with-testing-module`, each told from the one file. App follow-up: `starci app check --gate lint` names what is written another way.
- Removed: `no-inline-param-type` (`no-inline-object-type` says it), `explicit-handler-return-type` (`explicit-export-surface` says it), `spec-behavior-assertion`, `worker-stall-limit`, `event-subscription-static`, `spec-exact-values`, `no-call-only-spec`, `spec-no-source-read`, `query-needs-limit`, `schema-bounded`, `function-line-budget`, `app-file-budget`, `require-public-member-jsdoc` and `require-enum-member-jsdoc`. App follow-up: none.
- Changed: `explicit-export-surface` is said once for each declaration, and not of a class that extends the result of a call; `no-inline-object-type` once, of the outermost type, and not of the filter of `Extract` and `Exclude`; `refresh-token-cookie-only` looks for a field in the features alone, where our own session answers; `no-ambient-clock`, `no-ambient-id` and `no-raw-sql` judge nothing below `src/tests`; `tests-no-override` lets a token of the spec's own through.
- Changed: the canon judges the patterns chosen for back-end code, one file at a time: no type program, no index over files. What names a folder, a class form or an import is the mold's (@starci/hfs 6.19.0).
- Removed: the Sonar, unicorn and typescript-eslint rules, the rules that only named a plain fault, and those one file cannot show. App follow-up: delete the comments that switch one of them off; the check refuses a rule it does not know.

## 3.28.43 - 2026-12-31

- Changed: the specs lie beside the rules they judge and share their fixtures; no rule changed. App follow-up: none.

## 3.28.42 - 2026-12-31

- Fixed: the message of `schema-bounded` on an open record names the bound a nivoos package can state, `.check(maxEntries(N))`. What it judges is as it was. App follow-up: none.
- Fixed: `no-raw-sql` knows the typed read `reach.objects(Type).query(...)` by where the SDK declares it too, so a cell of the SDK itself, which imports it by a relative path, passes. App follow-up: none.
- Fixed: `throw-domain-error` leaves the rethrow of the `error` in an answer of `@starci/nivoos-sdk` (`const { error } = reach.call(...)`, `written.error`), known by the package that declares it. App follow-up: none.
- Fixed: `spec-infra-double-from-kit` asks `mock<T>()` for a service of the repository whose name spells a port (`...HoldService` was asked for `fakeLock`); a double could not be provided, and the real service needed providers `BE_SPEC_QUALITY` refuses. App follow-up: none.
- Changed: `no-version-in-name` is an error (it was a warning) and judges files, folders, media keys and declared keys too. A vendor's own paths, models and SDK names pass, and so does the version of a vendor the app marks in `statics/vendors/`.
  App follow-up: find `starci app check --gate lint`; rename each. A key or route already in use needs its own migration. No command mends it.

## 3.28.41 - 2026-12-31

- Fixed: what a rule keeps of another file is read again when that file changes, so a resident lint worker answers for the tree as it is.
  App follow-up: none.

## 3.28.40 - 2026-12-30

- Changed: The rules lie in folders by what they are for, each with its spec beside it, and the spec of one rule loads that rule alone. Rule names, levels and findings are as they were.
  App follow-up: none.

## 3.28.39 - 2026-12-30

- Changed: Report delegation and branches once per handler. Allow field projections and direct construction of value objects. Accept forwarded promises. Report synchronous and empty async bodies once.
  App follow-up: Use @starci/hfs 6.18.132 or a later 6.18 patch.

## 3.28.38 - 2026-12-30

- Changed: The back-end lint messages and documentation identify HFS rules by name.
  App follow-up: none.

## 3.28.37 - 2026-12-30

- Fixed: `spec-no-source-read`: a path joined under a folder the spec was handed is read whole, so a file in installed packages or build output there is no longer taken for source.
- Fixed: `throw-domain-error` (R38): the rejection handler of an axios interceptor may hand on the value it caught, as a `.catch` handler may.

## 3.28.36 - 2026-12-30

- Fixed: the build output of each app (`apps/<app>/dist`) is left out of the lint, as `dist` of the back end is; a built app gave one parsing error for each file in it. A `dist` folder inside `src/` is still linted.

## 3.28.35 - 2026-12-29

- Changed: `realtime-topic-scope` (R186) knows a stream read service whose methods answer a `Promise` of an `Observable`, so its call must pass the principal too; a class with a method that answers a union with something that is no `Observable` is no stream read service, as R185 reads it in `@starci/hfs` 6.18.117. App follow-up: pass the principal to each such call.

## 3.28.34 - 2026-12-29

- The rules about the mold of a file left for the structure machine of `@starci/hfs`, which reports them under `starci app check --gate hfs`; the logic halves of split rules stay. Lint judges fewer files after an edit. Needs `@starci/hfs` ~6.18.111. App follow-up: remove settings and disable comments that name a rule this canon no longer holds.

## 3.28.33 - 2026-12-27

- Added: `crossFileInputs` names the rules that walk the whole typed program (`kind: "program"`, with the words a file must hold for the rule to report on it), so the lint cache of `@starci/hfs` runs them again when a source they look at moves, a file nobody imports included. Findings unchanged. Needs `@starci/hfs` ~6.18.101. App follow-up: none beyond taking the pin.

- The test preload now opens the rule registry when RuleTester needs it. Specs that never use those rules can reuse their earlier results after a graph change. App follow-up: none.
