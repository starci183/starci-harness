# Scripts, CI and commits

What an author runs in an app, what the app's CI runs after the push, and who commits. Which gates a task waits for is
[project/lint.md](../../project/lint.md); the harness verbs are `starci explain`.

## SHARED-SCRIPTS-1 The app's scripts are managed; an author calls them by name

The root `package.json` scripts, the CI workflow, the git hooks, the tool configs and the editor files are managed
files: the app CLI
the app pins (`starci-harness`) holds their template, and an author changes them only to what
`starci app check` shows. An author calls a script by its
name instead of re-deriving the tool command: `typecheck`, `lint`, `format`, `format:check`, `test`,
`typecheck:tests`, `test:integration`, `build:be`, `build:fe`, `codegen` and the `db:*` scripts. A command
the app lacks is reported, never added by hand.

Why: one rendered script set makes every app answer the same commands, and a hand-edited script is undone by the next
sync or drifts from CI.

```sh
npm run codegen --silent
npm run typecheck
```

Enforced by: R05 HFS_MANAGED_FILE_DRIFT (slots `app.package-manifest`, `app.ci`, the hooks and configs).

## SHARED-SCRIPTS-2 Generated code is produced by its command, never written by hand

GraphQL documents' types (`npm run codegen`, into the ignored `__generated__/`) and the back end's contract snapshot (`starci app emit`,
committed under `be/contracts/`) come only from their commands. An author that changes a source of generated code runs the
command and lands its output. Generate missing artifacts before checking a clean checkout.

Why: a hand edit of generated code is overwritten by the next run and hides a contract the source does not hold.

Enforced by: R23 HFS_CONTRACT_SNAPSHOT_DRIFT; the CI job `db-types` (regenerates the row types and fails on a
diff); R52 FE_WIRE_GENERATED.

## SHARED-SCRIPTS-3 CI judges the app after the push

The app's one workflow (`.github/workflows/ci.yml`, managed) runs on main: a fast job (production dependency audit,
`format:check`, the boot proof `app check --gate wiring` of R272, `typecheck`), lint per side, the unit suite in shards with one coverage merge proving the coverage tiers and the per-file
floor (BE-TEST-13), the build of the back end and of each front-end app, the Sonar gate on `v*` tags, and the database
migration checks and the row types. A red CI gets a separate fix scoped to the failing checks.

Why: the runtime tier keeps a task fast; everything slower is judged once, on main, by the same workflow in every app.

Enforced by: R05 (slot `app.ci`); `gh run list --commit <sha>` reads the result.

## SHARED-SCRIPTS-4 Commit only the scoped change

Follow [authority](../../authority/README.md) when committing. Keep edits within the assigned checkout and scope,
format them (SHARED-FORMAT-1), check the diff and leave unrelated work untouched.
The `loosening` gate forbids `--no-verify`.
