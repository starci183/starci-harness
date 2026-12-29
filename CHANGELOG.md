# Changelog

Earlier release notes are in Git at `85624cbbe`.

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
