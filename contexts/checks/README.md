# Checks

What is checked, when, how strictly and what is excepted. The data files here select and configure; they never restate a
rule. What a gate or marker detects is code (`cli/src/core/check/`, `cli/src/shared/secrets.ts`), the lint and config rules
live in the canon packages ([packages/](../../packages/README.md)), and the CLI validates every data file when it reads it.

| file | holds | read by |
|---|---|---|
| [quality.yaml](quality.yaml) | the gate lists and profiles, the default profile of each kind of tree, and `requireCi` | `check run`, the actions `requireCi` lists |
| [canon.yaml](canon.yaml) | the canon package of each stack and tool, by npm name | the `canon` gate |
| [loosening.yaml](loosening.yaml) | the banned loosening markers, the scan bounds, the declared exceptions, `branchProfiles` (the polish gates an app's branch profile may lower, and on which branches) and `optionalGates` (the gates an app may switch off for the whole app) | `check loosening`; `starci app`, which hands `branchProfiles` to @starci/hfs |
| [security.yaml](security.yaml) | the secret scan: sops envelopes per profile, `neverRead`, exceptions, and `secretKeys`, the keys the CLI's secret loader may read | `check secrets`, `release push`, the secret loader |
| [uat.yaml](uat.yaml) | the image and the bounds of one browser walk | `starci uat run` |

The exceptions of `loosening.yaml` and `security.yaml` name this repository's own files: a run over any other repository has
none, and a project carries no policy file of its own. What an app may lower or switch off is
[project/lint.md](../project/lint.md).

A change goes through three tiers, and the authority of who runs which is [authority/README.md](../authority/README.md).

| tier | when | runs |
|---|---|---|
| 1, a branch | every edit on any branch or worktree, by any role | at most a fast typecheck or lint of exactly the touched files |
| 2, a wave | once a batch lands on one tree, before it moves to main | one scoped round on the merged tree, its scope written first |
| 3, CI | after the push | the full suite; on the harness, after a green dev, the train to main, then the npm publish of new package versions and the back-merge |

Package and Grammar edits follow [authority/packages.md](../authority/packages.md). Heavy work runs once, as late as it can
and on the most merged tree there is: a check a later tier runs anyway is not run earlier, and running everything by default
is a defect.

## Tier 1: a branch

Every edit on a branch is code, then at most one fast check of what it touched, then a commit and a hand-off.

1. Make the scoped change in your own worktree.
2. At most a typecheck or a lint of exactly the files you touched, and only when they are TypeScript or a linted file.
   The cheapest command that covers them wins; with nothing to type or lint, run nothing. On an app branch with a branch
   profile ([project/lint.md](../project/lint.md) PROJECT-LINT-2) a finding the check marks report-only is read and never
   chased: you fix every finding of a blocking gate, every `LINT_RATCHET_RAISED`, every `LINT_NEW_CODE_FINDING` and every
   `COVERAGE_NEW_CODE_BELOW`, so a file you touch keeps no more lint findings than it had and the lines you changed are clean
   and covered. An app branch forks from `dev` and merges back into it, never into `main`
   ([project/branches.md](../project/branches.md) PROJECT-BRANCH-1).
3. Commit only your paths and name the branch to whoever merges it ([authority/README.md](../authority/README.md) "Roles").
   In a checkout another agent shares, commit only your paths, through a temporary index (`GIT_INDEX_FILE`), never the
   shared index.

The harness's cheap state checks, `check secrets` and `check loosening`, belong here too: they read text and never build.

A branch runs no tests, no coverage, no build, no DNA measurement, no full lint and no full typecheck. It never runs an
integration, e2e or contract suite either, unless the task names one: those run on request only (R12,
[project/cicd.md](../project/cicd.md) "Triggers and what runs"). The one build a branch takes is the one that publishes a
package edit to the local registry ([authority/packages.md](../authority/packages.md)). A branch never runs its own `npm ci`
or `npm install` where a matching shared install exists: it reuses the shared install for the same inputs.

Running everything by default blocks the host's CPU and memory for every other lane and proves nothing the wave or CI does
not prove again. A test the change needs is written on the branch and run by CI.

## Tier 2: a wave

A wave is one scoped round on the merged tree before a push. Merge ready branches first and run one round for the batch.

Before any command, write the scope decision, and keep it beside the run (the handoff's evidence, the merge commit body,
the release record):

1. **Diff:** `base..head` of the round.
2. **Changed files** in that range.
3. **Reach:** their reverse imports, plus what depends on them without importing them: generated files (database types,
   the GraphQL schema, i18n catalogs), migrations to types and integrations, schemas, catalogs and contexts a check reads,
   templates and configuration.
4. **Commands:** the exact commands with their file or suite lists: the lint and typecheck of the reached files, the
   tests related to the changed files, the named integration proofs, the specs of a CLI change and its run against a
   scratch repository (CONTRIBUTING.md CONTRIB-1).
5. **Skipped, and why:** every check left out and the tier that covers it.

Choose the cheapest command that covers the scope and run independent commands in parallel. Run the full set only when
the reach is everything. Reuse green rows whose inputs have not changed. Repair failures and rerun affected rows and their
dependents.

## Tier 3: CI

CI is the critic. After a green wave is pushed to main, CI runs the full suite: unit tests with coverage, build, Sonar. On
the harness CI also moves main: a green `ci` run of dev starts the train
([.github/workflows/promote.yml](../../.github/workflows/promote.yml), `starci release promote`), which runs
`starci check --release` on dev's tip and fast-forwards main to it through `release push`'s judgements, so a green dev reaches
main, npm and back into dev with no human step ([project/branches.md](../project/branches.md) PROJECT-BRANCH-3 item 4). The
Grammar has no proof job: it carries no tests and no shots and is proven by its code, its stories and its contract, read in
review ([ui/proof.md](../ui/proof.md) GRAMMAR-NO-TESTS). A newer push cancels the run still going on main (the new run tests
the whole tree); a cancelled run is not green and not red, `starci check ci` reports it `cancelled`. The workflow
[.github/workflows/publish.yml](../../.github/workflows/publish.yml), never cancelled, then publishes every package version
not on npm yet whose own jobs were green, from the tarballs those jobs packed, and moves, tests and publishes the CLI, so the
push that carries a bumped version is the act of publishing ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20 owns the jobs,
which checks gate each, the refusals, the fallback and the secret). A failed publish makes its commit red for
`starci check ci`; the next push publishes whatever is still missing. publish.yml's back-merge job then brings main back into
dev. A failed train, publish or back-merge reaches the owner's channel as a failure to fix (.config.example/telegram.yaml `release`). Which
suites each profile's CI runs is `ci` of [quality.yaml](quality.yaml); the workflows are
[.github/workflows/ci.yml](../../.github/workflows/ci.yml) and publish.yml.

