# Lint and gates over a project

Which machine judges which kind of fact in a project, where it runs, and which standard facts no machine judges yet.
What each rule flags is its own documentation (the package's rule, the gate's code); this file only places them.
Profiles, tiers and gate configuration are [policy/quality.yaml](../../policy/quality.yaml), the canon package of each
stack is [policy/canon.yaml](../../policy/canon.yaml), the packages are [packages/README.md](../../packages/README.md),
and the laws with their enforcers are [hfs/rules.yaml](../hfs/rules.yaml).

## Where a check runs

- **Runtime tier**: `starci check run` before a push, scoped to the changed packages below. It widens to every package when the diff touches an app-wide
  configuration file every side reads (the root paths of the app-root declaration, manifest, lockfile and tool-config
  slots of [hfs/slots.yaml](../hfs/slots.yaml) and any canon tool's config file, `cli/src/core/check/scope.ts`), so each
  side's lint config loads and lints its whole package, and such a widened run is judged against the same run at its base,
  with existing findings recorded separately (`cli/src/core/check/base-findings.ts`). Each package is judged against its workspace
  dependencies as a consumer sees them: before its typecheck and lint, every dependency in its workspace (npm, yarn or
  pnpm), transitively and dependencies first, whose manifest entries (`exports`, `main`, `module`, `types`) name a file not on disk is
  restored from the build cache under its content key or built with its own `build` script. A dependency that cannot be
  built is red with `CHECK_WORKSPACE_DEP_BUILD_FAILED` naming it, and holds the steps of the packages that import it
  (`cli/src/core/check/workspace-deps.ts`).
- **CI tier**: after the push, on main. Nobody waits for it unless `requireCi` lists the action.
- **The app's own scripts**: hooks and CI steps the app wires (format check, stylelint, `starci app check`, green only with zero
  error findings that the branch profile does not report), each under the
  branch profile of the branch it judges (PROJECT-LINT-2). The harness does not call them; they run in the app's CI.

An app may switch gates off for the whole app (PROJECT-LINT-4); every gate a row below names but hfs, secrets and db is then the app's to run.

A profile picks the tiers' gates and its canon stacks. `be` and `fe` are a side repository's, `app` a one-repository
app's (both sides), `lib` and `runtime` carry no canon. A workspace root is never typechecked as one project: the
`typecheck` gate skips it and checks each member against its own `tsconfig.json`.

## Packages and gates

| machine | side | profiles | runs at | kind of fact |
|---|---|---|---|---|
| gate `secrets` | any | all | runtime (and `release push` on the pushed range) | no credential or unsealed secret in the tree; configured by `policy/security.yaml` |
| gate `loosening` | any | all | runtime, over the whole tree | no inline disable, ts escape, skipped or focused test, swallowed failure or widened allowlist; exceptions only in `policy/loosening.yaml` |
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
| gates `unit`, `build` | each repository | per profile | CI | the unit suite and the build; the integration, e2e and contract specs run in no workflow and only on request (R12, [cicd.md](cicd.md) "Triggers and what runs") |

## Facts no machine checks yet

Reviewers check these standard facts, which live only in knowledge.
Each leaves this list the day a machine checks it.

