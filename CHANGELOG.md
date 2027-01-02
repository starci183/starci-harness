# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 2.2.23 - 2027-01-03

- Changed: the CLI requires @starci/hfs@6.20.22, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: the end band of a `Board` taller than the screen can be reached with a card in hand (`@starci/grammar` 0.68.13). App follow-up: none.
- Changed: the template `account-doors.port.ts` tells no history (`@starci/hfs` 6.20.22). App follow-up: in its changelog.

## 2.2.22 - 2027-01-03

- Changed: the CLI requires @starci/hfs@6.20.21, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: a card dropped below the cards of a short `Board` stage lands in it, and the count beside a long name in a `FileTree` is whole (`@starci/grammar` 0.68.12). App follow-up: none.

## 2.2.21 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.20, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: an image can carry the commit it was built at (`@starci/hfs` 6.20.20). App follow-up: in its changelog.

## 2.2.20 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.19, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: a secondary button that stands on the grey may be grey itself (`@starci/grammar` 0.68.11). App follow-up: none; the look of a button without it stays.
- Fixed: every button of Core shows a ring under the keyboard's focus (`@starci/grammar` 0.68.11). App follow-up: none.

## 2.2.19 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.18, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: the pictures of a draft no longer say "nothing was drawn" of an open drawer or dialog (`@starci/gallery` 0.2.10). App follow-up: none.
- Fixed: a pane that folds to a drawer opens from its own side (`@starci/grammar` 0.68.10). App follow-up: none.

## 2.2.18 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.17, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: the name in a pane's head is one line with its button beside it, and a capacity line never runs through a bar's value (`@starci/grammar` 0.68.9). App follow-up: none.
- Added: a door that takes its own page only may say that it reads a cookie of its own (`@starci/hfs` 6.20.17). App follow-up: in its changelog.

## 2.2.17 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.16, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: tests leave nothing behind. The last integration, e2e or contract run removes the test databases (`@starci/test-world` 2.4.0), and the cache of jest lies in the checkout and goes with it (`@starci/jest-preset` 3.2.1). App follow-up: none.
- Fixed: a spec of the CLI starts an npm install again that never exits. App follow-up: none.

## 2.2.16 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.15, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: a message field on the grey of a page is white with one line, no longer grey on grey (`@starci/grammar` 0.68.8). App follow-up: none.
- Added: `wholeAction.isCurrent` of a `SurfaceCard` rings the card that is open now in ink (`@starci/grammar` 0.68.8). App follow-up: none.
- Added: `ButtonGrid`, buttons joined into one block of rows and columns (`@starci/grammar` 0.68.8). App follow-up: in its changelog.

## 2.2.15 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.14, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: the logos of Claude Code, Codex and Antigravity, and a menu that is a sheet on a phone (`@starci/grammar` 0.68.7). App follow-up: in its changelog.

## 2.2.14 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.13, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: a group of choices inside a choice shows what is ticked again (`@starci/grammar` 0.68.6). App follow-up: none.
- Added: a message field has a foot for who answers, and a button that opens what is chosen now (`@starci/grammar` 0.68.6). App follow-up: none.
- Changed: lists that are only read have lines between their rows, and bars that say their values stand without grid and scale (`@starci/grammar` 0.68.6). App follow-up: in its changelog.
- Fixed: `app stack status` is no longer red for a gallery nobody started (`@starci/hfs` 6.20.13). App follow-up: none.

## 2.2.13 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.12, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: `Timeline` and `Stepper` are one look, a border button may carry the plus of a new thing, and two answers share a narrow card in halves (`@starci/grammar` 0.68.5). App follow-up: in its changelog.
- Fixed: the name of a variant in `style` is no CSS (`@starci/eslint-grammar` 0.68.1). App follow-up: in its changelog.

## 2.2.12 - 2027-01-02

- Fixed: `starci lane gc` judges every worktree when the folder of one has lost its `.git`; it stopped at the first. It took over four minutes with 77 worktrees and takes under one. App follow-up: none.
- Changed: `starci lane gc` says of work that is not in `dev` whether it is half done or ready to land, how many files it brings, how many of them are in conflict and how far it is behind; a branch joined into one that landed counts as landed. App follow-up: none.
- Added: [contexts/work/coordinate.md](contexts/work/coordinate.md) says that `dev` is the centre and `main` follows it after each green check, that branches land little by little, and whose turn comes first. App follow-up: none.

## 2.2.11 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.11, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: the menu behind the `more` item of a `Sidebar` stands beside the sidebar and keeps the mark of a page (`@starci/grammar` 0.68.4). App follow-up: in its changelog.

## 2.2.10 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.10, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Look: the name of a group of options stands 16 over the first one and the options stand 8 apart, where the name stood 8 and the options 12 (`@starci/grammar` 0.68.3). App follow-up: in its changelog.

## 2.2.9 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.9, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: a model may declare `api: "responses"`, so an OpenAI model that refuses tools in chat completions is served through `/v1/responses` while its callers stay on chat completions (`@starci/ai-router` 0.15.0). App follow-up: in its changelog.

## 2.2.8 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.8, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: three back-end lint rules the owner asked back: a list read has a limit, a text a door takes in has a length, and a failure inside a job reaches the runner (`@starci/eslint-canon-be` 3.29.3). App follow-up: in its changelog.

## 2.2.7 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.7, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: a field that searches people shows their avatar, lists what the server found, and says so when it found nobody (`@starci/grammar` 0.68.2). App follow-up: in its changelog.
- Changed: `starci app db migrate` refuses a migration whose stamp is no UTC time (`@starci/hfs` 6.20.7). App follow-up: in its changelog.
- Fixed: the time of a refused sign-in does not tell whether the address has an account, at any `bcryptCost` (`@starci/auth` 0.11.2). App follow-up: none at the cost 10.

## 2.2.6 - 2027-01-02

- Changed: the CLI requires @starci/hfs@6.20.6, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Look: two logos over a sign-in lap over each other, and a code field can stand in the middle (`@starci/grammar` 0.68.1). App follow-up: in its changelog.

## 2.2.5 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.5, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: a link of a mail that was cut short is answered as an unknown one (`@starci/hfs` 6.20.5). App follow-up: in its changelog.

