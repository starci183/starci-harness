# Project

What a StarCi project is, how a piece of product work travels from a goal to a settled commit, and where to read
for each kind of task. It is product-agnostic: a product's own concepts and brand are its `.starciwork`, never this folder. It links each fact to its owner and restates none: how the harness finds a project and where its
state lives is [contexts/harness/state.md](../harness/state.md) ("How a project is found", "Where state lives").

## PROJECT-1 A project is one app root that declares its sides and holds the Work of each

A StarCi project is one **app root**: the git repository that owns `.starciwork/` and `hfs.json`. Its code has up to
three sides, each optional and declared under `sides` of `hfs.json`: the back end (`be`, its apps under `be/`), the
front end (`fe`, its apps under `fe/`) and the root workspace packages (`packages`, declared `"packages": {}`, the
npm workspace `packages/*`). Any non-empty set of them is a project: a back end without a front end, a front end
without a back end, a package library alone. A side's checks run only when it is declared, a verb that works on one side (`app emit`, `app db`, `app world`,
`app add` of a back-end or front-end noun, `app stack build-args`, `app check --side`) refuses a project without it
(`SIDE_NOT_DECLARED`, `runtime/scripts/hfs/side-gate.mts`), and a rule that joins two
sides (the fe wire generated from the be contract, `sides.fe.reads` of `be/contracts/`, the fe workspaces of the
root manifest) applies only when both are; a declared side whose folder tracks nothing, a tracked `be/`, `fe/` or
`packages/` of an undeclared side, and a `reads` of an undeclared side are refused (R399, HFS_DECLARATION_INVALID;
owner: `@starci/hfs` `runtime/scripts/hfs/project-sides.mts`); `starci app sync --execute` writes the declarations an existing app
lacks (`"packages": {}` for a tracked `packages/`, the stack's `sides` field; `sync/declared-sides.mts`). `starci app scaffold <name> --without <side>` writes
only the declared sides, for every set that holds be; a set without be (fe alone, packages alone, fe and packages) is
lawful but has no starter yet and is refused `HFS_SCAFFOLD_SIDES`, since its stack declaration, test world and
contract source would be the back end's. Open gaps of a project without be: a front end without a back end reads its
contract as a pinned copy of another repository's committed contract file, kept in the app and refreshed by a
verb, never typed by hand (not built: no slot, verb or check holds it yet); a packages-only project is an app whose
root workspace packages are its whole product (no rule forbids it), unlike the `@starci` packages of the harness
repository, which `starci pkg` edits and CI publishes ([authority/packages.md](../authority/packages.md)). The sides
are laid out in one of two ways:

- **One repository.** `be/`, `fe/` and `packages/` are folders of the app root, and every root file (manifest,
  lockfile, CI, hooks, `.starciwork`, `.starcistacks`) lives once at the root ([anatomy.md](anatomy.md) owns the
  tree; the paths are slots of [hfs/slots.yaml](../hfs/slots.yaml)); the stack declaration states the same sides
  ([stacks.md](stacks.md) PROJECT-STACKS-2).
- **One repository per side.** The app root is the repository whose `.starciwork/workspace.yaml` lists the others
  by `{role, name}`; each side repository carries its own `hfs.json` and canon but no `.starciwork`.

Either way the app root holds the Work of every side: the concepts and the brand an fe screen follows live in the app
root's `.starciwork`, never in the fe repository. A side repository is still its own harness project (its own git common
dir, so its own ledger), so one task changes one repository: an fe code change and the concept change that follows it
are two tasks.

`hfs.json` holds the choices an app makes once ([hfs/README.md](../hfs/README.md) owns its keys):