After a red CI, prioritize a fix scoped to the checks `starci check ci` names. Other work continues while the fix runs, and
main, the next push and the next goal keep moving. Only the actions `requireCi` lists wait for a green CI.

## Where a gate runs

- **`runtime` list**: `starci check run`, run before a push, scoped to what changed, each process bounded by `stepTimeoutSeconds`. It widens to every package when the diff touches an app-wide
  configuration file every side reads (the root paths of the app-root declaration, manifest, lockfile and tool-config
  slots of [hfs/slots.yaml](../hfs/slots.yaml) and any canon tool's config file, `cli/src/core/check/scope.ts`), so each
  side's lint config loads and lints its whole package, and such a widened run is judged against the same run at its base,
  with existing findings recorded separately (`cli/src/core/check/base-findings.ts`). Each package is judged against its workspace
  dependencies as a consumer sees them: before its typecheck and lint, every dependency in its workspace (npm, yarn or
  pnpm), transitively and dependencies first, whose manifest entries (`exports`, `main`, `module`, `types`) name a file not on disk is
  restored from the build cache under its content key or built with its own `build` script. A dependency that cannot be
  built is red with `CHECK_WORKSPACE_DEP_BUILD_FAILED` naming it, and holds the steps of the packages that import it
  (`cli/src/core/check/workspace-deps.ts`).
- **`ci` list**: CI runs it on main after the push. Nobody waits for it, except the actions `requireCi` lists, which refuse `CI_NOT_GREEN` unless the CI of their commit is green.
- **The app's own scripts**: hooks and CI steps the app wires (format check, stylelint, `starci app check`, green only with zero
  error findings that the branch profile does not report), each under the
  branch profile of the branch it judges ([project/lint.md](../project/lint.md) PROJECT-LINT-2). The harness does not call them; they run in the app's CI.

An app may switch gates off for the whole app ([project/lint.md](../project/lint.md) PROJECT-LINT-4); every gate a row below names but hfs, secrets and db is then the app's to run.