## 2.2.4 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.4, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Added: a session that sends out work reads `contexts/work/coordinate.md`: how it splits the work, looks after the computer and cleans up what it started.
- Changed: `starci lane gc` judges every worktree of the repository, where it saw only those of a retired project: one whose work is in `origin/dev`, that is clean, in no use and two hours untouched goes with `--execute`; every other says why it stays. The branch stays. App follow-up: none.
- Added: `starci host load` says whether this computer is out of processor or memory now, and who has it, by worktree and command with the run that owns each. It stops nothing and holds nothing back.
- Added: `HFS_MONITOR_MISSING` (`@starci/hfs` 6.20.4), a warning for a program, a Next app or a prod unit that nothing watches. App follow-up: in its changelog.

## 2.2.3 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.3, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: `@starci/grammar` 0.68.0: `OtpInput` keeps the contract of every other field and takes a pasted code with spaces, a bar of a chart has one look, `EntryHead` draws two marks as one, a read-only `Select` is a field, an `EmptyNotice` stands in the middle. App follow-up: in its changelog.
- Fixed: `starci app check --gate hfs --files` judges the shape record beside a named file (`@starci/hfs` 6.20.3). App follow-up: none.
- Fixed: the progress of `starci app check --gate test` counts the finished specs, where it stood at 0 until the end: a step of a plan may name `onOutput`. App follow-up: none.
- Changed: the pin of `@starci/jest-preset` 3.2.0, which no longer writes the coverage of each spec for results nobody keeps. App follow-up: none.

## 2.2.2 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.2, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: `@starci/grammar` 0.67.2: a title of `EntryHead` that takes two lines stands in the middle. App follow-up: none.

## 2.2.1 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.1, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: `@starci/grammar` 0.67.1: the controls that page a strip of tabs or a scroll region are two bare carets, and the cells of an `OtpInput` never scroll. App follow-up: in its changelog.

## 2.2.0 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.20.0, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Removed: nothing allots memory to commands any more. No command is measured, estimated, booked, smoked or held back for memory or disk: a command starts when it is asked for. Gone with it: `--smoke` and exit 4, the end `measured`, `HEAVY_DEFERRED`, `RUN_SMOKE_KIND`, `RUN_WORKLOAD_OUTSIDE`, `DOCKER_OUTSIDE_POOL`, `.config/heavy.yaml` (one that is left is not read), `host.diskFloorMb`, and whether a run had a cache.
- Changed: what stays of it is one door (`cli/src/shared/process`): the process tree, the output, the row in `runs`, the end of a command that neither works nor prints. Half of the cores, at most four, is how many children of one command and how many workers of one test run go side by side; a node program has a heap of 12 GB unless `NODE_OPTIONS` names another (cli/README.md, "Runs").
- Changed: `starci check heavy-sites` is `starci check spawn-sites`, `starci lane kill` takes the id of a run as its first line shows it, and `starci docker down` is a run like the others.
- Fixed: Ctrl+C ends the whole process tree of a single `starci npm` or `starci docker` command, not only that of an orchestrator.
- App follow-up: take `heavyMemoryMiB` out of `.starcistacks/application-stacks.yaml`, and `--smoke` and `check heavy-sites` out of scripts and workflows. A host takes `host.diskFloorMb` out of `.config/settings.yaml` before it updates, since an unknown key there is refused, and may delete `.config/heavy.yaml`.

## 2.1.7 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.6, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: a field and a border button are outlined on white and raised on the grey, and a sign-in stands straight on the grey: its head in the middle over the form, the providers under it (@starci/grammar 0.67.0, breaking for `EntryFrame layout="centred"` and `SocialSignIn`).
- Added: the `hfs` gate refuses a `package-lock.json`, the root one or a nested one, that is behind its `package.json` (@starci/hfs 6.19.6).
- Fixed: the gallery draws failed, missing and loading pages through the app's own files, and follows a raised package by itself (@starci/gallery 0.2.6).
- Fixed: rules that refused right code: a GraphQL type two features share, the parts of a schema file, a door or zod in a spec, a library on the nivoos SDK (@starci/hfs 6.19.6); the gaps of a card grid, of the two ends of a row and of a titled body (@starci/eslint-grammar 0.67.0).

## 2.1.6 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.5, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: quotes and callouts are quiet boxes with no edge, a page's name is one size in every pane, a group's label is the small muted one, and a list keeps its words wide before it lines its ends up (@starci/grammar 0.66.3).
- Fixed: the words of a card in a message wrap at every width, and long words beside an `if` stand clear of its diamond (@starci/grammar 0.66.3).
- Fixed: two lint rules no longer contradict each other on the facts under a card's words (@starci/eslint-grammar 0.66.1).

## 2.1.5 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.4, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: a command of two lines in a sentence or a timeline no longer lies over the line under it (@starci/grammar 0.66.2).
- Fixed: a package at the root of an app may write numbers and dates with `Intl` (@starci/eslint-canon-fe 9.23.3), and a package build that fails says why (@starci/hfs 6.19.4).

## 2.1.4 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.3, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: in 2.1.3 the `hfs` gate of an app reached no verdict (`HFS_STEP_FAILED`): `starci npm exec -- node` refused the options that stand before the file. An app goes from 2.1.2 to 2.1.4; the CLI's own tests now run the gate through the built CLI.
- Fixed: the gallery draws the not-found pages of an app and says why a page is broken (@starci/gallery 0.2.3).
- Fixed: a closed overlay leaves no hidden element beside its trigger, and a card in a message puts its button under the words when they have no room beside it (@starci/grammar 0.66.1).

## 2.1.3 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.2, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: one distance and one line height for each relation (@starci/grammar 0.66.0): 8 from a title to what follows it, 14px text on a line of 20, the fields of a form 16 apart and its groups 32. `gap-proximity` of @starci/eslint-grammar 0.66.0 names each place an app has to change.
- Removed: the coloured bar at the start of a row, in every family: `edgeTone`, `verdict` and the type `RowEdgeTone`; and `gap` of `Grid kind="form"` with `FormGridGap`. App follow-up: delete the props; the state stands in the row's mark and words.
- Changed: the `hfs` gate is three to four times faster on a large app, with the same findings (@starci/hfs 6.19.2).