| choice | where | effect |
|---|---|---|
| sides | `sides`, a non-empty subset of `be`, `fe`, `packages`, and `nivoos` (the business packages of `packages/`) | which folders the project has and which checks run (above); `nivoos` is [business-repo.md](business-repo.md); `desktop` (a Tauri shell around a front-end app, folder `desktop/`) is [desktop.md](desktop.md) |
| contract | `sides.be.apps[].contract`, `graphql` (when absent) or `rest` | the api app's default door ([code/be/transport.md](../code/be/transport.md) BE-TRANSPORT-1) |
| boot entry | `sides.be.apps[].boot`, `{ module?, export?, factory?, env?, timeoutMs? }` | the composition root a command of the app boots, which the wiring gate composes without listening ([code/be/injection.md](../code/be/injection.md) BE-INJECTION-6) |
| edition | `edition`: an app has one edition, and any value is ignored with the warning HFS_EDITION_DEPRECATED (R212) | nothing, [edition.md](edition.md) |
| grammar | `sides.fe.grammar` | which grammar package and grammar lint the front end composes ([grammars](../grammars/README.md)) |
| docs sites | `docs.sites`, each `{ name, stack, locales, defaultLocale }` | the developer documentation sites at `docs/<site>/`, built with Nextra or Docusaurus in Vietnamese and English ([docs.md](docs.md), R452) |
| policy profile | `policy` | which canon stacks and gates run ([lint.md](lint.md); profiles and defaults are [policy/quality.yaml](../../policy/quality.yaml)) |

A profile left undeclared takes the default of its kind, so a side repository that is only `be` or only `fe`
declares `"policy": "be"` or `"policy": "fe"`; the key is `policy`, and any other spelling is not read.

## PROJECT-2 Work travels from a goal to a settled commit

```text
goal                 what the owner asked, read against the concepts of the folders it touches
  -> contract        the Kernel (or the inline agent) writes one task contract per slice; a workflow file orders them
  -> op              a worker does the input inside allowPaths and dry-replays its own checks
  -> clean verify    the harness rebuilds HEAD plus allowPaths on a clean checkout and replays every check
  -> settle          green moves the branch to a harness commit of exactly those paths; red preserves and resets them
```

- **Concepts first.** A change that moves a term, a shape or a rule the product keeps edits its concept in the same
  change ([work.md](work.md) PROJECT-WORK-7); code and tests never redefine a concept. The commands that prove a slice
  are the contract's `checks.extend`, beside the checks its op file holds as base.
- **Contract.** Its shape, presets and refusals are `starci explain` (`contract new`, `contract check`) and
  [README.md](../../README.md) "How it works"; a docs task names a scope inside `.starciwork` as its allowPaths, never the
  whole tree. A project whose clean checkout lacks generated code (GraphQL types, catalogs)
  declares the commands that produce it in the contract's `context.setup`; the clean verify runs them after install
  and before the checks, so a green never depends on a file only the worker's checkout had.
- **Op and verify.** The worker brief is the worker procedure of [ops/ops/README.md](../../ops/ops/README.md) followed
  by the label's op file; checks cover only what the task
  changed, and the full suite is CI's after the push.
- **Settle.** The harness writes no Work at settle; who writes which part of `.starciwork` is PROJECT-WORK-5 in
  [work.md](work.md).

## PROJECT-3 An app's shared code lives in root workspace packages