- **Pattern rules held by review.** Every rule of [code/](../code/README.md) whose `Enforced by:` line says review
  only, wholly or for one side or part (that line is the one statement of it, never listed here), and the review
  obligations CODE-REVIEW-1 to 7 of [code/README.md](../code/README.md#review-obligations), which no machine can
  decide.
- **Interface decisions.** Which component, rank, ramp step, state coverage and composition a screen uses
  ([contexts/ui](../ui/README.md)); [ui/proof/thresholds.yaml](../ui/proof/thresholds.yaml) holds the numbers a
  proof gate would read, and no gate of this repository runs it.
- **Work record shape.** The schema and fields of a brand record of [work.md](work.md); no check reads
  them beyond the paths slots `app.starcistacks.concepts` and `app.starcistacks.writing` admit.
- **Who writes which part of the Work.** PROJECT-WORK-5 in [work.md](work.md), held by review.
- **The `hfs.json` profile key.** Its spelling and default are PROJECT-1 in [README.md](README.md); no check refuses
  a profile under another key.
- **Pins.** That an app's `@starci/*` and shared dependencies sit at the versions of [stack/pins.yaml](../stack/pins.yaml):
  no harness gate compares them (`starci app check` compares them with the copy @starci/hfs bundles, and `starci-harness`
  with the version of the CLI that runs it).
- **A unit spec beside every logic-role file, over the whole tree** (R47, R281): the pre-commit check holds new files, and
  eslint and coverage the tree, gates PROJECT-LINT-4 lets an app switch off while its product is not settled.
- **A pinned previous copy of a published contract** (R177): whether a contract is published is not in the tree.
- **A concept for every folder a task touches** (PROJECT-WORK-7 in [work.md](work.md)): no law requires one.
- **A CHANGELOG section per published package** (CONTRIB-20): `release cut` refuses a tag without its section, `release publish` asks a package for none.
- **A gallery shot per UI round** (R395): nothing couples gallery coverage to a UI change.
- **The setup commands of a contract.** That a contract carries them (PROJECT-2 in [README.md](README.md)) is its
  author's duty; the clean verify only shows their absence as a red check, and the project keeps no persistent list
  of them yet.

## PROJECT-LINT-1 A fact a machine can decide moves to the machine

A fact of a broad recurring class that a machine can decide (CONTRIB-10) is checked once by the machine that owns it.
A check of a law that requires something to exist refuses its absence as well as a wrong one: a check that judges only what
exists lets work pass the law by not making the thing, or by putting it elsewhere.
PROJECT-LINT-8 assigns code patterns and front-end checks to lint and checks, and back-end behaviour to tests. A rule moves into the package or gate that owns
its kind (the placement test of [code/fe](../code/fe/README.md#fe-rule-ownership-the-placement-test-puts-each-requirement-and-its-check-with-one-owner) decides
which), its law is added to [hfs/rules.yaml](../hfs/rules.yaml) with the enforcer, the pattern section cites the rule
id in its "Enforced by" line, and the fact leaves the list above in the same change. Knowledge then states the reason
only; it never keeps a second wording of what the rule flags, and a gate never carries a fact knowledge still argues.

## PROJECT-LINT-2 A branch profile lowers only the polish gates

An app's product branch is `dev` ([branches.md](branches.md) PROJECT-BRANCH-1), and its `.starcistacks/application-stacks.yaml` may give it a branch profile: per gate
`blocking`, `report` (the gate runs, diff-only against the warm cache as always, prints its findings and writes its records,
but its findings never count toward the verdict) or `off` (not run). A gate the profile leaves out blocks.

```yaml
branches:
  dev: { gates: { lint: report, sonar: report } }
  "ui/*": { gates: { lint: report, sonar: report } }
```

A key is a branch name or a **branch pattern** that covers the feature branches merging into `dev` (`ui/*` covers `ui/3`): a
literal first segment, then `/` and segments in which `*` stands for any characters but `/`, as in a GitHub push filter. A
pattern never starts with `release/` (the release candidates run the release's checks), and one that matches the default
branch is refused like naming it. A branch takes its own entry, else every pattern that matches it, merged gate by gate to
the stricter mode. The branch name alone decides, so a hook and CI agree; an upstream or a merge target never does.

- **What may be lowered.** Only the polish gates `lint`, `sonar` and `codecov`, on a branch `branchProfiles` of
  [policy/loosening.yaml](../../policy/loosening.yaml) allows. `hfs` and the safety gates `types`, `wiring`, `db`, `secrets`,
  `format` and `test` block on every branch, and the default branch (`main`, `master` or `ci.github.defaultBranch`) is never
  declared, by its name or by a pattern that matches it: it always runs the full gate. A declaration that breaks either is `HFS_BRANCH_PROFILE_INVALID` (R378), a hard
  blocker, and lowers nothing.
- **Which profile a run is under.** The branch the run judges chooses it, automatically: in CI a pull request into the default
  branch (`GITHUB_BASE_REF`) runs the full gate, any other pull request is judged as its source branch (`GITHUB_HEAD_REF`) and
  a push as its branch (`GITHUB_REF`); the managed pre-push hook names `main` itself (`STARCI_JUDGED_BRANCH`) for a push of `main` or a release tag; elsewhere the checked-out branch. `starci app check --profile` prints it (`branch profile dev`, or
  `branch profile ui/* (a pattern covering ui/3)`), with one `--gate` only that gate's mode (`packages/hfs/runtime/scripts/hfs/branch-profile.mts`). `starci app check`, the managed
  pre-commit and pre-push hooks and the rendered CI all take it: a push to `dev` runs the reduced CI (the lint job reports,
  the Sonar analysis and the Codecov upload of a reported gate run without the quality gate judging), and a pull request into
  `main` runs the full gate. Each gate a profile does not keep blocking prints one notice naming the branch profile.
- **The lint ratchet.** Where lint reports, a commit never adds lint findings to a file it touches: each touched source file
  has no more ESLint error findings than at the base (the parent commit for the pre-commit hook, `starci app check
  --ratchet`; for the pre-push hook and CI the merge-base with the pushed range or the remote branch, else `HEAD^`), and a new
  file has none (`LINT_RATCHET_RAISED`, R379, an error finding). The range ratchet trusts the lint records first, as every
  family trusts the warm cache: a touched file that the committed cache at the base and this run's
  lint records both hold, with no rule's count risen, is settled without a child, so a first push of a profile branch, whose
  base is far back, does not lint the whole diff twice. Every other file has both versions linted through the side's installed
  config, in children of at most `RATCHET_TEXTS_PER_CHILD` texts (`packages/hfs/lint/ratchet.mts`), so the heap of one child
  stays bounded; the run prints how many files the records settled and how many were linted. The findings a file already
  carried stay report-only.
- **New code is never loosened.** A profile lowers old debt only. Where a profile reports lint or sonar, the lines this branch changed
  since its merge-base with `main` (the `git diff -U0` of the merge-base with `origin/main`, else `main`, to the work tree, the diff the
  Sonar new-code prediction reads: `newCodeSince` in `packages/hfs/cache/app-families.mts`) are judged as `main` judges them
  (`packages/hfs/cache/new-code.mts`, R387, both plain errors the profile never marks report-only):
  - **Lint.** An ESLint error finding on a changed line is blocking `LINT_NEW_CODE_FINDING`, listed in place of its report-only
    entry; a finding on an untouched line stays report-only. The lint ratchet above stays.
  - **Coverage.** The predicted new-code coverage of the changed lines (`check-cache.md` "Sonar and Codecov", computed from the unit-spec
    records of this run) below the minimum `newCode.coverage.minPercent` of the Sonar gate `main` enforces
    (`packages/hfs/runtime/knowledge/sonar-gate.yaml`) is blocking `COVERAGE_NEW_CODE_BELOW`; a change with no coverable line is
    not judged. The Sonar server's quality gate and the Codecov upload stay report-only, since they depend on servers.
  - **Local Sonar scan.** A whole `app check` runs the real scan on a profile branch as a report: findings of a family the profile
    reports never skip it, and its verdict never counts there.
- **How an agent works on a profile branch.** It fixes every finding of a blocking gate, `hfs` and the safety gates above
  all, every `LINT_RATCHET_RAISED`, every `LINT_NEW_CODE_FINDING` and every `COVERAGE_NEW_CODE_BELOW` (the lines it changed are clean and covered); it reads the findings a run marks report-only and never chases them, so a touched
  file is left with no more lint findings than it had, never cleaned on the side.
- **Promotion.** Moving `dev` to `main` is the release of [branches.md](branches.md) PROJECT-BRANCH-1: the full gate runs on it (a
  push of `main` or of a release tag is judged as `main` whatever branch is checked out, `STARCI_JUDGED_BRANCH` of the managed pre-push
  hook), and every report-only finding counts again there, so whoever promotes fixes what the full gate refuses first.

## PROJECT-LINT-4 An app may switch every gate off but the hfs ones

An app whose product is not settled may defer the quality and test work that would be thrown away. Its `.starcistacks/application-stacks.yaml` says so once, for the whole app, on
every branch (the default branch too, unlike a branch profile, PROJECT-LINT-2), with a mandatory reason:

```yaml
gates:
  lint: { run: off, reason: "the product model is not settled; quality and test investment is deferred until it is stable; hfs compliance is kept" }
  test: { run: off, reason: "..." }
```

- **Which gates.** The closed set of ids is `hfs`, `secrets`, `db`, `lint`, `format`, `sonar`, `codecov`, `test`, `coverage`, `types`, `build`, `audit`, `wiring`, `checks`, `deps`.
  The first three are the harness's own rules (@starci/hfs): `hfs` (structure, slots, stacks, naming, managed-file drift, the bypass markers, the project ext rules), `secrets` (the
  secret scan and the sealed-secret custody) and `db` (the migration shape, sealing and row-level-security rules). They are **never** switched off, whatever the declaration says. Every
  other id may be: `lint` (ESLint, the canon and grammar rules, stylelint), `format` (Prettier), `sonar` (the scan and the quality gate), `codecov` (the upload), `test` (the unit specs
  and, with them, the unit-spec guard of the pre-commit hook), `coverage` (the per-file threshold proof), `types` (the type-check), `build` (the CI-parity builds), `audit` (the dependency
  audit), `wiring` (the boot proof), `checks` (the project's own commands of `ext/manifest.json`) and `deps` (the pre-push pin check of `starci app check --push-refs`). Which side of the line a
  check is on is read from where its code lives: a rule of [hfs/rules.yaml](../hfs/rules.yaml) enforced by the structure, secrets or db run stays; a command, a tool or a threshold is the app's.
- **Gates that read another.** `test` off needs `coverage`, `codecov` and `sonar` off (they read its coverage), `lint` off needs `sonar` off (the scan imports the lint report) and `coverage` off needs
  `codecov` off; a declaration that leaves a reader on is refused.
- **One reader.** `readGateDeclarations` (`packages/hfs/runtime/scripts/lib/stack-declaration.mts`) reads the block, and `activeProfile` (`branch-profile.mts`) folds it into the mode of each gate,
  where it wins over any branch profile. `starci app check` (both `--env`, every `--gate`), the managed pre-commit and pre-push hooks (`--profile --gate lint|format|deps`), the release gate and
  the managed CI templates all read it there. A run that holds a declaration the reader refused runs the full gate and fails `HFS_GATE_DECLARATION_INVALID` (R430): an id that is no gate, one of
  `hfs`, `secrets` or `db`, a gate with no `reason` or a `run` other than `off`, a gate whose reader stays on.
- **Every reader of a managed file reads it.** What the declaration switches off, the templates leave out of the managed CI, and every hfs rule that requires a gate's step reads
  the same declaration (`declaredGatesOff`, `IDLE_JOBS` of `stack-declaration.mts`): the lint step (R13), the audit step (R269), the coverage proof, the boot proof and the sharded unit run
  of the CI standard (R301), the CI names of a service whose gate is off (R298: the Sonar token and host) and the idled jobs whose `if` is constant false (R303, in the tree and in the
  pre-commit guard). An app whose managed files are rendered for its declaration is compliant; the same step removed, or the same job idled, without the declaration is still refused.
- **Off stays visible.** Every runner prints `<gate>: off (declared: <reason>)`, `starci app check` ends with the list of gates off by declaration and never claims them passed, the release gate
  names them in its plan and in the L4 record (`gatesOff`), the rendered CI passes the job with a line that says the gate is off (or skips the job, which the verdict expects), and
  `starci app check --profile` lists every gate with its mode.
- **Release to production.** The release gate drops the rows of a gate declared off, but the `build` rows always run: an image cannot be made without a build. the deps gate always runs on a push of
  `main` or of a `v*` tag, since a pin npm cannot serve breaks the release build; elsewhere it follows its gate.
- **The default.** An app that declares nothing runs every gate. What a project may switch off at all is `optionalGates` of [policy/loosening.yaml](../../policy/loosening.yaml), which its
  overlay may narrow and never widen. A gate switched off is a decision of the app's owner, recorded in its declaration with the reason; turning it on is deleting its entry.

## PROJECT-LINT-3 A project extends the law through its ext folder

A project's own laws (the shape of one of its packages, a schema its specs follow, a naming rule of its modules, a generated file that must be
fresh) belong to the project, never to the generic harness: the harness only runs them. They live in one place, the folder `ext/` at the app
root (slot `app.ext`), with rule implementations under `ext/rules/`, and the words and business rules they hold are written in the project's `.starcistacks/concepts`. There is no
extension point inside a package: a rule reaches a package by naming its paths. Outside `ext/` a repository keeps no check, lint rule or
lint plugin of its own (R103).

Choose the evaluator before choosing a folder. Look for the same condition in the canon and in the project's manifest
(PROJECT-LINT-7). A project that needs no additional checks needs no extension.

| Evidence needed | Manifest entry | Execution |
|---|---|---|
| Tracked paths, configuration or relationships between files | `rules[].hfs` | HFS calls a function returning findings |
| A source expression, symbol or type at a particular location | `rules[].lint` | ESLint visits the matching source files |
| One computation across the project, including reproducible front-end logic | `checks[].run` | The HFS runner starts a separate Node process for the selected check |

The installed loader owns the accepted paths and entry points (R381, R402). A project script that exits the process
cannot be imported as a rule. When relocating one, update the loader, file discovery, relative paths, manifest and
cache inputs together. Verify that reading the manifest or loading an editor config never executes the script.
Keep all implementations below `ext/rules/`. One manifest declares the evaluator of each file.
Paths for imported modules are relative to `ext/`. A standalone program runs from the app root.

| Folder | Manifest field | Example value |
|---|---|---|
| `ext/rules/hfs/` | `rules[].hfs` | `rules/hfs/board-index.mts` |
| `ext/rules/project/` | `checks[].run` | `ext/rules/project/document-roundtrip.mts` |
| `ext/rules/eslint/` | `rules[].lint.file` | `rules/eslint/no-direct-http.mts` |

Use only the folders the project needs. Keep `ext/docs/` for explanations. Upgrade the loader before moving files.
API 1 can still read existing declarations in `ext/hfs/`, `ext/checks/` and `ext/lint/` during migration.
Move the file and change its declaration together, with a single entry per check.

- **The manifest declares everything.** `ext/manifest.json` (`starci/project-ext`, `packages/hfs/runtime/scripts/lib/project-ext.mts`) holds
  `api`, the extension API version the folder targets, `rules`, `checks`, `packages` and `secretTargets` (the sealed files outside the stack that `starci app secret --ext <id>` writes, [secrets.md](secrets.md) PROJECT-STACKS-5, R429). Every rule carries an `id` (`APP-SHAPE-1`), a finding `code`, a
  `severity` (`error` or `warning`), its `doc` (a file below `ext/` or an https link), `appliesTo` (app-relative globs that start at a named
  folder: the paths the rule judges) and exactly one engine:
  - `hfs`: a file of `ext/rules/hfs/` whose default export is `(context) => findings`. `starci app check` runs it over the tracked files `appliesTo`
    matches; `context` is `{ api, repoRoot, files, read }` and a finding `{ path, message, line?, column? }`.
  - `lint`: `{ tool: "eslint", file }`, a file of `ext/rules/eslint/` whose default export is an ESLint rule. The canon factories (`starciBeConfig`,
    `starciFeConfig`, `starciBePackagesConfig`) load it over the files `appliesTo` names inside their own scope, under the plugin `project-ext`,
    so the law that tool configs call only the canon factories and define no local rule still holds: a declared file of `ext/rules/eslint/` is the
    one rule file a repository may hold (`HFS_TOOL_CONFIG_LOCAL`, R16, judges the same file undeclared, and a rule file anywhere else).
- **Project checks.** Project rules and checks cover code patterns on both sides and reproducible front-end behaviour under PROJECT-LINT-8. A check that reads the whole app as a program, where a rule over files is the wrong shape (an id no file may still
  write, a generated list that must match its source, a generator's `--check`), is a file `ext/rules/project/<name>.mts` that the manifest's `checks`
  declares as `{ "id": "<kebab-id>", "run": "ext/rules/project/<name>.mts", "why": "<what it guards>" }`. In the `checks` step,
  `starci app check` runs selected programs one at a time with Node from the app root. Exit 0 is
  green. Any other exit is `HFS_PROJECT_CHECK_FAILED` (R402) naming the check, its exit and the last lines it printed, an hfs finding that
  blocks like hfs. Its verdict is never cached by default, since a check reads what it reads; a check that declares what it reads is scoped and cached: `"reads": ["<tracked file or folder>", ...]` (app-relative, no glob) and, when it compares the tree with a published ref, `"refs": ["<ref>:<path>", ...]` (for instance `origin/dev:packages/x/seed`). Its verdict is then a record of `check/build` keyed on the content of those tracked paths and of its own file, the objects the refs name, the Node major, the harness version and the lockfile; an unchanged key reuses it (green or red), a ref git cannot name (not fetched) runs the check and stores nothing, and a check that reads anything untracked (generated code, the network) must not declare reads. A project whose own package build refuses a change the gate would otherwise let through (a published version whose content changed) puts that build behind one such check, and the gate then says what its build says. Gates the app declares off (PROJECT-LINT-4) take the checks with them: `checks` off runs no project check and no nivoos package check, `types` off runs no type-check, so a defect only they find reaches the branch green. A project program no declaration names, a
  check-named file in `scripts/` or `tools/` and a package script that runs one are `HFS_REPO_LOCAL_CHECK` (R103); a package script that
  runs a declared check is the developer's shortcut to it. The finding names the loose script and the declaration to add;
  the author moves nothing blindly: a check may resolve paths from its own folder, and its `why` is the project's to write. A check that re-implements a
  canon or harness check is proposed to the harness instead.
- **Avoid duplicate package diagnostics.** A project program may rely on package ESLint only for files covered
  by a completed blocking lint. R402 supplies `STARCI_PROJECT_PACKAGES_LINT_BLOCKING=1` and
  `STARCI_PROJECT_PACKAGES_LINT_FILES`, a temporary JSON list of app-relative paths. For any other file, missing
  evidence or report-only lint, keep the blocking check. Only identical conditions may be delegated. Keep independent
  checks such as building the package. A cached verdict must respect this distinction.
- **Separate validation from execution.** A refused extension is reported regardless of path scope. Selecting HFS alone
  does not prove that a program ran. The dev level omits the heavy `checks` step (`packages/hfs/cache/fast-level.mts`).
  At full level, check the gate declaration (PROJECT-LINT-4), scope and cache record before describing the result.
  Distinguish a fresh run, a reused verdict, a skipped step and a declared-off gate.
- **What is declared must be there.** A declared rule file or check file that is not found, a rule file of `ext/rules/hfs/` or `ext/rules/eslint/` that no rule
  declares, an `ext/` folder without its manifest, a rule that throws and a finding without a path are red (`HFS_EXT_INVALID`, R381, a hard
  finding of the hfs family).
- **An extension only adds.** A rule or a manifest with any other key (an `off`, an `overrides`, a `disable`), a severity other than `error` or
  `warning`, a code the harness reports and an id or code declared twice refuse the whole extension (`HFS_EXT_INVALID`); a refused extension
  lends nothing, the check is red, and a lint run stops instead of linting without the project's law. No key of the manifest reaches a rule of
  the harness, so no extension can turn one off or lower it.
- **The API is versioned.** `api` names the extension API the folder was written for (`PROJECT_EXT_API`, 1; the `@starci/hfs` README
  "Extension API" lists what it covers). A breaking change raises the number, and `starci app check` refuses a manifest of another number with
  `HFS_EXT_API_MISMATCH`, naming the project that needs the update; until then none of its rules runs and the check is red.
- **A finding is reported under the rule's own code.** The report names the rule's `id` and its `doc` where a harness finding names its
  catalog entry; the harness's failure-code catalog holds no project code.
- **Findings go through the same policy.** An hfs rule and a project check are hfs findings: they block on every branch, like hfs. A lint rule is
  a lint finding: it follows the lint gate, so a branch profile that reports lint reports it and the lint ratchet (PROJECT-LINT-2) still holds
  it on the files a commit touches. A new rule rolls out with the ratchet: new code is clean from day one, existing findings burn down.
- **A package's slots are declared by the project.** `packages` maps a root package folder (`packages/<name>`) to `{ closed, slots }`
  (`packages/hfs/runtime/scripts/hfs/package-slots.mts`): folder slots with placeholders (`src/parts/<id>/`), the files each instance `requires`
  and `allows`, glob and file slots, and `closed` (default true: every file below `src/` belongs to a slot). A slot names the canon that judges
  its files with `lint` (`be`, the default, or `fe`): the managed root `eslint.config.mjs` hands a `lint: "fe"` slot to the front-end canon and
  the Grammar lint and leaves it out of the back-end canon. The first slot that holds a file decides, as it decides the file's place, so a
  React-free contract inside a front-end folder is a back-end slot declared before it. Every `.tsx` file of a package is the front end's whatever
  its slot; every other file of no `lint: "fe"` slot, and every file of a package the project does not declare, is the back end's. The harness
  knows no folder name of a package. hfs holds the package to them as it holds the be and fe sides to theirs
  (`HFS_PACKAGE_SLOT_MISSING`, `HFS_PACKAGE_SLOT_DISALLOWED`, `HFS_PACKAGE_SLOT_UNPLACED`, `HFS_PACKAGE_SLOTS_INVALID`, R382). A package's own
  `slots.yaml` is still read for a package the manifest does not declare.
- **A business package has its own profile.** A package the project declares under `sides.nivoos` (hfs.json) is the slot `app.nivoos-package`, whose `lintProfile: nivoos` hands its source to the SDK authoring profile of `@starci/eslint-canon-be`: the back-end canon less a short list of relaxations, each with its reason ([business-repo.md](business-repo.md) PROJECT-BUSINESS-1): among them `no-non-ascii-source`, which is not applied to the package at all because its business copy and comments are Vietnamese, and `starci app check` runs `nivoos package check` for it (`HFS_NIVOOS_PACKAGE_CHECK`, R436). The first slot that holds a file still decides: a package the project declares is never also an `ext/manifest.json` `packages` entry.
- **Package coverage follows the slots.** Every file of a package is measured in the back end's unit run at the bar of its coverage tier
  (`packages/<name>` in hfs.json `sides.be.coverageTiers`, BE-TEST-13), but
  its barrels and type files and each slot that opts out with `coverage: { none: "<reason>" }`; an opt-out without its reason is refused.
  A package no declaration names is measured whole but its barrels and type files.

Extension API 1 supports ESLint for `rules[].lint`. Stylelint uses the shared CSS canon. A project-specific
CSS check runs as a project program until a dedicated engine is available.

## PROJECT-LINT-5 A production audit exception is time-boxed and the owner's

The production dependency audit is one command, `starci app audit --omit-dev --level=<level>` (the `audit` gate of PROJECT-LINT-4; the level and `omitDev` are the app's quality
declaration, default `high` and on). It runs `npm audit --omit=dev --json`, judges the report, and fails on any finding at or above the level (`AUDIT_HIGH`). The managed CI step
`production dependency audit` and the pre-push parity (which runs that rendered step, [check-cache.md](check-cache.md#ci-parity)) are this one command, with no `continue-on-error` and no `|| true`.
A finding with no fix yet may be exempted, for a short time, by an exception:

- **The file.** `.starcistacks/security/audit-exceptions.yaml` (slot `app.starcistacks.security`, tracked), a list; an absent or empty file holds none. Each entry has exactly these keys:
  `advisory` (one exact GHSA id, no wildcard), `package` (one exact npm name), `via` (a non-empty list of package names the paths pass through), `reason` (non-empty), `approvedBy` (non-empty: the owner),
  `approvedAt` and `expires` (ISO timestamps with a zone, `2026-11-18T09:00:00+07:00`).
- **When it exempts.** An entry exempts a finding only when it is active (not expired, no longer than 14 days, no fix for the package), its `advisory` and `package` equal the finding's, and **every
  dependency path to the package passes through a package named in `via` before it** (the owner approves the routes, not the roots: `@nestjs/apollo > @nestjs/graphql > tinyglobby > picomatch`
  passes through `@nestjs/graphql`). The paths are read from `package-lock.json`, never from the audit report: the root nodes are the root package and each workspace package, and the lock tree is
  walked from their `dependencies`, `optionalDependencies` and `peerDependencies` (and `devDependencies` when the audit does not omit dev) as Node resolves it. A second walk stops at every
  `via` package: a node of the finding it still reaches has a path that touches none of them, and a node no walk reaches has a path the lock cannot resolve; either way the finding fails
  `AUDIT_HIGH`, naming the dependencies the bypassing paths come from. A finding below the level is not a finding, so an entry for it is unused.
- **What a fix is.** npm's `fixAvailable: true`, a non-major update, or a major update of the vulnerable package itself. A semver-major change of another package (npm offering to move a parent,
  often to an older major) is not a fix of this one: it does not end the exception and is printed on its `AUDIT_EXCEPTION_ACTIVE` line.
- **Codes.** Each is an error but `AUDIT_EXCEPTION_ACTIVE`.
  `AUDIT_EXCEPTION_INVALID` (the file or an entry is malformed), `AUDIT_EXCEPTION_EXPIRED` (`expires` is not after now), `AUDIT_EXCEPTION_TOO_LONG` (`expires` is more than 14 days after `approvedAt`),
  `AUDIT_EXCEPTION_FIX_AVAILABLE` (a fix of the package exists, as above: upgrade and remove the entry), `AUDIT_EXCEPTION_UNUSED` (no finding matches: remove the entry),
  `AUDIT_EXCEPTION_ACTIVE` (report only), `AUDIT_REPORT_UNREADABLE` (npm printed no report).
- **Never hidden.** Every pre-push and CI run prints one `AUDIT_EXCEPTION_ACTIVE` line per exception that exempted a finding: advisory, package, via, reason, approvedBy, expires and the days left.
- **The owner's.** An exception requires the owner's approval; `approvedBy` names the owner. An agent never adds, renews or lengthens an exception on its own: it upgrades the dependency, or reports the finding
  and asks.
- **One judge.** `starci app audit` (`packages/hfs/audit/`) reads the file; R269 only requires the step. The release gate's opt-in audit row runs the same command.

## PROJECT-LINT-6 Lint has zero errors; a rule that catches a bug is an error, a style rule a warning

The owner's decision (owner 2026-11-25): an app lands with **zero lint errors**, and a lint error is only what catches a real bug or holds
the architecture. Every rule of the canon packages (`@starci/eslint-canon-be`, `@starci/eslint-canon-fe`) ships at one level, which the
factory asserts and no repository can change:

- **error, blocks a land:** a rule whose finding is a defect or a broken boundary: un-awaited and misused promises, unsafe `any` flows, a
  non-null assertion, a non-exhaustive switch, a deprecated API, a layer import (module-layering, explicit-surface, project-graph), the thin
  feature tier (feature-thin, R203), unused code (dead exports, unused locals), and every security, data-access, transport and test-topology rule.
- **warn, reported and counted, never failing:** a pure style rule, breaking which changes no behaviour and no boundary. The closed list is
  `STYLE` of `@starci/eslint-canon-be` lib/config.ts, each entry with its reason: `@typescript-eslint/array-type`, `require-export-jsdoc`,
  `require-enum-member-jsdoc`, `require-public-member-jsdoc`, `no-restated-name-jsdoc`, `no-version-in-name`, `no-default-export`. The front-end
  canon has no style rule of its own (its one `warn`, the counting cohort `no-spacing-utility`, moves to error once apps adopt role props);
  formatting is Prettier's (`format` gate), never a lint rule.

A rule joins `STYLE` only when its finding changes nothing a user or a module can observe; a rule that catches a bug never moves to warn, and
nothing is ever `off`. The Sonar way rules are the server's conditions and stay as the scan raises them.

Enforced by: the canon factories (`starciBeConfig`, `starciFeConfig`) refuse a recommendation in which any rule is at another level than its own;
`starci app check --gate lint` fails on an error finding only.

## PROJECT-LINT-7 One condition has one check, and one capability has one owner

A condition is judged by one rule and one engine, so a finding is reported once and a removed check cannot live on in a second place:

- **The engine follows the fact.** What can be read inside one source file (code shape, imports, names, comments, test markers) is the lint
  engines' (`eslint-canon-be`, `eslint-canon-fe`, the Grammar lint, `stylelint-canon`), so an editor shows it where it is written. What needs
  the tree, a configuration, a declaration, a stack, a catalog or the whole import graph is `@starci/hfs`'s (enforcers `hfs` and `machine`).
  Sonar keeps only its own gate conditions; a stock or Sonar rule that duplicates a canon rule is listed as owned by it (`SONAR_WAY_OWNED`).
- **Split by condition.** A shared rule ID can cover separate facts. HFS can detect a missing file while ESLint checks
  calls inside an existing one. Document each input in `split`. Reporting an architecture finding in the editor does
  not require computing it twice. Only mapped findings on the lint surface are filtered by
  `architecture/surface.mts` (`LINT_ENFORCERS`). Compare both evaluators on the same input and check the final report.
  Before removing an overlap, verify file scope, enabled gates, severity and behaviour when a file is absent.
- **Prove the pattern.** Resolve bindings when a local name can shadow a global. Distinguish a property read from
  a call, a callback definition from its execution and an absent value from a defined option. Match structure where
  spelling alone is ambiguous. Exercise the rule in the tool's own suite with a violation, a valid neighbour and an
  equivalent spelling such as an alias or spread. Reuse the existing syntax tree and type information.
  Known gap: catalog ownership checks declarations. Two implementations can still match the same expression.
- **One finding code belongs to one rule**, and one check serves one rule unless the catalog's `sharedEnforcers` says why one module reports
  several rules' codes. A duplicate is resolved by keeping the better-placed check; the codes apps already name stay stable, folded into the
  kept rule as its failure codes.
- **One capability has one owner.** Checking an app is `starci app check` alone (the release gate, the lane gate, the hooks, the sync and CI
  call it with flags or families); installing, building, publishing, merging, removing a worktree and reading the check cache each have one
  module, and every other verb calls it instead of running its own copy. [harness/capabilities.yaml](../harness/capabilities.yaml) names each
  capability, its owner and the reimplementations still to fold in, a list that only shrinks.
- **The two rule catalogs agree.** [hfs/rules.yaml](../hfs/rules.yaml) and the runtime's `knowledge/hfs/rules.yaml` hold the same rules, codes
  and lint enforcers, so a check removed from one is removed from both.

Why: every earlier sweep removed duplicates by hand, and nothing declared what each check covers, so a new lane added a second check of a
condition it could not see was already judged, and a check removed from one catalog stayed in the other.

Enforced by: the dry run of `starci contexts anatomy` (`cli/src/core/contexts/anatomy-gate.ts` `oneOwnerGaps`, `catalogDrift`;
`capability-owners.ts` `capabilityGaps`), which CI and the release gate run: a rule without `covers`, two rules covering one condition or
carrying one code, an engine that does not match the enforcers, a silent `split`, an undeclared shared enforcer, catalog drift and a
capability implemented outside its owner are each red.

## PROJECT-LINT-8 Front-end checks and back-end tests

Choose the check by what it proves. Both sides keep typechecking, lint and structural checks. A file can be in the
wrong folder, use the wrong import or bypass a shared primitive while the feature still works. Lint and checks enforce
those conventions. Keep general programming diagnostics such as duplicate conditions and unhandled promises.

**Front end.** The front end has no test suite (R97, [SHARED-TEST-1](../code/shared/test.md)). Keep lint and checks
for front-end logic as well as code patterns. A rule may inspect how a client maps an HTTP failure or how a view
uses loading state. A project check may run front-end code on tracked inputs and compare its output. For example,
a check may round-trip documents through the editor, detect overlaps in a computed layout or trace a page's
sections and numerical claims to their sources. Register project checks in `ext/manifest.json` as PROJECT-LINT-3
describes. A mismatch fails the check. Keep the front end free of spec files, test scripts, runners and test dependencies.
Verify the rendered screen and user interaction through UAT and owner review.

**Back end.** Lint and checks enforce code patterns such as dependency direction, entity placement and use of the
shared clock or retry primitive. Prove business behaviour in a unit, integration, contract or e2e spec under
[BE-TEST-1](../code/be/test.md). A back-end check that runs code on a fixture and compares the result belongs in
that suite. A missing entity on a connection, a query missing its primary key, an invalid seed, a migration rewriting
published data or an API exposing a private field needs a test that exercises the relevant behaviour.

**Across the boundary.** A client can show the right message for a 403 while the server still grants access to the
wrong caller. Keep the client check. Use a back-end request with and without permission to verify the server's decision.
Finding a guard annotation in source cannot prove that the guard runs. A project check in `ext/` follows the same
boundary, even when its inputs live in a shared package.

Held by review. When splitting a mixed rule, retain its pattern checks and any front-end checks. Verify the replacement
back-end spec covers the former failure before removing the business assertion. Check the project's declared
gates (PROJECT-LINT-4) and the suite triggers (R12). When tests are off, preserve that declaration and record the
coverage gap. Keep existing protection until a replacement is verified and its execution path is agreed. Moving
a business assertion into a project script to bypass a disabled suite is outside this boundary.

## Read with

[README.md](README.md) (the profiles a project picks), [anatomy.md](anatomy.md) (the packages each gate judges),
[work.md](work.md) (the Work facts listed above), [stacks.md](stacks.md), [production.md](production.md)
(what the one edition runs), [check-cache.md](check-cache.md) (the committed result
cache of `app check` and unit coverage).