## 2.1.2 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.1, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Fixed: what raising the first apps to 2.1.1 showed: @starci/hfs 6.19.1 (boot proofs of command line apps, two false findings, the tsconfig files of the back end) and @starci/grammar 0.65.1 (the types of a tile, the columns of a fork); their changelogs name each. Raise both with the CLI.
- Fixed: the trial install of a release waits for a sibling package npm does not serve yet.

## 2.1.1 - 2027-01-01

- Changed: the CLI requires @starci/hfs@6.19.0, @starci/seed@0.4.0, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Removed: the gallery of screens (the root `gallery/` of an app): `starci test shoot` takes only the command after `--` (`--screens`, `--member`, `--widths`, `--local-web`, `--out` are gone) and `starci test look` and `test uat` read `fe/gallery/look.json` alone.
- Removed: every old form beside the new one in the harness: dotenv sealed members, `starci app stack ingress` and `deploy.ingress` (the old-edge takeover), the earlier spellings of extensions and package slots, the inbox backfill files, `AppOverride` of `@starci/test-world`, the `pick` notice of `check shape-pick`.
- Changed: one home for each fact. Several ways are one way, one thing is said and judged in one place, and a folder is a domain (CONTRIBUTING.md). About eighty finding codes and thirty lint rules that said a thing twice are gone; the changelogs of the packages name each.
- Changed: `lane gate --land` refuses an app's commit that lacks the `shape.yaml` of a page, layout, overlay or block, also before its full check.
- Changed: the pages name one way for each job; what a check holds, a plain fault and how to think left them. The CLI's README says how the CLI is written and no longer retells the code.
- Removed: `starci check dna`, `starci test ui-audit`, `starci test ui-audit-close` and `starci test ui-review`. Nothing called them; the Storybook of the Grammar and the pictures of `starci test look` show the look.
- Removed: flags nobody passes: `check --base` and `--level`; `lane remove --keep-branch`; `lane reap --temp-minutes` and `--temp-dir`; `lane prune-installs --idle-hours`; `lane ci-watch --minutes`; `lane hotfix --health-url` with `healthWaitSeconds`; `lane gate --skip-merge`; `lane batch --prefix`; `release promote --remote` and `release back-merge --remote`; `test look --settle`.
- Removed: the exports of the CLI's source that nothing imported.
- Removed: `enforce` and `exceptions` of a slot of the harness's own shape, with `SHAPE_TARGET`, `SHAPE_EXCEPTION_STALE` and `SHAPE_EXCEPTION_EXPIRED`: no slot used them. A forbidden or missing file is red.

App follow-up, after that of 2.1.0:

1. Delete `sides.be.receiptPorts` from `hfs.json`.
2. Write the missing `shape.yaml` of each page, layout, overlay and block (a push names them); a record beside a route moves to its page's folder. `shape.json` stays optional.
3. Delete the comments and config lines that name a lint rule the changelogs list as removed, and every comment that switches a check off.
4. Delete the root `gallery/` folder, `.starcistacks/canvas/design.json` and every `pick` key of a `shape.yaml`; the pages are drawn from their `shape.yaml` in `fe/gallery/`, whose `look.json` the look reads.
5. Move each `.enc` sealed member to `.enc.yaml` (with the CLI you run today), delete `deploy.ingress`, and move extension files and package slots to `ext/rules/` and `ext/manifest.json`.
6. `starci app check`, then make each managed file what it says.

## 2.1.0 - 2027-01-01

- Changed: one way for the whole harness (CONTRIBUTING.md). Where several ways are right it names one and holds to it; what is plainly wrong it does not speak of.
- Changed: each judge has one job. `hfs` judges the mold: folders, names, the form of a class, its members, injections and imports, never a body. ESLint judges the patterns chosen for code, one file at a time. Oxlint and TypeScript 7 judge the types. The tests judge the logic.
- Added: the gate `oxlint` of `starci app check`, on for every app.
- Changed: `starci app check` keeps the results of the unit tests and nothing else, outside git, on this computer. It builds nothing and runs no daemon.
- Changed: the unit specs of a back end share one load of the libraries, and a barrel import goes straight to the defining file while they run (@starci/jest-preset 3.1.0).
- Removed: the committed check cache of an app (`.starcistacks/cache`) and all that served it: the nightly `cache-verify.yml`, `starci app check --fresh-gate`, `--verdict`, `--compute-diff`, `--save-baseline` and `--cache-status`, the cache commits of `starci app push`, `lane gate` and the release check, and `plan.parent.perRecordMb` of `.config/heavy.yaml`.
- Changed: `starci app push` pushes a clean tree once and leaves the check to the pre-push hook, so a push is checked once; a checkout whose hooks git would skip is refused `WORKTREE_HOOKS_MISSING`.
- Removed: the harness's own `.cache`, its reuse in CI and the nightly proof of it. Every push is judged anew.
- Removed: the Sonar, unicorn and typescript-eslint rules, and every rule that only named a plain fault.

App follow-up, in this order, at the app's root:

1. Take the packages of this release and declare `oxlint`, `oxlint-tsgolint` and `@typescript/native` in the devDependencies of the app's root at the versions of `canon-pins.yaml`: `starci app check` then says which workflow and which managed file to write again.
2. `git rm -rq --ignore-unmatch .starcistacks/cache .github/workflows/cache-verify.yml`, delete what is left of `.starcistacks/cache`, and commit. The `hfs` gate refuses both paths until they are gone. `image-verify.yml` takes over the nightly proof of the images.
3. Delete `reads` and `refs` from the `checks` of `ext/manifest.json`, and `--gate build` where a script names it. Delete `fe/i18n-dynamic-keys.yaml` and `be/i18n-dynamic-keys.yaml`, and `repo.i18n-dynamic-keys` from `optionalSlots` of `hfs.json`: a declaration that names it is refused.
4. Comments that switch off a rule that is gone are refused; delete them.
5. Take `--fresh-gate`, `--verdict`, `--compute-diff`, `--save-baseline` and `--cache-status` out of the scripts that name them, and `plan.parent.perRecordMb` out of a `.config/heavy.yaml` that has it.
6. Run `starci app check`. The first run after the raise has no kept test results and runs every spec.