An app keeps the code its sides share as workspace packages at the app root, under `packages/` (root `workspaces` lists
`packages/*`): a root package is any folder `packages/<name>/` that holds a `package.json` and a `src/`, whatever its name, and
it is the app's own code ([hfs/slots.yaml](../hfs/slots.yaml) slot `app.packages`; the harness writes none). Once one exists,
`starci app sync` renders the managed `build:modules` script that builds every library workspace hfs admits (`fe/packages/*` and `packages/*`, LIBRARY_WORKSPACES of `rules/monorepo.mts`), turbo ordering the dependencies first, so a hand edit of it is drift.
A root package has no jest config of its own: the managed `be/jest.config.js` names every root package, so the back end's unit run (`npm test`, `app check --gate test`, the CI
shards and their merged coverage proof) runs its specs and measures its logic, everything below its `src/` but its barrels, its type modules (`*.types.ts`, `*-types.ts`, types only)
and the slots the project opts out with a reason ([lint.md](lint.md) PROJECT-LINT-3), at the bar of its coverage tier (BE-TEST-13), inside the Sonar and Codecov scope.
A package is compiled for jest with its own `packages/<name>/tsconfig.json` (its `extends` chain read, path options dropped, the unit options on top) when that file exists, and with the back end's options (`@starci/tsconfig/be.json`, `experimentalDecorators` among them) when it does not; the preset reads the tree when jest loads the config and gives each such package its own `unit` project with the same roots and rootDir, so a package that writes standard decorators compiles as it does under `tsc`, and the rendered `be/jest.config.js` is the same for both kinds (nothing to drift). No other tsconfig file (`tsconfig.build.json`, `tsconfig.spec.json`) is read.
The sides import a root package by its package name through the `exports` of its manifest and never
past them (`ARCH_INTERNAL_IMPORT_OUTSIDE`); no side config reaches `packages/`, so `starci app sync` renders the app root's
`eslint.config.mjs` (slot `app.packages-lint`) whenever a root package exists, and `starci app check --gate lint` runs it as a third
scope, on its own: a side whose linter does not complete is a tool error of that side and the packages are still judged, `--side packages`
limits the gate to them and the managed CI lints them in a job of the lint matrix beside `be` and `fe`. The scope applies the front-end canon and the Grammar lint to every `.tsx` file of a
package and to the slots the project declares `lint: "fe"` for it (`ext/manifest.json` `packages`,
[lint.md](lint.md) PROJECT-LINT-3), and the back-end canon to every other file of `packages/<pkg>/src/**`; the first slot that holds a file
decides, and the harness knows no folder name of a package, each with the rules of
its side over the package view of the app root. A package cannot import the app's owners, so the vocabulary those rules ask of a side
it declares for itself in the `starci` key of its manifest: `outcome`, its one result union (FE-ERROR-2), `{ "name", "file" }` with the file
under its `src/` (`readPackageContract` of the package view). Its errors derive from `DomainError` of `@starci/common` (BE-ERROR-1), which
needs no declaration; a manifest that still declares `errorBase` stops the lint. The
project-graph rules judge the side folders and not the packages. A package authored with the nivoos SDK is a root package the project declares under `sides.nivoos` and is judged by its own lint profile and check ([business-repo.md](business-repo.md) PROJECT-BUSINESS-1).

## Where to read for a task

Every task in an app reads, before its own row and before any code: the app's `.starcistacks/application-stacks.yaml` WHOLE (the gates
it declares off with their reasons, its components, environments, ports, tunnel, secret members and backing services), the
`.starcistacks/<env>/<stack>/README.md` of each unit it touches, then `.starciwork/concepts/README.md`, the `conventions` concept and the
concept of every folder it touches. A task that contradicts a declaration stops and asks the owner ([harness/rules.md](../harness/rules.md)
rule 10).