A profile picks its two gate lists and its canon stacks. A project names it in its `hfs.json` (`"policy": "<profile>"`); without one, `defaults` of `quality.yaml` chooses by the kind of tree, and `starci doctor` prints the profile and why. A gate name the CLI does not implement is refused when the file is read. `be` and `fe` are a side repository's, `app` a one-repository
app's (both sides), `lib` and `runtime` carry no canon. A workspace root is never typechecked as one project: the
`typecheck` gate skips it and checks each member against its own `tsconfig.json`.

## Packages and gates

| machine | side | profiles | runs at | kind of fact |
|---|---|---|---|---|
| gate `secrets` | any | all | runtime (and `release push` on the pushed range) | no credential or unsealed secret in the tree; configured by `contexts/checks/security.yaml` |
| gate `loosening` | any | all | runtime, over the whole tree | no inline disable, ts escape, skipped or focused test, swallowed failure or widened allowlist; exceptions only in `contexts/checks/loosening.yaml` |
| gate `canon` | each changed package | `be`, `fe`, `app` | runtime | the package depends on its stack's canon package for every tool it configures, and the tool's config names it |
| gate `typecheck` | each changed package with a `tsconfig.json` | all | runtime | the strict flags of `@starci/tsconfig` hold; types compile |
| gate `lint` | each changed package with an ESLint config | all | runtime, over the changed files | whatever that package's ESLint config enables: the canon below, plus the grammar lint on the front end |
| `@starci/eslint-canon-be` (enforcer `eslint-be`) | be | `be`, `app` | through `lint` | slot placement, tier direction and imports, naming, typing, persistence and transaction shape, error families, test shape, size budgets; reads [hfs/slots.yaml](../hfs/slots.yaml) |
| `@starci/eslint-canon-fe` (enforcer `eslint-fe`) | fe | `fe`, `app` | through `lint` | the universal front-end law: slots, imports, function shape, i18n, the one library per concern of [stack/fe.yaml](../stack/fe.yaml), budgets; it names no grammar component |
| grammar lint (enforcer `eslint-grammar-core`, the kind of every `starci-grammar/` rule; the rules are in `@starci/eslint-grammar-common`, which each grammar's lint package extends) | fe | `fe`, `app` | through `lint`, inside the app's ESLint config | calls to the selected grammar's component API: names, props, variants, sizes, tokens |
| `@starci/stylelint-canon` (enforcer `stylelint`) | fe CSS | `fe`, `app` | `canon` checks the wiring; stylelint itself runs in the app's scripts | grammar tokens only; brand values only in the brand file |
| `@starci/prettier-config` | both | `be`, `fe`, `app` | `canon` checks the wiring; the format check runs in the app's scripts | layout of the source text |
| `@starci/jest-preset` | be | `be`, `app` | `canon` checks the wiring; the unit specs run in CI (`unit`), the world layers on request only, on a local machine (R12) | the unit test kit and its doubles |
| app CLI `@starci/hfs` (enforcers `hfs`, `machine`) | the app root and both sides | apps | the app's scripts and CI (`starci app check`) | the tree against the slot manifest, `hfs.json`, generated contracts, catalogs, the import graph |
| gate `sonar-new-code` (enforcer `sonar`) | each repository | `be`, `fe`, `app` | CI | coverage, duplication (message catalogs excluded from duplication only) and issues of new code |
| gates `unit`, `build` | each repository | per profile | CI | the unit suite and the build; the integration, e2e and contract specs run in no workflow and only on request (R12, [cicd.md](../project/cicd.md) "Triggers and what runs") |

## A browser walk

A screen is walked with `starci uat run`, in the image and within the bounds of [uat.yaml](uat.yaml). The walk opens the app on
`127.0.0.1` (or `localhost`), each port named with `--forward`, never `host.docker.internal` or a LAN address, so cookies, CSRF origins
and redirect URIs behave as on the host. A test account reaches the script by variable name only (`--env`); the script never holds it
in a file, logs it or screenshots it. How a script is
written and run is [cli/README.md](../../cli/README.md#browser-walks-starci-uat-run).

## Not enforced yet

A wave's typecheck runs one `tsc` per tsconfig the changed files reach and its lint the changed files, not their reverse
imports; its scope decision names the diff, the changed files and the commands, not the reach
(`cli/src/core/check/scope.ts`). `starci check run` reuses every green row whose inputs did not change
(`cli/src/core/testing/check-reuse.ts`); no command runs it for you before a push, so that is held by review.
A package under `quality.yaml` `runtime.compilerLint` is linted by the compiler; a package with source and neither an ESLint
config nor that entry is red `LINT_CONFIG_MISSING`, and one whose TypeScript sits under no tsconfig is red
`TYPECHECK_CONFIG_MISSING` (`cli/src/core/check/scope.ts`).