## 2.0.1 - 2026-12-31

- Fixed: `starci app auto-release --prepare-main` releases the commit that stands on dev after its push, cache commit included. A dev that moves meanwhile is refused `APP_RELEASE_AUTO_MOVED` with no failure record. A cancelled ci run is said as that and started again, each way the CI is not green has its own advice, the dry form says what is owed and how the run stands, a thrown full check is recorded for the owner, a second run of one app is refused `APP_RELEASE_AUTO_BUSY`, only a successful ci run lets it release, and after its settlement it never ends as success with nothing released.
- Changed: `starci app check` lints a side in one ESLint child after another instead of many at once (@starci/hfs 6.18.136), so a large app needs far less memory.
- Changed: `starci check` and `starci release affected` read the tree about ten times faster.
- Changed: `starci check` and `starci check job` install and build side by side, four at most, each folder once what it needs is built; a CI job builds only the packages whose built files can reach it.
- Removed: `plan.lintChunk` of `.config/heavy.yaml`. A file that still holds it is refused, and the refusal names the key to delete.
- Fixed: `starci app check` writes the measured memory figures before it judges, so the records of a run fit the tree it leaves and the next run judges nothing again; `--help` writes none.
- Fixed: `starci check` keeps no record of a test that asked for a built file of a package nobody had built: it may have skipped itself, and its record stood wherever nothing is built.
- Fixed: `starci check` runs a step again when `.gitignore` begins to ignore a file the step looked for in another package and did not find; from then on a build may bring it.
- Changed: `starci app check` reads what npm serves of the packages of a lockfile from the registry itself, side by side and each version once, and starts npm only where that gives no answer; a pin at a version npm just served for the lockfile is not asked for again.
- Changed: requires @starci/hfs 6.18.136 (moved by the publish run once npm serves it).

App follow-up:

1. On each computer, server or CI runner with its own `.config/heavy.yaml`: find `git grep --no-index -n lintChunk -- .config/heavy.yaml` in the harness checkout; delete `plan.lintChunk` with its three keys (`files`, `referenceHeapMb`, `sourceKiBPerFile`). Nothing takes its place: `caps.eslint.capMb` says how large an ESLint child grows, and it hands the rest to a fresh one at half of it. By hand.

## 2.0.0 - 2026-12-31

- Changed: the CLI requires @starci/hfs@6.18.135, @starci/seed@0.3.7, its pin in cli/data/pins.yaml (CONTRIBUTING.md, the cli-follow step of publish.yml).