| task | read, in order |
|---|---|
| write code (be or fe) | [code/README.md "Read for a coding task"](../code/README.md#read-for-a-coding-task), which starts with the anatomy slice of the side (`anatomy-<side>.md`) and opens this file and [lint.md](lint.md) on demand → the files the contract names |
| change UI | [project/gallery.md](gallery.md) PROJECT-GALLERY-7 (the approved canvas page comes first) → [contexts/ui](../ui/README.md) and the app's grammar ([grammars](../grammars/README.md)) → the brand record ([work.md](work.md)) → [code/fe](../code/fe/README.md) → [lint.md](lint.md) |
| write or change the product's Work | [work.md](work.md) → the concept catalog `concepts/README.md` and the concepts it lists |
| write or change the Master Plan; map its rules to the gates | [master-plan-record.md](master-plan-record.md) PROJECT-MASTER-PLAN-1 → `starci app master-plan` (PROJECT-MASTER-PLAN-3) |
| run, stand up or deploy an environment | [stacks.md](stacks.md) → the edition file ([edition.md](edition.md)) |
| keep an image, a video or a prompt of the app; run its own MinIO | [statics.md](statics.md) |
| write or change an app's docs site | [docs.md](docs.md) → the sources each page documents (the packages, the command lines, `.starciwork/concepts`) |
| add a gate or a rule | [lint.md](lint.md) PROJECT-LINT-1 → [packages/README.md](../../packages/README.md) or [policy/](../../policy/) |

## Files

| file | holds |
|---|---|
| [README.md](README.md) | this map: what a project is, the life cycle, where to read |
| [business-repo.md](business-repo.md) | the business repository: one app, its nivoos package (agents, workflows, cells, brain, accounts, seed) and its seed standard; the `sides.nivoos` declaration, the SDK authoring lint profile and the `nivoos package check` step (PROJECT-BUSINESS-1, R436) |
| [desktop.md](desktop.md) | the desktop app: a Tauri v2 shell that loads the deployed web app (macOS, Windows, Linux), its `sides.desktop` declaration, the rendered `desktop/` tree, `starci app desktop` (init, doctor, build, dev, keygen), the release workflow and the CI secrets for signing (PROJECT-DESKTOP-1..4, R444) |
| [docs.md](docs.md) | the developer documentation sites of an app: `docs/<site>/` declared in `hfs.json` `docs.sites`, the two stacks (Nextra 4, Docusaurus 3) and the files each needs, the two locales page for page, each site its own npm project, content from the app's own sources, no harness context of its own (PROJECT-DOCS-1..6, R452) |
| [anatomy.md](anatomy.md) | the tree of an app root and its sides, and what each part is for; its generated slices `anatomy-<side>.md` (the app root and one side) are what a task of that side reads |
| [index.md](index.md) | generated: every file of `contexts/` with its size, first sentence, sections and ids, which a Kernel reads instead of the whole tree |
| [lint.md](lint.md) | each canon package and gate: where it applies and what kind of fact it enforces; the facts no machine checks yet |
| [check-cache.md](check-cache.md) | the committed result cache in `.starcistacks/cache/` (proposed): when a run is full or incremental on a host and in CI, the fingerprint, trust, which step reuses what |
| [branches.md](branches.md) | the two long-lived branches of an app, `main` and `dev`, and how the pre-push hook holds them (PROJECT-BRANCH-1) |
| [gallery.md](gallery.md) | the screenshot gallery every app carries: one folder per screen with its three shots and an `explain.md` that says why each region is drawn that way, links and flows between screens, the port, and the bugs the gate and the gallery flag (PROJECT-GALLERY-1 to 3) |
| [brand.md](brand.md) | the brand sheet `.starcistacks/brand/` (name, colour token names, voice, the illustration concept and its versioned `basePrompt`, reference images), scaffolded once and edited by the app; every image prompt is basePrompt + subject and every design or image brief reads the folder first (PROJECT-BRAND-1 to 3) |
| [cicd.md](cicd.md) | the delivery pipeline every app's `.github/` gets (proposed): triggers, checks, one attested image build, the automatic Swarm deploy with migrations, verification and rollback, records, gates |
| [stacks.md](stacks.md) | how an app runs: the `.starcistacks/` shape against project values, the dev and vps environments, ingress, sealed custody, the operations with their safety rules, local-run rules |
| [statics.md](statics.md) | the repo-owned media of an app: the `statics/` folder and its keys, the storage service, its `storage-init` provisioning and the condition under which every project ships its own MinIO, serving, production |
| [master-plan-record.md](master-plan-record.md) | the Master Plan `.starciwork/master-plan.yaml`: nine layers of decisions, a reason and always/never rules (R449), the layers each op's brief carries and the stop-and-ask procedure, and the enforcement report of `starci app master-plan` (PROJECT-MASTER-PLAN-1 to 3) |
| [work.md](work.md) | the `.starciwork` tree and the product's concepts, who writes what, the lanes of the brand and the environments |
| [edition.md](edition.md) | what the one app edition runs (backing services, patterns, infrastructure, deploy targets, CI, Work), each linked to its owner |