- Changed: the harness is three parts: `contexts/` (19 pages, one per job, named in the table of AGENTS.md), `cli/`, `packages/`. Flows, hooks, the truth index, the rule yaml under `contexts/` and the plan with guideline rows are gone; the catalog lives in `packages/hfs/catalog`, the CLI's data in `cli/data`.
- Changed: nothing stands in two versions side by side; the old form of everything below is gone, not deprecated.
- Removed: `starci contexts anatomy`. Added: `starci check catalog` (the harness's own).
- Changed: `starci check shape-pick` asks a part for its component, not for a choice and row; an old `pick` field is read by nothing and said in a notice.
- Fixed: `starci npm install-local` writes a pin that stands only in a package.json outside the workspaces, with no lockfile of its own, and says that no lockfile carries it; the other packages stay installed. It put every pin back with INSTALL_LOCAL_NOT_RESOLVED.
- Changed: requires @starci/hfs 6.18.135 and @starci/seed 0.3.7 (moved by the publish run once npm serves them).

App follow-up: the whole work list of an app taking 2.0.0, in this order. Run each find at the app's root. No command edits an app, except where one is named.

1. Before the raise, on every environment with a database: count the rows of the shared ledger (`select count(*) from supabase_migrations.schema_migrations`). A database whose history stands only there is moved with the version the app has now (`starci app db adopt --database <name>`, read it, `--execute`): 2.0.0 no longer reads that ledger.
2. AGENTS.md: find `git grep -nE "contexts/index|guideline" -- "*AGENTS.md" "*CLAUDE.md"`. Old form: take the steps of `<harness>/AGENTS.md`, beginning with `contexts/index/main.md`, one plan row per guideline line. New form: read `<harness>/AGENTS.md` whole, then the page its table names for your job. By hand.
3. Cited paths that are gone: find `git grep -nE "contexts/[A-Za-z0-9/._<>-]+\.yaml|(flows|hooks)/[a-z-]+\.yaml|starci contexts anatomy"`. Cite the page (`contexts/<folder>/<page>.md`) or drop the pointer. By hand; nothing refuses a leftover.
4. `database.adopt.legacyHistory`: find `git grep -n legacyHistory`; delete the key (the declaration is refused with it). By hand.
5. Old layouts: find `git ls-files .husky/pre-commit .starciwork` and look for a `.starcistacks` with stacks that are not `<env>/<stack>`. `starci app check` refuses them by the general rules (`HFS_SLOT_UNDECLARED`, `STACKS_UNDECLARED_ENVIRONMENT`, `STACKS_UNIT_UNKNOWN`). Remove or move by hand.
6. Removed codes: find `git grep -nE "FE_(APP_SHELL_BOTTOM_TABS|APP_SHELL_FRAME|CHIP_LABEL_CASE|NAVBAR_CLUSTER|NAVBAR_CREATE)|HFS_(IDENTITY_CUSTODY|STARCIWORK_FORBIDDEN|WORK_IN_FE)|SEALED_CUSTODY_LOCATION|DB_LEGACY_PRIMARY"`; drop each mention. By hand.
7. Removed lint rules: find `git grep -nE "starci-grammar/(no-primary-tabs-misuse|pane-children|no-pane-section-padding|no-label-in-grid|surface-card-kind|layout-two-axis)|starci-fe/(no-hand-built-panes|no-fill-command-in-header|no-heading-above-card|no-table-in-card)"`; delete the disable comments and settings. `starci app check --gate lint` names what is left. By hand.
8. Versions in names (`starci-be/no-version-in-name` and `starci-fe/no-version-in-name`, at error): find `starci app check --gate lint`. Rename; a key or route that stored data or a caller already uses needs its own migration. By hand.
9. Managed files (workflows, pre-push hook, sonar properties, the .gitignore block): find `starci app check`; each finding prints the expected text. Copy it by hand.
10. A storage job or chart copied from the templates: find `git grep -n "mc mirror"`; add `--attr "Cache-Control=no-cache"`, so a redrawn picture that keeps its name is asked again. By hand.
11. Packages: take the follow-ups of @starci/auth, @starci/ai-router, @starci/bus and the Grammar (its `Look:` lines: judge every screen at 390 and 1440, light and dark).

## 1.0.88 - 2026-12-31

- Changed: the CLI requires @starci/hfs@6.18.134, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Changed: a landing on dev with `land.unchecked` on, in the repository or in this computer's settings, runs no check, no secret scan and no git hook, and starts no CI. The full check runs when main is prepared.
  App follow-up: to land that way, declare `land: { unchecked: true }` in the stack declaration.

- Added: `app auto-release --prepare-main` starts or follows the CI of dev's tip, runs the full check dev owes, settles it and releases.
  App follow-up: none.

- Changed: one run of CI judges a commit of the harness for main: `check job` is the part one CI job takes, `check --release --ci-run` and `release promote --ci-run` take its records and run only what they leave unproven, and publish takes its tarballs.
  App follow-up: none; the harness's own check records are judged again once.

- Changed: rules and flows ask for a screen record or a draft only when somebody wants the page drawn or reviewed.
  App follow-up: none.

- Fixed: a check writes a measured memory figure only when it moved by a margin that matters, and `lane remove` refuses a worktree a process still works in.
  App follow-up: none.

## 1.0.87 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.133, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Changed: CI of the harness runs the spec files a change reaches and takes the others from the records of the last green run; the heavy spec files of a package run on machines of their own, and a package publishes only when all of them are green.
  App follow-up: none.

## 1.0.86 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.132, @starci/seed@0.3.6, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Changed: Clarify ownership of backend and frontend checks, the scope of SQL probes and project checks, and the distinction between lane diagnostics and live dev errors.
  App follow-up: Use the owning service for foreign entity calls. Wrap UPDATE or DELETE with RETURNING in a CTE and select its rows in test-world SQL.

## 1.0.85 - 2026-12-30

- Changed: The CLI and its truth index use the 336 HFS rule names. A rule is cited by its full truth path outside the catalog.
  App follow-up: Replace numeric HFS references with the rule name in the catalog, including Master Plan `enforcedBy` entries. Cite documentation paths as `hfs/rule/<topic>/<name>`. Use `HFS_CI_LINT_GATE_MISSING` in filters for the missing CI lint gate.
## 1.0.83 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.129, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

## 1.0.82 - 2026-12-30

- Added: `starci test gallery <dev|live|build>` runs the gallery of shapes of the app around the working folder, by its own `@starci/gallery` (0.1.89). App follow-up: the scripts of `fe/gallery/package.json` run it.
- Fixed: an install that meets a file a process holds no longer leaves the old copy of `node_modules` inside the package, where the linter walks it. `starci npm ci`, `starci npm install` and `starci lane pull` move what they replaced into `.starci-trash` outside every package folder on the same drive; the next of those commands, or `starci lane prune-installs --execute` for the lanes folder, deletes what stayed, once the process that made it is gone. App follow-up: none.
- Changed: the truth of `HFS_DOCKER_ENTRY` says that `output: "standalone"` may stand in the file a `next.config.ts` re-exports (`@starci/hfs` 6.18.126). App follow-up: none.
- Changed: the law, the flows and the hooks of the gallery say that a shape record stands beside its component in `fe` (`contexts/media/shape`), and `starci test ui-review` and `starci check shape-pick` take the records there (`@starci/hfs` 6.18.126). App follow-up: as `@starci/hfs` 6.18.126 says.
- Changed: the gallery draws every shape live from the app's code and keeps no picture of one (`@starci/gallery` 0.1.87); the command table the documentation check reads follows. App follow-up: as `@starci/hfs` 6.18.126 says.
## 1.0.81 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.126, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

## 1.0.80 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.124, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Changed: the truth of a REST operation (`contexts/code/be/transport/openapi-operation.yaml`) says how a server-sent stream is typed, as R396 of `@starci/hfs` 6.18.124 judges it. App follow-up: none.

## 1.0.75 - 2026-12-30

- Changed: the truths of space carry one wider scale for every family: 4 identity, 8 inline, 16 row, 32 section, 48 region; 12 and 24 are insets; a page keeps 16 at its edge below 48rem, a raised pane 24 from 48rem. New law `DNA-COMMON-STACKED-HEAD-HEIGHT`: a stacked pane head takes the height of what it holds. App follow-up: with the version of `@starci/grammar` that carries the scale, look at every page at 390 and 1440 and remove a measure an app set from the old numbers.
- Changed: drawn art stands only on the 404 and on the 500 that has no frame; an empty state, a failure and every other page take an icon. App follow-up: none for the CLI; an app follows the changelog of `@starci/grammar`.

## 1.0.72 - 2026-12-29
## 1.0.78 - 2026-12-30

- Changed: the CLI requires @starci/hfs@6.18.122, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Changed: the harness's own release train ends an older one still checking when a newer dev is green (`promote.yml`); before, the newer one waited for it to end. The publish to npm is still never cancelled. App follow-up: none.

## 1.0.77 - 2026-12-30

- Changed: the truth of the refresh cookie (`contexts/code/be/api-auth/refresh.yaml`) says what a racing tab gets past the bound on successors: an access token alone, the session kept, as `@starci/auth` 0.9.8 answers. App follow-up: raise `@starci/auth` to 0.9.8; several tabs opened at once could sign a person out before.
- Changed: the truth of a REST operation (`contexts/code/be/transport/openapi-operation.yaml`) says how a route that answers a file is typed, as R396 of `@starci/hfs` 6.18.122 judges it. App follow-up: none.
- Fixed: `starci npm publish-local` and `publish-dev` leave an exact `X.Y.Z-dev.N` pin of the tree's own release as it stands while the local registry serves it; the copy was rewritten to the release, which lacks what the dev build holds. The plan of `publish-local` also says when a range of a sibling outside the publish does not admit the newest copy the registry lists, a prerelease, and how to publish the two together. App follow-up: none.
- Fixed: the check that a packed CLI starts no longer fails a publish or a gate because npm installed and never exited: an install ended for not working is started once more in its emptied folder, once; a second time it is refused `CLI_PACK_BROKEN`. App follow-up: none.

## 1.0.75 - 2026-12-30

- Added: `@starci/vendor-crypto` 0.1.0 and its truth (`contexts/code/be/infra/vendor-format.yaml`): an app takes MD5 or AES-CBC for a format an outside vendor demands only through that package, which names the vendor, the reason and the vendor's document; a raw one stays refused by `sonarjs/hashing` and `sonarjs/encryption-secure-mode`. R279 lets any back-end file import it (`@starci/hfs` 6.18.120). App follow-up: none, unless a vendor demands one of the two; then add the package at its pin.

## 1.0.73 - 2026-12-30

- Changed: the truth of a built gallery (`contexts/media/gallery/built-or-live.yaml`) names `publicReviews` of @starci/gallery 0.1.86: a normal build keeps the reviews when the app asks for it (off by default). App follow-up: no

## 1.0.72 - 2026-12-30

- Added: the truths of a sign-up that signs the person in at once (`contexts/code/be/api-auth/sign-up.yaml` and `sign-up-direct.yaml`), for `sides.be.signUp` of @starci/hfs 6.18.116. App follow-up: none.
- Fixed: a new app's first deploy no longer fails on hand-named Swarm secrets; a swarm environment declares its members by its deploy grants, and the object store's root login is the sealed member `storage-root`. App follow-up: as `@starci/hfs` 6.18.116 says.
- Added: with `land: { unchecked: true }` in `.config/settings.yaml` and in the repository, `lane gate --push --land` lands on `dev` after the types and the secret scan and marks the commit `Full-check: owed`; `--full` asks for the full gate, whose landing settles it (`Full-check: green`). While a check is owed, `release promote`, `release publish`, a push of `main` or a tag, `app release`, `app auto-release` and `app stack deploy` refuse (`LAND_CHECK_OWED`). Both switches are off by default. An older CLI refuses a settings file with `land`. The pin of `@starci/hfs` is 6.18.118. App follow-up: to use it, raise `starci-harness` and `@starci/hfs` in the commit that adds `land: { unchecked: true }` to `application-stacks.yaml`.
- Added: with `land: { unchecked: true }` in `.config/settings.yaml` and in the repository, `lane gate --push --land` and `lane batch --push --land` land on `dev` after the types and the secret scan and mark the commit `Full-check: owed`; `--full` asks for the full gate, whose landing settles it (`Full-check: green`). While a check is owed, `release publish`, a push of `main` or a tag, `app release`, `app auto-release` and `app stack deploy` refuse (`LAND_CHECK_OWED`); `release promote` settles it by its own release check, and `lane pull-runner --status` names what is owed. Both switches are off by default. An older CLI refuses a settings file with `land`. The pin of `@starci/hfs` is 6.18.118. App follow-up: to use it, raise `starci-harness` and `@starci/hfs` in the commit that adds `land: { unchecked: true }` to `application-stacks.yaml`.

## 1.0.71 - 2026-12-29

- Changed: the truths about a client CLI cover one that stays private and is handed out by a server of the app. The pins name jobs 0.1.5, monitor 0.1.4 and kubernetes 0.3.1. App follow-up: as the changelogs of these packages say.
- Changed: `starci npm publish-local` chooses the number of a harness package's copy: `package.json` keeps `X.Y.Z`, the copy is `X.Y.Z-dev.N` (the next free N), is never replaced, pins unreleased siblings at their dev builds and is reported with its branch and commit; `PUBLISH_LOCAL_VERSION_PLAIN` is gone, and a changed harness package is published as soon as it is green on its own. App follow-up: none.
- Changed: every model call of an app is read with `.stream()` and parsed by the app, through one `ChatOpenAI` per call (`code/be/ai/client`, `code/be/ai/chain`, new `code/be/ai/answer`). `invoke` gives back an answer that was cut on the way as a success, and throws on broken JSON without the tokens that were paid. App follow-up: in `integrations/ai`, replace `.invoke()` and `withStructuredOutput` by the collected stream, set `maxRetries: 0`, and treat an answer without `finish_reason` as cut.
- Changed: the truth of the AI gateway asks for the live form of `AiRouterModule` when the pool's keys change while the app runs, and the pin of `@starci/ai-router` is 0.12.0. App follow-up: raise the pin; register the live form with a `source` in place of making the router again.
- Changed: R185: a stream read service of an SSE door may answer a `Promise` of an `Observable` beside an `Observable`, so it checks the reader's right before the stream opens (Nest awaits an `@Sse` result before it sends anything). A method that answers a `Promise` of something else, or a union with something that is no `Observable`, is refused; a union such as `Observable | string` passed before. App follow-up: none, or make each public method of such a service answer an `Observable` or a `Promise` of one.
- Changed: The slot `app.scripts.delivery` also takes `scripts/preload-*.mts`, a file the running image loads before the app (`NODE_OPTIONS=--import`), copied into the image by its Dockerfile. App follow-up: name such a file `preload-*.mts`.
- Changed: R21 `HFS_DUPLICATE_CODE` no longer compares the parameter list of a constructor whose every parameter is a parameter property without an initialiser: it declares what is injected. Constructor bodies, plain parameters and initialisers stay compared. App follow-up: none.
- Changed: R342 `BE_ENTITY_EXTENDS_BASE` accepts an entity that maps only one of `created_at` / `updated_at`, with `@Column({ ..., insert: false, update: false })` and no `default`: a table that lacks the other column. App follow-up: none, or give such a column both options.
- Changed: the gate of this repository takes the built files of an equal build from a store on this machine instead of running the build again, in any of its worktrees. App follow-up: none.
- Changed: a change of how the CLI starts a process, waits for a slot or writes its log no longer voids every record of the check cache of this repository; only the code that judges the records does. App follow-up: none.
- Fixed: a gate of this repository that had to rerun more than about 170 spec files of a package ran every one of them, and a list of 4,000 characters made each file count as a reader of the whole package. The list now goes in as many commands as it needs. App follow-up: none.
- Changed: `media/shape/shots` and `media/shape/shelves` say what a gallery picture holds: only what the own code of the thing draws. A page has no layout round it, an overlay nothing it covers. `@starci/gallery` 0.1.85 takes them so.
  App follow-up: none for the CLI; the gallery package names its own.
- Added: `starci check shape-pick`, run in an app: every part a record of the gallery draws names its component and a choice and row of `contexts/`, and another component than the row's says why. A page record writes a `why` on every part, so that last is judged on blocks and layouts only; on a page review holds it. It judges the records changed against `origin/dev`, all of them with `--all`. The owner approved the new check.
- Changed: a screen is drawn as a draft of real Grammar components, after its record and before its data, and no longer as hand-written HTML on the canvas. The canvas keeps the drawings made earlier.
- Added: each folder of `contexts/` has a type, `law`, `model` or `creative`; the index groups the domains by it and `contexts anatomy` judges it. A `guideline` line of a flow sends to no `creative` folder.
- Changed: `contexts/index/main.md` may have 42 lines (was 40): it heads the domains by their type, which takes two more.
- Added: what differs between a phone and a wide screen on a Core page; a white block of the page that touches both edges of the screen is square.
- Added: a component has one folder for every width, with no `Mobile*` or `Desktop*` twin.
- Changed: the model pages of a family and their pictures lie in one folder: `grammar/<family>/page/` and `pages/` are now `grammar/<family>/models/`.
- Removed: `isDivided` of the two-column layout, with `@starci/grammar` 0.64.139.
  App follow-up: take `@starci/gallery` 0.1.84 and `@starci/grammar` 0.64.139 in a lane of the app and remove `isDivided`; a changed record whose part is drawn otherwise than its row says why or is redrawn.
  App follow-up: take `@starci/gallery` 0.1.85 and `@starci/grammar` 0.64.139 in a lane of the app and remove `isDivided`; a changed record whose part is drawn otherwise than its row says why or is redrawn.

## 1.0.70 - 2026-12-29

- Changed: the CLI requires @starci/hfs@6.18.116, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Fixed: test suite YAML metadata leaves generated Sonar and Codecov scope unchanged. App follow-up: none.
- Added: a single neutral CRUD example in the harness repository. Export it to its own Git root before installing. App follow-up: none.
- Changed: describe the business flows and edge cases of each manual suite in a versioned index. App follow-up: add index.yaml to every populated integration area, e2e flow and contract provider folder.
- Fixed: private route types a Next build writes under .next no longer change the cached lint records of a push gate. Real workspace declarations still count. App follow-up: none.
- Changed: the pin of `@starci/auth` is 0.9.7, whose sign-out is finished later when the server did not hear it. App follow-up: raise the pin; a page may say while `signOutPending` is set that the session ends once the server is reachable.
- Changed: the check cache of this repository reruns fewer tests after a release step. A spec file keeps its verdict when only the version of its package moved or another spec file came or went; a manifest asked only for its place counts without its version; a `node_modules` folder git holds as a fixture counts by its files and no longer as the whole source. App follow-up: none.
- Added: @starci/execa for Node commands with literal arguments. App follow-up: take @starci/jest-preset 3.0.1 and use @starci/execa for subprocesses, through integrations/process in the back end and the package adapter in standalone tools.

## 1.0.69 - 2026-12-29

- Fixed: the release train preserves the dev check record when merging two different records would produce an oversized file. The next check revalidates its inputs. App follow-up: none.

## 1.0.68 - 2026-12-29

- Changed: map each risk to a case and group selected files by kind. The manual test verbs require evidence for every named path, including a clean run without retries or missing sandboxes. App follow-up: upgrade @starci/jest-preset to 3.0.0 together with the CLI. Drop --fresh from test integration, e2e and contract and repeat --spec for each affected file.

## 1.0.67 - 2026-12-29

- Changed: the CLI requires @starci/hfs@6.18.114, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- The app shape accepts a `LICENSE` at the root of an open source app. App follow-up: none.

## 1.0.66 - 2026-12-29

- Changed: the CLI requires @starci/hfs@6.18.113, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- The Nextra documentation site rules accept TypeScript configuration and continue to accept `.mjs`. App follow-up: none.

## 1.0.65 - 2026-12-29

- Harness CI reuses proven checks from a green ancestor on dev and main. Each run shares its CLI build, restores Sonar analyzers and still waits for the quality gate. Release jobs pack the current build. App follow-up: none.

## 1.0.64 - 2026-12-29

- Changed: the CLI requires @starci/hfs@6.18.112, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- Local APP CHECK operations load the command registry only when a step needs it. The branch settings passed to HFS need no Git lookup for checkout-specific exceptions. App follow-up: none.

## 1.0.63 - 2026-12-29

- Changed: the CLI requires @starci/hfs@6.18.111, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- The rules say where a fact goes: the mold of a file to HFS, the logic inside one file to lint. App follow-up: none beyond the canons and HFS raised with it.
- A file check starts sooner and its workers take less memory: one process per gate, one host reader per checkout, a hung judge is ended by its caller. It starts the compiler or ESLint itself when no worker answers, and says why. App follow-up: none.

## 1.0.62 - 2026-12-28

- Remove static database checks from APP CHECK, its cache, managed scripts and CI shards. Entity drift runs independently in CI. App follow-up: remove db:lint from package scripts, remove db-lint from custom release lists and update the managed workflows and pre-commit hook.
- App checks and the scaffold use the same optional capability catalog. App follow-up: move raw queue imports to @starci/jobs in platform/jobs, move bus registration to platform/event-bus and declare the packages used by each workspace.

## 1.0.61 - 2026-12-28

- Local HFS and ESLint file checks load only their command and reuse the active worker's HFS entry when its runtime and profile match. The client sizes its heap separately from the worker. App follow-up: none.

## 1.0.60 - 2026-12-28

- Local `app check --files` checks policy citations by path when possible and avoids redundant branch and dependency setup. Both `--files a.ts,b.ts` and `--files=a.ts,b.ts` use the same workers. App follow-up: none.

## 1.0.59 - 2026-12-28

- Managed file checks replace workers when the installed HFS package manifest or its file table changes, including when the application and HFS entry point stay the same. App follow-up: none.

## 1.0.58 - 2026-12-28

- Local `app check --files` reuses managed workers for TypeScript, ESLint, unit tests and HFS. Run `starci app daemon restart` after rebuilding tools or `starci app daemon stop` to release them. Full checks and coverage keep their existing execution paths. App follow-up: none.

## 1.0.57 - 2026-12-28

- APP CHECK reports architecture in HFS and keeps editor rules in standalone ESLint. Local `--files` checks use a separate import index for tiers, owner entries and cycles. Types requests diagnostics for selected sources. Test prefers matching specs. Shared settings and coverage can expand the selection. App follow-up: none.

## 1.0.56 - 2026-12-28

- `starci app check --save-baseline` snapshots local input hashes. `--compute-diff` compares tracked files and installed StarCi packages against this marker. `--cache-status` reports compatibility. App follow-up: none.
- `starci app check --gate <gate> --files <path,...>` forwards local file selections to one or more gates for a `PARTIAL` report. Push, release and production checks reject file selections. App follow-up: none.

## 1.0.55 - 2026-12-28

- Split tests respect the caller's npm offline setting. A clean runner can fetch missing dependencies for the scaffold test. App follow-up: none.

## 1.0.54 - 2026-12-28

- Changed: the CLI requires @starci/hfs@6.18.101, its pin in contexts/package/stack/pins.yaml (contexts/harness/publish/workflows.yaml, the cli-follow step of publish.yml).

- On Linux the Harness gate stops at the filesystem root when checking earlier folder removals. Reads before a removal still count. App follow-up: none.

## 1.0.53 - 2026-12-26

- The Harness gate uses a whole-source check for ambiguous file URL probes and failed lookups with machine paths. Portable records retain the other verified reads. App follow-up: none.

- The push command explains when the pre-push hook verifies cached inputs, including a landing squash. App follow-up: none.

- The Harness check discards cache records with a different shape. Matching records still require an intact proof and content hash. App follow-up: none.

- A push validates each gate's inputs even if the Git tree is unchanged. This catches missing generated files and new import targets while reusing verified results. App follow-up: refresh the managed pre-push hook.

- Local and CI package archives include `starci-files.json` with SHA-256 hashes of the final payload files. The root package manifest carries the hash of that table. App follow-up: none.

- App checks verify the installed package manifests even when both npm lockfiles agree. The Swarm schedule check distinguishes the one-time static asset job from recurring jobs. App follow-up: use unit IDs such as `prod/app` for environment-scoped CI entries and sealed credential paths.

- The host stack provides a Docker image registry on 127.0.0.1:5000 with its own volume. The npm registry keeps port 4873. App follow-up: start the image service with `starci host up image-registry` and declare `images.devRegistry.host` before building local application images.

- App checks focus on code quality and unit coverage. CI verifies application builds, boot and migrations. Integration, e2e and contract suites remain manual. App follow-up: update the managed CI boot step and cache verification matrix with the HFS upgrade.

- Fixed: compact check records keep large test suites within the file scanner's limit. The first check refreshes earlier records. App follow-up: none.

- Fixed: the harness shape accepts the single record for loading the built packages together at `.cache/check/esm-dist/packages.jsonl`. App follow-up: none.

- Fixed: the check records what a child's preloaded modules read and keeps its own notes out of nested checks. App follow-up: none.
- Changed: `app check` and the harness's own check have one level; `--level` is refused, and `--base` by the harness's check. App follow-up: in the changelog of `@starci/hfs` 6.18.101.
- Every app keeps `.starcistacks/tech-debt/`, one file for each known debt; hfs holds their form, their paths and the release at which each is looked at again (`contexts/project/work/tech-debt.yaml`, R467). A change of those files alone restarts nothing on dev.
- Fixed: the push gate judges the commits a push sends, not what is checked out. App follow-up: none.
- Fixed: the check cache of an app outlives a change that only one side reads and a raised version number; records a run did not judge stay with the parts they were made under. App follow-up: none; the raise judges everything once.
- Added: `@starci/jobs` 0.1.2, a job that finds what it needs full waits without spending a try (`JobNotNow`) and a stopped job says since when it stands, with `@starci/monitor` 0.1.3. App follow-up: in the changelog of `@starci/jobs` 0.1.2 (migration 3; a test database made with 0.1.2-dev.1 must be made anew).
- Added: a check of a built image before it is pushed (`images.checks`) and the base image `node:22.24.0-alpine3.24`, with `@starci/hfs` 6.18.101. App follow-up: in the changelog of `@starci/hfs` 6.18.101.
- Changed: `starci npm publish-local` publishes a package of the harness only under a `-dev.N` version npm does not serve (`PUBLISH_LOCAL_VERSION_PLAIN`, `PUBLISH_LOCAL_VERSION_TAKEN`): a release number published on a machine kept other contents than npm's under it. An app's own packages are published as before. App follow-up: none.
- Added: the package `@starci/steps` (0.1.1), ordered steps of one run on one machine, kept in a file, so a killed run goes on where it stood. App follow-up: none.
- Added: `starci app images verify`, with `@starci/hfs` 6.18.101. App follow-up: in the changelog of `@starci/hfs` 6.18.101.
- Fixed: the assembler of the design canvas puts the light half of the Grammar theme the web app imports in front of the brand tokens, so a canvas has its borders, grounds and soft tones. It now needs the app's install. App follow-up: none.
- Fixed: `@starci/auth` 0.9.6, a sign-in and a sign-out of the OIDC client that cross stay apart. App follow-up: none.
- Changed: chart `debezium-server` 0.1.1 pins Debezium 3.6.4.Final, as the pinned 3.7.1 digest no longer exists, and drops `sink.redis.memoryThresholdPercentage`, which no Debezium Server reads. App follow-up: none, an app that overrides the image keeps its own.
- Changed: `@starci/grammar` 0.64.138 (graphs keep their pane and open readable; `ChatFrame` gets a reading column). App follow-up: none.
- Added: `@starci/heroicons` 0.5.3, `RobotIcon`. App follow-up: none.
