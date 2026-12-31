// The @starci/hfs implementation behind `starci app`: one repository, `<app>/`, with one package.json, lockfile and node_modules
// at its root and two sides, be/ and fe/, declared by the one hfs.json of kind app. Every verb runs at the app root.
//   starci app check --gate <gate>... --files <path>[,<path>...]... [--json]: local PARTIAL diagnostics, no cache or verdict
//   starci app check --release [--execute] [--fresh] [--sha <ref>] [--tag-prefix <prefix>] [--backfill <tag>] [--json]: the release check (release/index.mts):
//                                            every release row, the L4 record and the tag, reusing the trusted cache
//   starci app check [--cwd <dir>] [--json] [--gate <hfs|format|secrets|types|lint|test|sonar|audit|codecov>]... [--side be|fe|packages] [--fix] [--out <sonar file>] [--env local|prod] [--fresh] [--fresh-gate <family>]... [--verdict <file>] [--coverage-from <lcov>] [--shard <i>/<n>] | check --staged | check --ratchet | check --profile [--gate <gate>] [--json]
//                                            every tracked path has a slot; required files exist; nothing forbidden or
//                                            tracked-that-must-be-ignored; pins match; every managed file equals its render
//                                            (managed/managed.mts, the .gitignore block and sonar-project.properties included); no empty or ghost
//                                            directory, no untracked entry outside an ignored slot; plaintext secrets, the .starcistacks shape, CI
//                                            and pre-push canon steps, dependency version skew, the contract snapshot and the test, wire and i18n
//                                            trees; prettier over every tracked file through the repository's own install (managed/format.mts; a repository
//                                            without prettier is a refusal); soft-size backlog (report only); then the whole
//                                            architecture machine (tiers, owners, clones, dead exports, module registration, the
//                                            front-end and back-end source rules), each violation a finding with its why.
//                                            ESLint executes once per side through the installed managed config; the FE config composes
//                                            the universal canon and the explicitly selected Grammar-family canon.
//                                            The results are committed in .starcistacks/cache/ (cache/, contexts/work/lane.md): a run with no selector
//                                            runs every family diff-only against the cache (reusing every valid record and recomputing what a change or a moved pin
//                                            invalidated), the audit when selected and CI's coverage step, writes what it judged back, and reports a
//                                            tree whose committed cache that run changed or that holds uncommitted cache files (HFS_CHECK_CACHE_UNWARMED: info, an error only in the pre-push hook's run, STARCI_PUSH_GATE=1), a host
//                                            that cannot write a portable cache (HFS_CHECK_CACHE_UNPORTABLE) or a cache file too large to push: every push carries warm
//                                            records. A missing cache or a fingerprint change selects full automatically. Repeat --gate to select gates (a selector runs
//                                            those gates alone, with no parity and no cache verdict); sonar and codecov select the same combined baseline predictions, not
//                                            server verdicts. --fresh is the escape hatch for a broken or suspect cache: it ignores the records, recomputes the selected
//                                            families from scratch and writes the refreshed records (commit them, then run app check again). Never for routine use.
//                                            --fresh-gate <family> (repeatable) recomputes only that selected family from scratch while the run still judges every family it selects: the release check's partial trust after a red cache verify. --verdict <file> writes what the run says about the committed cache (the sha, the families, pass or fail, forged records, whether the records changed): the verify shards upload it.
//                                            --env local|prod (default local) says what the run is judged fit for: both judge the same code checks; local lists the findings only a
//                                            local-registry loop causes (failure-codes.yaml `localOnly`) as report-only, prod (the hook, CI, the release gate) blocks on them.
//                                            Each family prints one diagnosis line (full or diff and why, checked, reused, findings new, known, fixed);
//                                            progress goes to stderr (--quiet silences it).
//                                            There is one level (contexts/work/lane.md): a lane's gate, a push of dev or main, the release and CI run this same check, which judges the
//                                            whole tree and reuses every record that still stands; `--level` is refused. `audit` and the Sonar server's answer ask an outside service
//                                            (cache/outside-gates.mts): on a person's computer only `--gate audit` and `--gate sonar` ask them, CI asks them on every run.
//                                            --coverage-from <lcov> judges a coverage report produced elsewhere (the merge of a sharded unit run) and records nothing.
//                                            --side be|fe|packages limits the lint gate to one side or to the root packages (a CI matrix runs one per scope). --out <file> writes every finding of the run as ONE
//                                            Sonar Generic Issue Import document (engine ids starci-hfs, eslint, stylelint). --fix runs ESLint and stylelint with --fix before the
//                                            check and is refused unless --gate lint is selected.
//                                            --staged: the guard of the staged files alone (the managed files against their templates, managed/managed.mts, and managed/hygiene.mts: staged .starcistacks paths, the secrets
//                                            guard, the bypass guard and the data guard (`data-in-code`) over every staged file read from the index, a new back-end
//                                            logic file staged without its unit spec); it takes no other flag.
//                                            Every run is under the branch profile of the branch it judges (runtime/scripts/hfs/branch-profile.mts, `branches` of
//                                            .starcistacks/application-stacks.yaml; contexts/work/lane.md): a gate the profile reports runs and records,
//                                            its findings marked `report` and outside the verdict; an off gate does not run; each prints one notice. Where lint
//                                            reports, the lint ratchet (lint/ratchet.mts) refuses the commits since the base that add lint findings to a file they touch.
//                                            --profile prints the profile (with one --gate, only that gate's mode: one word);
//                                            --ratchet is the lint ratchet over the staged files against HEAD. Both take no other flag.
//                                            Exit 1 with any error finding that is not report-only (gate-verdict.mts). The root checks run once and
//                                            the side checks and the machine once per side, the side folder as their root; every path is app-relative.
//   starci app scaffold <name> [--cwd <dir>] [--without <side[,side]>] [--contract graphql|rest] [--base-port <n>]  a new app <dir>/<name>/ (<dir> is the global --cwd): the root
//                                            (hfs.json, package.json, managed files, .starcistacks) and the skeletons of the sides it declares, be and fe unless
//                                            --without leaves one out (contexts/app/stack.md; scaffold/app.mts); --contract rest makes the be api app a rest app. Accepts an empty unborn main Git root.
//                                            The dev base port overlaps no project the machine's registries know (contexts/app/stack.md, scaffoldBase): --base-port
//                                            names one and is refused HFS_SCAFFOLD_BASE_PORT_TAKEN with the next free base; without it the name's base, or the next free hundred.
//   starci app slot <path> [--cwd <dir>] [--json]   which slot owns the path, its tier, allowed imports, required tests.
//   starci app emit [--cwd <dir>]      write be/contracts/<app>/schema.graphql of every api app that serves GraphQL (emit/contracts.mts):
//                                            printSchema(lexicographicSortSchema) of the resolvers the app root composes; no env, no database, no network.
//   starci app coverage merge --out <lcov> <lcov-or-dir>...  the lcov reports of the sharded unit run merged into one (coverage/cli.mts; the managed CI coverage job)
//   starci app artifact key --kind image|chart --name <name> --file <Dockerfile>|--path <chart>  the content key of one built artifact (ci/artifact.mts; the managed images.yml)
//   starci app audit [--omit-dev] [--level <level>]  the production dependency audit judged against .starcistacks/security/audit-exceptions.yaml (audit/cli.mts; the managed CI step and the pre-push parity)
//   starci app add service <dir> <name> [--inject <Decorator>=<module>:<Type> | <Class>=<module>]... [--cwd <dir>]
//                                            a back-end `<name>.service.ts` and its `<name>.service.spec.ts` skeleton (scaffold/service.mts; <dir> is
//                                            relative to be/): the spec is built
//                                            with Test.createTestingModule, one provider per constructor dependency (kit doubles from @starci/jest-preset),
//                                            one placeholder it per public method. Never overwrites a file.
//   starci app add image [--cwd <dir>]                  the Dockerfile of every declared app that has none, from the image canon (scaffold/image.mts); never overwrites
//   starci app add spec <file>.service.ts [--cwd <dir>]  the spec skeleton of an existing service, read from its constructor with the repository's TypeScript
//                                            (service, spec and image take only what is written here: an option another noun takes is refused, as --inject is on every other noun)
//   starci app desktop init | doctor | build [--target <os>] [--debug] [--bundles <list>] | dev | keygen --out <file>   the desktop app of a project that declares sides.desktop (desktop/cli.mts,
//                                            contexts/app/stack.md): a Tauri shell around the deployed web app; init declares and renders it, build runs on a machine with Rust, CI builds every system.
//   starci test world <up|down|status> [--stack <dir>] [--services <list>] [--k3d] [--force] [--json]   the local test world (the installed @starci/test-world cli), on request
//   starci app stack <action> --env <env> [--execute]
//                                            the Swarm deploy tooling of stack/ (dry run unless --execute; never prints a secret value).
//   starci app secret init | set --env <env> <slug> <KEY> [--generate <bytes>] | get --env <env> <slug> [KEY] --to-file [--reveal]
//   starci app secret unset --env <env> <slug> <KEY> [--execute] | rename --env <env> <slug> <OLD> <NEW> [--execute] | remove --env <env> <slug> [--execute] [--force-nonempty]
//   starci app secret materialize --env <env> | list --env <env> | verify --env <env> | recipients --env <env> [--add|--remove <age1...|owner>] [--execute]
//                                            dotenv custody in .starcistacks, public age rule initialization, private KEY files outside Git;
//                                            values reach stdout only when get explicitly receives --reveal.
//   starci app ci secret set <NAME> [--from-custody] [--env E | --dependabot] [--repo owner/name] [--execute]  stdin or the explicit service custody binding; dry until --execute.
//   starci app ci var set <NAME> [--env E] [--value v] [--execute] | var sync [--execute] | verify [--json] | local [--execute]
//                                            declared GitHub CI custody; verify compares names, scopes and public values; local prints the CI plan, --execute runs it.
//   starci app db new [--contract] <kebab-name> | baseline | restamp --map <restamp.yaml> | migrate | bootstrap --db-url-env <SUPERUSER_URL_ENV> [--database a,b] | adopt [--image <ref>] | post-cutover | dump | size | restore <file> | drift   [--database <name>] [--db-url-env <NAME>]
//                                            adopt takes over a database another tool built: it refuses unless the live schema equals bootstrap + baseline, then runs the bootstrap, creates the history table and
//                                            records the baseline applied (dry run by default, --execute applies); the psql and pg_dump of every db verb run from the pinned postgres image when the host has none.
//                                            bootstrap is the SUPERUSER step (roles of the selected databases + the shared auth/storage/extensions objects of db/bootstrap.sql), idempotent, dry run by default; migrate refuses a fresh database until it ran (DB_SHARED_BOOTSTRAP_MISSING).
//                                            baseline and restamp preview and mutate only with --execute; migrate without --execute prints the plan and compares
//                                            the database with the repo (exit 0 agree, 1 drift, 2 refused).
//                                            size prints the bytes of every declared database as json; dump --passphrase-env <NAME> writes one encrypted file the passphrase of that variable opens;
//                                            restore <file> --passphrase-env <NAME> [--replace] [--execute] puts it back into the same databases, one transaction each (db/restore.mts).
//   starci app add <api|webhook|realtime|saga|job|reactor|queue|projection> <name> [--event <event> --from <service> --service <Class>=<module>] [--owner <service> --failed <event> --done <event>] [--connection <name>] [--cwd <dir>]
//                                            exactly that kind's file tree, generated FROM the files: tree of its pattern topic (knowledge/patterns/be) with the
//                                            one template body of each entry (templates/be/patterns), plus the platform capabilities it needs when they are missing;
//                                            it registers the patterns and the trigger kind in hfs.json (sides.be.patterns, sides.be.kinds). Never overwrites a file (scaffold/add.mts).
//   starci app add connection <name> --owner <api|worker app> [--isolation database|schema] [--env-prefix <PREFIX>] [--cwd <dir>]
//                                            one more database connection of an app: the hfs.json entry, its platform/database files, the rosters, the dev database and the production secret (scaffold/add-connection.mts)
//   starci app add <block|frame|composite|branch|leaf> <name> [--shapes a,b,c] [--read <read>] [--app <fe app>] [--cwd <dir>]
//   starci app add <page|layout> <route> [--blocks a,b] [--tabs a,b (page)] | overlay <name> --kind modal|drawer [--form]   a route page, segment layout
//                                            or overlay owner (scaffold/add-fe-page.mts, add-fe-layout.mts, add-fe-overlay.mts).
//                                            one front-end unit in the shape-slot pattern from templates/fe/units (scaffold/add-fe-unit.mts); the
//                                            first block writes the app's one copy of the status owners. Never overwrites a unit.
// The flags of every verb are those of USAGE below, generated from the parser tables that refuse every other flag.
// Every finding names a why code and carries its Vietnamese text. check and slot read the app, never write to it. Exit codes:
// 0 clean, 1 error findings, 2 a refusal or bad usage.
import fs from 'node:fs';
import { type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMain } from '../runtime/scripts/lib/is-main.mjs';
import { checkSelectedStructure, explainPath, readWhy, trackedFiles, untrackedFiles, withCheckProofs, type CheckFinding } from "../runtime/scripts/hfs/check.mjs"
import { selectedArchitecture } from "../cache/architecture-index.mjs"
import { checkProgramFiles, dependantFiles } from "./check-files-programs.mjs"
import { checkProjectFiles, selectedCoverage } from "./check-files-project.mjs"
import { containedPath } from "../runtime/scripts/lib/path-key.mjs"
import { inputDiff, readBaseline, saveBaseline } from "../cache/input-diff.mjs"
import { createContentIndex, inCacheDir } from "../cache/content-index.mjs"
import { judgedCounts, withWhy } from '../runtime/scripts/hfs/check-results.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { secretMain } from '../runtime/scripts/hfs/secret.mjs';
import { dbBaselineMain } from '../runtime/scripts/hfs/db-baseline-verb.mjs';
import { dbRestampMain } from '../runtime/scripts/hfs/db-restamp-verb.mjs';
import { formatCoverageReport } from '../runtime/scripts/hfs/coverage-from.mjs';
import { gateVerdict } from '../runtime/scripts/hfs/gate-verdict.mjs';
import { activeProfile, familyModes, offLine, profileLabel, profileNotices, selectedModes, type ActiveProfile } from "../runtime/scripts/hfs/branch-profile.mjs"
import { PROFILE_GATES } from '../runtime/scripts/lib/stack-declaration.mjs';
import { buildTree, treeLines } from '../runtime/scripts/hfs/tree/build-tree.mjs';
import {  HfsSlotsError, SIDES, declaredAppSides, loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { branchHygieneFindings, indexedApp, runWorkHygiene } from '../managed/hygiene.mjs';
import { managedFileFindings } from '../managed/managed.mjs';
import { STYLE_GLOB, ManagedError, bundledPresets } from '../managed/index.mjs';
import { emitContractsAsync } from '../emit/contracts.mjs';
import { ScaffoldError, newService, newSpec } from '../scaffold/service.mjs';
import { ScaffoldRefusal } from '../scaffold/scaffold-gate.mjs';
import { addKind } from '../scaffold/add.mjs';
import { DESKTOP_USAGE, DesktopRefusal, desktopMain } from '../desktop/cli.mjs';
import { scaffoldApp, scaffoldBase, settleScaffoldBranches, type LockResult, type ScaffoldBranches } from '../scaffold/app.mjs';
import { machinePeers, type MachinePeers } from '../stack/local-peers.mjs';
import { PROJECT_SIDES, isProjectSide, type ProjectSide } from '../runtime/scripts/hfs/project-sides.mjs';
import { CONTRACT_KINDS, type ContractKind } from '../runtime/scripts/hfs/contract-kind.mjs';
import { SideRefusal, addNounSides, requireSides } from '../runtime/scripts/hfs/side-gate.mjs';
import { newImages } from '../scaffold/image.mjs';
import { PACKAGES, cachedLinters, eslintRepository, lintSelectedFiles, runLinter as nativeLinter, type CachedLinters } from "../lint/run.mjs"
import { devBranchFinding } from '../runtime/scripts/hfs/dev-branch.mjs';
import { changedSince, regionLostFindings } from '../runtime/scripts/hfs/rules/gallery-coupling.mjs';
import { liveStateFindings } from '../stack/local-live-checks.mjs';
import { stackContext } from '../stack/context.mjs';
import { COVERAGE_NEW_CODE, LINT_NEW_CODE, newCodeCoverageFindings, newCodeLintFinding, onChangedLine } from '../cache/new-code.mjs';
import { committedLintCounts, landingBase, rangeTouched, ratchetBase, ratchetFindings, sessionLintCounts, stagedTouched } from '../lint/ratchet.mjs';
import { newCodeSince, runSonarForApp, runTestForApp, runTestShard, runTypesForApp } from '../cache/app-families.mjs';
import { asksOutside } from '../cache/outside-gates.mjs';
import type { EslintResult } from "../cache/lint-family.mjs"
import { cacheStatus, createDiskSession, type DiskSession } from '../cache/session.mjs';
import { type InstalledManifests, installDifference, installElsewhere, installRemedy } from '../cache/install-record.mjs';
import { freshnessFindings } from '../cache/freshness.mjs';
import { git as cacheGit } from '../cache/git.mjs';
import { FORGED } from '../cache/trust.mjs';
import { checkVerdictOf } from '../release/cache-verify-verdict.mjs';
import { CHECK_ENVS, checkEnvOf, judgedForEnv, localOnlyCodes, localReported, localVerdictLine, type CheckEnv } from '../runtime/scripts/hfs/check-env.mjs';
import { identityGuardFindings } from '../runtime/scripts/hfs/secret-identity-guard.mjs';
import { cutoverDeclarationFindings, cutoverLines, cutoverReports, judgedForCutover, type CutoverReport } from '../runtime/scripts/hfs/check-cutover.mjs';
import { declaredCutovers, todayOf } from '../runtime/scripts/lib/stack-cutover.mjs';
import { DEFAULT_FAMILIES, mergeAppPass, runAnalysesStep, runFormatStep, runStructureStep, type AppPassParts, type AppRunInput } from '../cache/run.mjs';
import { CHECK_GRAPH, READS_PREPARED, brokenSteps, formatStepRows, partsInTurn, runPlan, stepRow, type StepBody, type StepId, type StepVerdict } from '../cache/schedule.mjs';
import type { Orchestrate } from '../runtime/scripts/api/node/plan.mjs';
import { asOneStep, orchestratorOf, type CommandRun } from '../cache/steps.mjs';
import { prepareFindings, prepareInputs, unmadeOf, type Prepared } from '../cache/prepare.mjs';
import type { StructureAnalyses } from '../cache/hfs-family.mjs';
import { driftNotJudged, runParityFamilies } from '../cache/parity-family.mjs';
import { PROJECT_CHECK_FAILED, runProjectChecks } from '../cache/project-checks.mjs';
import { unfollowedLines } from '../cache/unfollowed.mjs';
import { NIVOOS_PACKAGE_CHECK, runNivoosPackageChecks } from '../cache/nivoos-package-check.mjs';
import { DIST_CHECK_FAILED, DIST_DRIFT, DIST_TOOL_MISSING, inCi, runDistributionChecks } from "../cache/distribution-checks.mjs"
import { machineStore } from '../cache/machine-store.mjs';
import { LINT_REPORT, runSonarScan } from '../cache/sonar-scan-family.mjs';
import { createProgress, elapsedText, silentProgress } from '../cache/progress.mjs';
import { familyLine } from '../cache/report.mjs';
import { writeRunLog } from '../cache/run-log.mjs';
import { CACHE_DIR, APP_CHECK_FAMILIES as FAMILIES, type FamilyId, type FamilyReport } from '../cache/types.mjs';
import { SECRET_CODES as SECRET_CODE_LIST } from '../cache/hfs-family.mjs';
import { linterReport, mergeReports, sonarReport, sourceRootsOf, writeReport } from '../lint/sonar.mjs';
import { stylelintFindings } from '../lint/stylelint-findings.mjs';
import { ACTIONS as STACK_ACTIONS, FLAGS as STACK_FLAGS, OPERANDS as STACK_OPERANDS, READ_ONLY as STACK_READ_ONLY, REPEAT as STACK_REPEAT, VALUE as STACK_VALUE, stackMain as deployStackMain } from '../stack/cli.mjs';
import { RELEASE_CHECK_FLAG, RELEASE_CHECK_FLAGS, RELEASE_FLAGS, releaseCheckMain, releaseMain } from '../release/index.mjs';
import { SPEC as DB_MIGRATE_FLAGS, dbMigrateMain } from '../db/migrate.mjs';
import { SPEC as DB_BOOTSTRAP_FLAGS, dbBootstrapMain } from '../db/bootstrap.mjs';
import { SPEC as DB_POST_CUTOVER_FLAGS, dbPostCutoverMain } from '../db/post-cutover.mjs';
import { SPEC as DB_DUMP_FLAGS, dbDumpMain } from '../db/dump.mjs';
import { SPEC as DB_SIZE_FLAGS, dbSizeMain } from '../db/size.mjs';
import { SPEC as DB_RESTORE_FLAGS, dbRestoreMain } from '../db/restore.mjs';
import { DATA_USAGE, dataMain } from '../data/cli.mjs';
import { SPEC as DB_NEW_FLAGS, dbNewMain } from '../db/new.mjs';
import { SPEC as DB_DRIFT_FLAGS, dbDriftMain } from '../db/drift.mjs';
import { SPEC as DB_ADOPT_FLAGS, dbAdoptMain } from '../db/adopt.mjs';
import { BASELINE_OPTIONS, DB_BOOLEAN_OPTIONS } from '../runtime/scripts/hfs/db-baseline-verb.mjs';
import { RESTAMP_OPTIONS } from '../runtime/scripts/hfs/db-restamp-verb.mjs';
import { SECRET_VERBS, secretUsage } from '../runtime/scripts/hfs/secret.mjs';
import { BOOLEAN as CI_BOOLEAN, COMMANDS as CI_COMMANDS } from '../ci/cli.mjs';
import { LOCAL_FLAGS as CI_LOCAL_FLAGS } from '../ci/local.mjs';
import { USAGE as COVERAGE_USAGE } from '../coverage/cli.mjs';
import { USAGE as AUDIT_USAGE } from '../audit/cli.mjs';
import { USAGE as ARTIFACT_USAGE } from '../ci/artifact.mjs';
import { declaredUnits, resolveUnit, undeclaredEnvironmentKeys, undeclaredStackMessage } from '../runtime/scripts/lib/stack-units.mjs';
import { findStackDeclaration } from '../runtime/scripts/lib/stack-declaration.mjs';
import type { VerbIo } from '../release/index.mjs';
import type { GhSpawn } from '../ci/github.mjs';
import type { Prompt } from '../runtime/scripts/hfs/secret-prompt.mjs';
import type { AgeHost, SecretToolOverrides } from '../runtime/scripts/hfs/secret-init.mjs';
import type { SecretSops } from '../runtime/scripts/hfs/secret-sops.mjs';
import { checkBatch, formatFiles, loadPrettier, type Prettier } from "../managed/format.mjs"
import { lsFiles } from '../runtime/scripts/api/git/ls-files.mjs';
import { createHash } from 'node:crypto';
import type { LinterRunner } from '../lint/run.mjs';
import type { Presets } from '../managed/index.mjs';

// reason: results of the check machine and the declaration readers (runtime/scripts/hfs/*.mjs) are plain objects whose shape those modules own; this entry only prints them
type Dynamic = any;

/** The flags a verb takes, by kind. */
interface FlagTable { boolean?: readonly string[]; value?: readonly string[]; list?: readonly string[] }
/** The parsed arguments of a verb: the operands and each flag by name. */
interface Opts { positional: string[]; [flag: string]: string | boolean | string[] | undefined }
/** A value flag as parse stores it: the string given, else undefined. */
const valueFlag = (opts: Opts, flag: string): string | undefined => { const given = opts[flag]; return typeof given === 'string' ? given : undefined; };
/** A boolean flag as parse stores it: true when given, else undefined. */
const booleanFlag = (opts: Opts, flag: string): boolean | undefined => { const given = opts[flag]; return typeof given === 'boolean' ? given : undefined; };
/** A list flag as parse stores it: every value given, else undefined. */
const listFlag = (opts: Opts, flag: string): string[] | undefined => { const given = opts[flag]; return Array.isArray(given) ? given : undefined; };
/** The app IO every verb receives: the working directory, writers, environment and the injectable seams. */
interface AppIo {
  cwd: string; harness?: { version?: string; role?: string; openTicket?: (ticket: unknown) => unknown } | undefined;
  stdout: (text: string) => unknown; stderr: (text: string) => unknown; presets?: Presets | undefined; prettier?: Prettier | undefined; lock?: ((root: string) => LockResult) | undefined;
  /** The git settle of a new app (settleScaffoldBranches); a spec hands a double. */
  settleBranches?: ((root: string, name: string) => ScaffoldBranches) | undefined;
  /** The other projects of the machine the scaffold's base is checked against (machinePeers); a spec hands a fixed list. */
  peers?: (() => MachinePeers) | undefined;
  // stdin reaches ci (text or a function) and secret (a function or a stream): main passes the shape both take.
  run?: unknown; stackMain?: ((argv: string[], io: { cwd: string; out: unknown; err: unknown }) => unknown) | undefined; env: NodeJS.ProcessEnv; stdin?: (() => string) | undefined; prompt?: Prompt | undefined;
  hostIdentity?: AgeHost | null | undefined; sops?: SecretSops | null | undefined; tools?: ({ spawn?: GhSpawn | undefined } & SecretToolOverrides) | undefined; platform?: NodeJS.Platform | undefined; stackIo?: Record<string, unknown> | undefined; runLinter?: LinterRunner | undefined;
  lintScopes?: Map<string, (file: string) => boolean> | undefined;
  /** The @starci/hfs whose digest the records are kept under, for a spec: the one that runs unless named. */
  hfsDir?: string | undefined;
  structureResolver?: Parameters<typeof checkSelectedStructure>[5];
  watcher?: Parameters<typeof selectedArchitecture>[0]["watcher"];
  resident?: (((gate: string, files: string[], tracked: string[]) => Promise<(FileDiagnostics & { reasons: string[] }) | undefined>) & {
    install?: (gates: string[]) => Promise<string | null | undefined>
  }) | undefined;
  checkApp?: ((args: Dynamic) => Dynamic) | undefined;
  /** The CLI's orchestrator: it runs the plan a verb hands it, every step a CLI command or a judge of this package (cache/steps.mts). */
  orchestrate?: Orchestrate | undefined;
  /** --quiet: no progress on stderr (the diagnosis stays). */
  quiet?: boolean | undefined; stderrIsTty?: boolean | undefined;
}
/** The options of main: every seam of the app IO, each optional. */
type MainOptions = { [K in keyof AppIo]?: AppIo[K] | undefined };
/** A verb parsed here: its runner, the only flags it takes and the usage forms. */
interface ParsedVerb extends FlagTable {
  run: (opts: Opts, io: AppIo) => number | Promise<number>; forms: { operands?: string; flags?: string[]; only?: FlagTable }[];
}
type UsageForm = ParsedVerb['forms'][number];

/** An argument the parser refuses (an unknown flag, a missing value, a form a verb does not take): the one error `main` follows with the usage. */
export class UsageError extends Error {}

export const VERBS = Object.freeze(['scaffold', 'add', 'check', 'stack', 'world', 'desktop', 'release', 'slot', 'emit', 'secret', 'ci', 'db', 'data', 'coverage', 'audit', 'uiaudit', 'shape', 'draw', 'artifact']);
const DATABASE_VERBS = new Map<string | undefined, (argv: string[], io: VerbIo) => Promise<number> | number>([['baseline', dbBaselineMain], ['restamp', dbRestampMain],['migrate', dbMigrateMain], ['bootstrap', dbBootstrapMain], ['post-cutover', dbPostCutoverMain], ['dump', dbDumpMain], ['size', dbSizeMain], ['restore', dbRestoreMain], ['new', dbNewMain], ['drift', dbDriftMain], ['adopt', dbAdoptMain]]);

/**
 * The verbs parsed here, each with the only flags it takes ({ boolean, value, list }); a flag of another verb is refused, never ignored.
 * `forms` are its usage lines: the operands and, where a form takes fewer flags than the verb, its own.
 */
/** The flags of the add nouns that generate a file tree from a pattern (service, spec and image take none of them, and --inject is only theirs). */
const ADD_FLAGS: FlagTable = { value: ['--event', '--from', '--service', '--connection', '--owner', '--failed', '--done', '--shapes', '--read', '--app', '--kind', '--blocks', '--tabs', '--isolation', '--env-prefix'], boolean: ['--fe', '--form'] };
/** The repeatable selector of `app check`; its values are the canonical family vocabulary. */
const GATE_FLAGS = ['--gate'] as const;
/** The lists `app check` takes: the families to run, and the families to recompute from scratch while the run still judges all it selects (`--fresh-gate`, the release's partial trust). */
const CHECK_LISTS = ['--gate', '--fresh-gate'] as const;
/** Both quality selectors dispatch to the existing combined Sonar/Codecov baseline family. */
const CHECK_GATES = [...FAMILIES, 'codecov'] as const;
const PARSED: Record<string, ParsedVerb> = {
  scaffold: { run: scaffoldMain, value: ['--registry-visibility', '--without', '--contract', '--base-port'], forms: [{ operands: '<name>' }] },
  add: {
    run: addMain, ...ADD_FLAGS, list: ['--inject'],
    forms: [
      { operands: '<api|webhook|realtime|saga|job|job-progress|reactor|queue|projection|cli|table|app|connection|block|frame|composite|branch|leaf|page|overlay|layout> <name>', only: ADD_FLAGS },
      { operands: 'service <dir> <name>', only: { list: ['--inject'] } },
      { operands: 'spec <file>.service.ts', flags: [] },
      { operands: 'image', flags: [] },
    ],
  },
  check: { run: checkMain, value: ['--coverage-from', '--shard', '--side', '--out', '--env', '--verdict'], list: [...CHECK_LISTS, "--files"], boolean: ['--json', '--staged', '--fix', '--fresh', '--profile', '--ratchet', '--compute-diff', '--save-baseline', '--cache-status', '--build-tree'], forms: [
    { only: { boolean: ['--json', '--fix', '--fresh'], list: CHECK_LISTS, value: ['--coverage-from', '--shard', '--side', '--out', '--env', '--verdict'] } },
    { operands: "--build-tree", only: { boolean: ["--json"] } },
    { operands: "--compute-diff", only: { boolean: ["--json"], list: GATE_FLAGS } },
    { operands: "--save-baseline", only: { boolean: ["--json"] } },
    { operands: "--cache-status", only: { boolean: ["--json"], list: GATE_FLAGS } },
    { operands: `--gate <${CHECK_GATES.join("|")}>... --files <path>[,<path>...]...`, only: { boolean: ["--json"] } },
    { only: { boolean: ['--staged'] } }, { only: { boolean: ['--ratchet'] } }, { only: { boolean: ['--profile', '--json'], list: GATE_FLAGS } }] },
  slot: { run: slotMain, boolean: ['--json'], forms: [{ operands: '<path>' }] },
  emit: { run: emitMain, forms: [{}] },
};
const flagsOf = (spec: FlagTable): readonly string[] => [...(spec.boolean ?? []), ...(spec.value ?? []), ...(spec.list ?? [])];
const ADD_FLAGS_ALL = flagsOf(ADD_FLAGS);
/** Every flag some parsed verb takes: naming one on a verb that does not take it says so. */
const PARSED_FLAGS = new Set(Object.values(PARSED).flatMap(flagsOf));

/** The placeholder of a value flag in the usage; any other prints as <name>. */
const PLACEHOLDERS: Record<string, string> = {
  '--gate': `<${CHECK_GATES.join('|')}>`,
  '--registry-visibility': 'public|private', '--without': '<be|fe|packages>[,...]', '--contract': 'graphql|rest', '--base-port': '<port>', '--side': 'be|fe|packages', '--env': CHECK_ENVS.join('|'), '--base': '<ref>', '--coverage-from': '<lcov>', '--shard': '<i>/<n>', '--inject': '<binding>',
  '--event': '<event>', '--from': '<service>', '--service': '<Class>=<module>', '--owner': '<service>', '--failed': '<event>', '--done': '<event>',
  '--shapes': '<a,b,c>', '--blocks': '<a,b>', '--tabs': '<a,b>', '--kind': 'modal|drawer', '--isolation': 'database|schema', '--env-prefix': '<PREFIX>', '--image': '<service>=<ref>', '--sha': '<sha>',
  '--previous': '<release>', '--release': '<release>', '--out': '<path>', '--since': '<ISO>', '--timeout': '<seconds>', '--retry': '<seconds>',
  '--keep': '<release.json>', '--ssh-cmd': '<command>', '--extra-compose': '<file>', '--target-binding': '<json>', '--db-url-env': '<NAME>', '--database': '<name>',
  '--backup-out': '<dir>', '--db-service': '<service>', '--reason': '<text>', '--remote': '<name>', '--tag-prefix': '<prefix>',
  '--backfill': '<tag>', '--green-at': '<ISO>', '--stamp': '<version>', '--map': '<restamp.yaml>', '--drop-extension': '<a,b>',
  '--drop-pgmq-queue': '<q,job_*>', '--seed-tables': '<t1,t2>', '--repo': '<owner/name>', '--jobs': '<id,...>', '--parallel': '<n>', '--logs': '<dir>',
};
const flagUsage = (flag: string, { value = false, repeat = false, placeholders = PLACEHOLDERS }: { value?: boolean; repeat?: boolean; placeholders?: Record<string, string> } = {}): string => `[${flag}${value ? ` ${placeholders[flag] ?? `<${flag.slice(2)}>`}` : ''}]${repeat ? '...' : ''}`;
const line = (...parts: unknown[]): string => parts.flat().filter(Boolean).join(' ');
/** The flags of a { boolean, value, list } spec as usage text. */
const specUsage = ({ boolean = [], value = [], list = [] }: FlagTable, placeholders: Record<string, string> = PLACEHOLDERS): string[] => [
  ...boolean.map((flag) => flagUsage(flag)),
  ...value.map((flag) => flagUsage(flag, { value: true, placeholders })),
  ...list.map((flag: string) => flagUsage(flag, { value: true, repeat: true, placeholders })),
];
/** A dbOptions list (bare names) as a spec; --cwd is the global flag. */
const dbSpec = (names: readonly string[]): FlagTable => ({ boolean: names.filter((name) => DB_BOOLEAN_OPTIONS.includes(name)).map((name) => `--${name}`), value: names.filter((name) => name !== 'cwd' && !DB_BOOLEAN_OPTIONS.includes(name)).map((name) => `--${name}`) });
const DATABASE_USAGE: [string, string, FlagTable][] = [['new', '<kebab-name>', DB_NEW_FLAGS], ['baseline', '', dbSpec(BASELINE_OPTIONS)], ['restamp', '', dbSpec(RESTAMP_OPTIONS)],['migrate', '', DB_MIGRATE_FLAGS], ['bootstrap', '', DB_BOOTSTRAP_FLAGS], ['post-cutover', '', DB_POST_CUTOVER_FLAGS], ['dump', '', DB_DUMP_FLAGS], ['size', '', DB_SIZE_FLAGS], ['restore', '<file>', DB_RESTORE_FLAGS], ['drift', '', DB_DRIFT_FLAGS], ['adopt', '', DB_ADOPT_FLAGS]];

/** The usage of each verb, from the tables its parser refuses every other flag with (held by main.spec.mjs). */
const VERB_USAGE: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(PARSED).map(([verb, spec]) => [verb, spec.forms.map((form: UsageForm) => line(`starci app ${verb}`, form.operands,
    specUsage(form.only ?? (form.flags === undefined ? spec : { value: form.flags }))))])),
  world: ['starci test world <up|down|status> [--stack <dir>] [--services <list>] [--k3d] [--force] [--json]'],
  desktop: [...DESKTOP_USAGE],
  stack: [
    ...STACK_ACTIONS.map((action) => line(`starci app stack ${action}`, STACK_OPERANDS[action], STACK_READ_ONLY.includes(action) ? flagUsage('--env', { value: true }) : '--env <env>',
      STACK_FLAGS[action].map((flag: string) => flagUsage(flag, { value: STACK_VALUE.has(flag), repeat: STACK_REPEAT.has(flag) })), '[--json]')),
    // The dev actions of a docker-compose environment (stack/local-cli.mts); prepare, status and verify above answer them too.
    'starci app stack cutover [--json]',
    'starci app stack doctor --env <env> [--json]',
    'starci app stack up --env <env> [--execute] [--timeout <seconds>] [--only <service>] [--with <process>[,<process>]] [--watch] [--json]',
    'starci app stack restart --env <env> --process <name>[,<name>] [--execute] [--timeout <seconds>] [--watch] [--json]',
    'starci app stack down --env <env> [--execute] [--json]',
    'starci app stack logs --env <env> --service <name> [--lines <n>] [--json]',
    '  run-command: a declared command with `stdin: generated-password` and `recipients` gets a password made on the server, returned only encrypted; one that declares neither reads none',
  ],
  release: Object.entries(RELEASE_FLAGS).map(([action, spec]) => line(`starci app release ${action}`, specUsage(spec))),
  secret: SECRET_VERBS.map((verb: string) => line(`starci app secret ${verb}`, secretUsage(verb))),
  ci: [
    ...Object.entries(CI_COMMANDS).map(([command, options]) => line(`starci app ci ${command}`, command.endsWith(' set') ? '<NAME>' : '',
      options.map((name) => flagUsage(`--${name}`, { value: !CI_BOOLEAN.has(name) })))),
    line('starci app ci local', specUsage(CI_LOCAL_FLAGS)),
  ],
  db: DATABASE_USAGE.map(([verb, operands, spec]) => line(`starci app db ${verb}`, operands, specUsage(spec, { ...PLACEHOLDERS, '--image': '<ref>', '--out': '<dir>' }))),
  data: [...DATA_USAGE],
  coverage: COVERAGE_USAGE.replace(/^usage: /, '').split(' | ').map((text) => text.replace(' [--cwd <dir>]', '')),
  audit: [AUDIT_USAGE.replace(/^usage: /, '').replace(' [--cwd <dir>]', '')],
  artifact: ARTIFACT_USAGE.replace(/^usage: /, '').split(' | ').map((text) => text.replace(' [--cwd <dir>]', '')),
  uiaudit: ['starci test ui-audit <area>/<screen> [--builder <agent>] [--auditor <agent>] [--out <brief.md>]', 'starci test ui-audit-close <area>/<screen> --reason <why>'],
  shape: ['starci test ui-review <record> --by <model> --out <brief.md> [--again]', 'starci test ui-review --all --by <model> --out <brief.md>'],
  draw: ['starci app draw <shot> [--execute] [--redraw] [--json]'],
};
// The release check is a form of `check` (release/index.mts releaseCheckMain).
VERB_USAGE.check = [...(VERB_USAGE.check ?? []), line('starci app check --release', specUsage(RELEASE_CHECK_FLAGS as FlagTable))];
const EVERY_VERB = 'every verb: [--cwd <dir>] [--quiet] [--help]\n';
export const USAGE = `${VERBS.flatMap((verb) => VERB_USAGE[verb]).join('\n')}\n${EVERY_VERB}`;
/** What `--help` prints: the lines of the verb it stands after, or of every verb when it stands alone. */
const usageOf = (verb: string | undefined): string => {
  const lines = verb === undefined ? undefined : VERB_USAGE[verb];
  return lines === undefined ? USAGE : `${lines.join('\n')}\n${EVERY_VERB}`;
};
const PER_CODE_LIMIT = 25;

/** Splits the arguments of a parsed verb into { positional, <flag>: value }; a flag the verb does not take, a repeated single value or a missing value is refused. */
function parse(verb: string, argv: readonly string[]): Opts {
  const { boolean = [], value = [], list = [] } = PARSED[verb] as ParsedVerb;
  const opts: Opts = { positional: [] };
  const args = argv.values();
  for (const arg of args) {
    if (!arg.startsWith('--')) {
      opts.positional.push(arg);
      continue;
    }
    const [flag, inline] = arg.split(/=(.*)/s) as [string, string | undefined];
    const key = flag.slice(2);
    // `--level` named two levels of the check; there is one, so it is refused by name in every spelling, never ignored.
    if (verb === 'check' && flag === '--level') throw new UsageError('--level is gone: app check has one level. Run `starci app check` for the whole check, or `starci app check --gate <gate>` for one part.');
    if (boolean.includes(flag) && inline === undefined) opts[key] = true;
    else if (value.includes(flag) || list.includes(flag)) {
      const given: string | undefined = inline ?? args.next().value;
      if (!given || given.startsWith('--')) throw new UsageError(`${flag} needs a value`);
      if (list.includes(flag)) opts[key] = [...((opts[key] as string[] | undefined) ?? []), ...(flag === "--gate" ? given.split(",") : [given])];
      else if (opts[key] !== undefined) throw new UsageError(`${flag} may be given only once`);
      else opts[key] = given;
    } else if (boolean.includes(flag)) throw new UsageError(`${flag} takes no value`);
    else throw new UsageError(PARSED_FLAGS.has(flag) ? `starci app ${verb} takes no ${flag}` : `unknown flag ${flag}`);
  }
  return opts;
}

function machineDescription(machine: Dynamic): string {
  if (machine.status !== 'ran') return `skipped, ${machine.reason}`;
  const owners = machine.paths ? ` (owners ${machine.paths.join(', ')})` : '';
  return `ran over ${machine.files} source files${owners}`;
}

function contractDescription(contracts: Dynamic): string {
  if (contracts.status !== 'checked') return `skipped, ${contracts.reason}`;
  const apps = contracts.apps.map((app: Dynamic) => `${app.app}/${app.artifact} ${app.status}`).join(', ') || 'no api app';
  return `emitted and compared, ${apps}`;
}

function printCheckOverview(result: Dynamic, out: (text: string) => unknown): void {
  out(`starci app check ${result.repoRoot} (profile ${result.profile ?? 'unknown'}, manifest ${result.manifest}, ${result.tracked} tracked paths)
`);
  if (result.untracked > 0) out(`  untracked: ${result.untracked} file${result.untracked === 1 ? '' : 's'} git neither tracks nor ignores, not judged (the check reads the index, as a commit and CI do); \`git add -A\` (or \`git add <path>\`) includes them, \`git status\` names them
`);
  for (const report of (result.families ?? []) as FamilyReport[]) out(`  ${familyLine(report)}
`);
  for (const line of formatStepRows(result.steps ?? [], elapsedText)) out(`${line}
`);
  for (const warning of (result.cacheWarnings ?? []) as string[]) out(`  cache: ${warning}
`);
  for (const notice of (result.branchProfile?.notices ?? []) as string[]) out(`  ${notice}
`);
  for (const line of (result.predictions ?? []) as string[]) out(`  ${line.trim()}
`);
  out(`  architecture machine: ${machineDescription(result.machine)}
`);
  if (result.contracts) out(`  contract snapshots: ${contractDescription(result.contracts)}
`);
  if (result.eslint) {
    const sides = (Object.entries(result.eslint.sides) as [string, Dynamic][]).map(([side, run]) => `${side}: ${run.files} files${run.skipped ? ` (${run.skipped})` : ''}`).join(', ');
    out(`  ESLint: ${sides}
`);
    for (const error of result.eslint.errors) out(`  ${error.startsWith('stylelint ') ? 'stylelint' : 'ESLint'} tool error: ${error}
`);
  }
}

/** What an agent applies by hand for a managed file (managed/difference.mts), set in under its finding. */
const differenceText = (difference: unknown): string => (typeof difference === 'string' ? `${difference.replace(/\n$/, '').split('\n').map((text) => `      ${text}`).join('\n')}\n` : '');

/** The guard of the staged files: their hygiene, then the managed files against their templates. */
async function stagedGuard({ cwd: repoRoot, stdout: out, presets }: AppIo): Promise<number> {
  const hygiene = await runWorkHygiene({ cwd: repoRoot, out: (text) => out(`${text}\n`) });
  if (!fs.existsSync(path.join(repoRoot, 'hfs.json')) && !indexedApp(repoRoot)) return hygiene;
  const findings = await managedFileFindings(repoRoot, { presets, staged: true });
  for (const finding of findings) out(`${finding.code} ${finding.message}\n${differenceText(finding.difference)}`);
  out(`managed files: ${findings.length === 0 ? 'all equal to their templates' : `${findings.length} to edit by hand with the lines above`}\n`);
  return hygiene === 0 && findings.length === 0 ? 0 : 1;
}

/** One finding as the text report lists it. A check writes its file into its message; a linter's message says nothing of where, so its `path:line` leads it. */
export const findingText = (finding: Dynamic): string =>
  finding.engine === undefined ? String(finding.message) : `${String(finding.path)}${typeof finding.line === 'number' ? `:${finding.line}` : ''}: ${String(finding.message)}`;

function printFindingGroup(code: string, list: Dynamic[], out: (text: string) => unknown): void {
  const first = list[0] as Dynamic;
  const label = `${String(first.level).toUpperCase()}${typeof first.cutover === 'string' ? `, CUTOVER PENDING (${first.cutover}), REPORT ONLY` : first.local === true && first.report === true ? ', LOCAL, REPORT ONLY' : first.report === true ? ', REPORT ONLY' : ''}`;
  if (first.engine) out(`\n[${label}] ${code} x${list.length}\n`);
  else out(`\n[${label}] ${code} x${list.length}: ${first.titleVi}\n  ${first.whyVi}\n  -> ${first.nextStepVi}\n`);
  // What an agent applies by hand is the only place that shows what the file must say: it is never cut off.
  const shown = list.filter((finding, index) => index < PER_CODE_LIMIT || finding.difference !== undefined);
  for (const finding of shown) out(`  - ${findingText(finding)}\n${differenceText(finding.difference)}`);
  if (list.length > shown.length) out(`  ... and ${list.length - shown.length} more (use --json for all)\n`);
}

function printCheck(result: Dynamic, out: (text: string) => unknown): void {
  const { counts } = result;
  printCheckOverview(result, out);
  const byCode = new Map<string, Dynamic[]>();
  // A finding a pending cutover reports is listed apart from the blocking ones of the same code.
  const groupOf = (f: Dynamic): string => (typeof f.cutover === 'string' ? `${String(f.code)} ${f.cutover}` : String(f.code));
  for (const f of result.findings) byCode.set(groupOf(f), [...(byCode.get(groupOf(f)) ?? []), f]);
  for (const [group, list] of byCode) printFindingGroup(group.split(' ')[0] as string, list, out);
  const blocking = counts.blocking ?? counts.error;
  const reportParts = [counts.cutover ? `${counts.cutover} for an environment pending cutover` : '', counts.reported ? `${counts.reported} outside the verdict on branch ${result.branchProfile?.profile}` : '', counts.local ? `${counts.local} local, until the restore` : ''].filter(Boolean);
  out(`\n${blocking} blocking error finding${blocking === 1 ? '' : 's'}${counts.reportOnly ? `, ${counts.reportOnly} more reported, not blocking${reportParts.length > 0 ? ` (${reportParts.join('; ')})` : ''}` : ''}, ${counts.warning} warning${counts.warning === 1 ? '' : 's'}, ${counts.info} report-only\n`);
  const off = (result.branchProfile?.gatesOff ?? []) as { gate: string; reason: string }[];
  if (off.length > 0) out(`gates off by declaration, not judged and not counted as passed: ${off.map((entry) => `${entry.gate} (declared: ${entry.reason})`).join('; ')}\n`);
  for (const line of cutoverLines((result.cutover ?? []) as CutoverReport[])) out(`${line}\n`);
  const counting = Object.entries((result.counting ?? {}) as Record<string, number>).sort(([a], [b]) => a.localeCompare(b));
  if (counting.length) out(`counting (warn, not in the verdict): ${counting.map(([rule, count]) => `${rule} ${count}`).join(', ')}\n`);
}

function printNoSlot(e: Dynamic, out: (text: string) => unknown): void {
  out(`  no slot owns this path (${e.code}): ${e.titleVi}\n  ${e.whyVi}\n`);
  if (e.nearest) out(`  nearest slot ${e.nearest.slot}, pattern ${e.nearest.pattern}; matched ${e.nearest.matchedPrefix || '.'}, then expected ${e.nearest.expectedNext ?? 'nothing'}\n`);
}

function printExplain(e: Dynamic, out: (text: string) => unknown): void {
  out(`${e.path}\n`);
  if (e.status === 'no-slot') {
    printNoSlot(e, out);
    return;
  }
  if (e.status === 'ambiguous') { out(`  owned equally by ${e.candidates.join(', ')} (${e.code}): ${e.titleVi}\n`); return; }
  const owner = e.owner ? `  owner ${e.owner.root} (${e.owner.slot})` : '';
  const imports = e.allowedImports ? `may import ${e.allowedImports.join(', ')}; ${e.importRule}` : (e.importRule ?? 'not applicable');
  out(`  slot       ${e.slot}  (${e.pattern})\n  presence   ${e.presence}, ${e.tracking}\n  tier       ${e.tier}${owner}\n`);
  out(`  imports    ${imports}\n`);
  out(`  tests      ${e.tests}: ${e.testsMeaning}\n`);
  if (e.requiredFiles.length) out(`  requires   ${e.requiredFiles.join(', ')}\n`);
  if (e.goesTo) out(`  belongs at ${e.goesTo}\n`);
  if (e.rules) out(`  rules      ${e.rules.join(', ')}\n`);
  if (e.code) out(`  ${e.code}: ${e.titleVi}\n  ${e.whyVi}\n`);
}

/** The family selectors given, as families; none given selects `fallback`. */
function selectedFamilies(opts: Opts, fallback: readonly FamilyId[]): Set<FamilyId> {
  const given = (listFlag(opts, 'gate') ?? []).map((value) => {
    if (value === 'codecov') return 'sonar';
    const family = FAMILIES.find((candidate) => candidate === value);
    if (family === undefined) throw new UsageError(`--gate accepts ${CHECK_GATES.join('|')}; got ${JSON.stringify(value)}`);
    return family;
  });
  return new Set(given.length > 0 ? given : fallback);
}

/** The families a list flag names (`--fresh-gate test`), each one of FAMILIES (`codecov` is the sonar family, as for --gate). */
function familiesNamed(opts: Opts, flag: string): Set<FamilyId> {
  return new Set((listFlag(opts, flag) ?? []).map((value) => {
    const family = FAMILIES.find((candidate) => candidate === (value === 'codecov' ? 'sonar' : value));
    if (family === undefined) throw new UsageError(`--${flag} accepts ${CHECK_GATES.join('|')}; got ${JSON.stringify(value)}`);
    return family;
  }));
}

/**
 * `--verdict <file>`: what this run says about the committed cache, for the release check to read after a red cache verify (release/cache-verify-verdict.mts): the sha, the
 * families it ran, whether it passed, how many committed records it found forged, and whether it left the cache folder different from its commit (the unwarmed condition
 * the verify workflow also asserts; null when git cannot say, which the reader treats as a mismatch).
 */
export function writeCheckVerdict(file: string, repoRoot: string, run: { families: Iterable<FamilyId>; side: string | undefined; ok: boolean; forged: number }): void {
  const head = cacheGit(repoRoot, ['rev-parse', 'HEAD']);
  const status = cacheGit(repoRoot, ['status', '--porcelain', '--untracked-files=all', '--', CACHE_DIR]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(checkVerdictOf({ ...run, head: head.ok ? head.stdout.trim() : '', recordsChanged: status.ok ? status.stdout.trim() !== '' : null }), null, 2)}\n`);
}

/** How a verb uses the cache: `normal` reads and writes it, `bypass` neither reads nor writes. */
type CacheUse = 'normal' | 'bypass';

/** Opens the session of a verb over the tracked files of the app: progress on stderr, `--quiet` silent, a terminal rewriting running lines in place. */
function openSession({ repoRoot, tracked, io, full, use, planned }: { repoRoot: string; tracked: string[]; io: AppIo; full?: Set<FamilyId> | undefined; use: CacheUse; planned: number }): DiskSession {
  const progress = io.quiet === true ? silentProgress : createProgress({ write: (text) => io.stderr(text), tty: io.stderrIsTty === true, planned });
  const elsewhere = installElsewhere(repoRoot);
  if (elsewhere !== null) io.stderr(`CHECK_INSTALL_LINKED: ${elsewhere}: this install is another tree's, so no record is read or written and every gate is judged\n`);
  return createDiskSession({ root: repoRoot, tracked, env: io.env, progress, full, bypass: use === 'bypass' || elsewhere !== null, hfsDir: io.hfsDir });
}

/** The verdicts of the CI comparison (forged, stale, missing) as findings with their why. */
function verdictFindings(session: DiskSession): Dynamic[] {
  const verdicts = session.verdicts();
  if (verdicts.length === 0) return [];
  const why = readWhy(skillRoot, [...new Set(verdicts.map((verdict) => verdict.code))]);
  return withWhy(verdicts.map((verdict) => ({ code: verdict.code, level: verdict.level, path: verdict.path, message: verdict.message })), why);
}

/**
 * The jest preset a new app renders its Sonar exclusions from: the copy this @starci/hfs ships (bundledPresets), the same version the
 * scaffold pins, so `npx starci-harness app scaffold` works before any dependency of the app is installed.
 */
const scaffoldPresets = () => bundledPresets();

/** The value of `--flag <value>` or `--flag=<value>`; a missing value, or one that is a flag, is refused. */
function flagValue(flag: string, arg: string, args: IterableIterator<string>): string {
  const value = arg.startsWith(`${flag}=`) ? arg.slice(flag.length + 1) : args.next().value;
  if (!value || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
  return value;
}

/** The flags every verb takes (--cwd, --quiet, --help), taken out of argv before the verb parses the rest. */
function globalOptions(argv: readonly string[], baseCwd: string): { argv: string[]; cwd: string; quiet: boolean; help: boolean } {
  const options: { argv: string[]; cwd: string; quiet: boolean; help: boolean } = { argv: [], cwd: baseCwd, quiet: false, help: false };
  const args = argv.values();
  for (const arg of args) {
    if (arg === '--cwd' || arg.startsWith('--cwd=')) options.cwd = path.resolve(baseCwd, flagValue('--cwd', arg, args));
    else if (arg === '--quiet') options.quiet = true;
    else if (arg === '--help') options.help = true;
    else options.argv.push(arg);
  }
  return options;
}

async function installedStackMain(cwd: string): Promise<(argv: string[], io: { cwd: string; out: unknown; err: unknown }) => unknown> {
  const require = createRequire(path.join(cwd, 'package.json'));
  let entry: string;
  try { entry = require.resolve('@starci/test-world/cli'); } catch {
    throw new Error('starci test world needs @starci/test-world installed in the app; run npm install --save-dev @starci/test-world');
  }
  const loaded: Dynamic = await import(pathToFileURL(entry).href); // reason: the app's own @starci/test-world/cli, imported at run time
  const candidate = loaded.main ?? loaded.default?.main;
  if (typeof candidate !== 'function') throw new Error('@starci/test-world/cli does not export main');
  return candidate;
}

function databaseMain(argv: string[], io: VerbIo): Promise<number> | number {
  const [verb, ...rest] = argv;
  const dispatch = DATABASE_VERBS.get(verb);
  if (!dispatch) throw new UsageError('starci app db takes new, baseline, restamp, migrate, bootstrap, adopt, post-cutover, dump, size, restore or drift');
  requireSides(io.cwd ?? process.cwd(), ['be'], `starci app db ${String(verb)}`);
  return dispatch(rest, io);
}

function printCheckProofs(result: Dynamic, out: (text: string) => unknown): void {

  if (result.coverage) out(formatCoverageReport(result.coverage));
}


/** CI's coverage step on the lcov the test family merged from its records: a refusal it reports while the family judged green is a parity break. */
async function coverageParity(repoRoot: string, lcov: string): Promise<Dynamic[]> {
  const { coverageMain } = await import('../coverage/cli.mjs');
  let output = '';
  const report = path.relative(repoRoot, lcov).replaceAll('\\', '/');
  const code = await coverageMain(['verify', report], { cwd: repoRoot, stdout: (text) => { output += text; }, stderr: (text) => { output += text; } });
  if (code === 0) return [];
  const tail = output.trim().split('\n').slice(-3).join(' | ');
  return withWhy([{ code: 'CI_PARITY_STEP_FAILED', level: 'error', engine: 'test', path: report, message: `starci app coverage verify (the coverage job of the managed CI) refused the lcov the test family merged and judged green (exit ${String(code)}): ${tail}` }], readWhy(skillRoot, ['CI_PARITY_STEP_FAILED']));
}

/** The flags `check --staged` refuses: it is the guard of the staged files alone, so none of the whole-app pass's options means anything with it. */
const STAGED_REFUSES = ['--json', '--fix', '--fresh', '--coverage-from', '--shard', '--side', '--out', '--env', ...GATE_FLAGS] as const;

/** The family a finding belongs to, for naming it when a verified run disagrees with the cache. */
function familyOf(finding: { code?: string | null; engine?: string; family?: FamilyId }): FamilyId {
  const code = finding.code ?? '';
  if (finding.family !== undefined) return finding.family;
  if (finding.engine === 'build' || finding.engine === 'audit' || finding.engine === 'sonar') return finding.engine;
  if (finding.engine === 'eslint' || finding.engine === 'stylelint') return 'lint';
  if (code === 'HFS_FORMAT') return 'format';
  if (code === 'BE_APP_BOOT_PROOF_MISSING' || code === 'BOOT_PROOF_TIMEOUT' || code === 'BE_DI_RING') return 'wiring';
  return SECRET_CODE_LIST.has(code) ? 'secrets' : 'hfs';
}

/** What a lint-gate run keeps besides its findings: the raw linter results, which the Sonar document of `--out` is built from. */
interface LinterRaw { eslint: Dynamic[]; stylelint: Dynamic[] }

/** The linters with --fix before the check judges the tree: ESLint through the shared execution, stylelint over the fe stylesheets. What they still find is the check's to report. */
async function fixLint({ repoRoot, side, run }: { repoRoot: string; side: string | undefined; run: LinterRunner | undefined }): Promise<void> {
  const app = readRepoDeclaration(loadSlotManifest(), repoRoot);
  await eslintRepository({ repoRoot, app, opts: { ...(side === undefined ? {} : { side }), fix: true }, run });
  if (side === undefined || side === 'fe') await (run ?? nativeLinter)({ cwd: path.join(repoRoot, 'fe'), pkg: 'stylelint', bin: 'stylelint', args: [STYLE_GLOB, '--formatter', 'json', '--fix'] });
}

/** The `prepare` step for a lint that is no step of the check's plan: it reads the generated code and the built packages as that one does. */
async function prepareAlone(io: AppIo, use: CacheUse, run: CommandRun, side?: string): Promise<Prepared> {
  const tracked = trackedFiles(io.cwd);
  return prepareInputs({ session: openSession({ repoRoot: io.cwd, tracked, io, use, planned: tracked.length }), repoRoot: io.cwd, tracked, env: io.env, run, side });
}

/** The linter transport of a step: the seam a spec gives, else the app's own linters through the step's governed node runner. */
const linterOf = (io: AppIo, execute: HeavyNodeRun | undefined): LinterRunner => io.runLinter ?? ((spec) => nativeLinter(spec, execute));

/** The family whose report a step's reused and checked counts are, for the steps table; none for a step that reads the results of others. */
/** A step, or one child of the `checks` step, that threw: it judged nothing, so the run is red and says why. */
const STEP_FAILED = 'HFS_STEP_FAILED';

/** The one finding of a step that threw. `family` is the family whose verdict is missing; no report profile makes it pass (contexts/work/lane.md). */
const stepFailed = (step: string, family: FamilyId, error: unknown): Dynamic => ({
  code: STEP_FAILED, level: 'error', family, step, path: 'hfs.json', message: `the ${step} step reached no verdict: ${error instanceof Error ? error.message : String(error)}`,
});

const FAMILY_OF_STEP: Partial<Record<StepId, FamilyId>> = { test: 'test', types: 'types', lint: 'lint', hfs: 'hfs', format: 'format', audit: 'audit', sonar: 'sonar' };

/** The family a step that threw leaves without a verdict: its own, or the one its work belongs to. */
const familyLeftBy = (id: StepId): FamilyId => FAMILY_OF_STEP[id] ?? ({ ratchet: 'lint', coverage: 'test', 'sonar-scan': 'sonar' } as Partial<Record<StepId, FamilyId>>)[id] ?? 'hfs';

/**
 * One run of the selected families against the cache, then the coverage proof on top; returns the result, what it took and the raw linter results.
 * The families are the steps of the plan (cache/schedule.mts) the CLI's orchestrator runs: each starts once the steps it waits for have ended, and every child it needs is a
 * step of its own. A red family never stops another, and neither does a step that throws: it becomes one error finding of its family (stepFailed) beside what the others found. The session's fingerprint was taken when it opened and its flush runs once, after every step.
 */
async function checkRun({ io, selected: requested, full, use, coverageFrom, side, fix = false, whole = false, env = 'local', asked = [] }: { io: AppIo; selected: Set<FamilyId>; full: Set<FamilyId> | undefined; use: CacheUse; coverageFrom: string | undefined; side?: string | undefined; fix?: boolean; whole?: boolean; env?: CheckEnv; asked?: readonly string[] }): Promise<{ result: Dynamic; seconds: number; raw: LinterRaw }> {
  const { cwd: repoRoot, harness, presets, prettier } = io;
  const started = Date.now();
  // The branch profile (branch-profile.mts): a gate it turns off does not run, a gate it reports runs and records but its findings never count.
  const profile = activeProfile(repoRoot, io.env);
  const modes = familyModes(profile);
  const selected = new Set([...requested].filter((family) => modes[family] !== 'off'));
  // New code is never loosened (cache/new-code.mts): where a profile reports lint or sonar, the lines changed since the merge-base with main are judged as main judges them.
  const profiled = profile.profile !== null && (modes.lint === 'report' || modes.sonar === 'report');
  const since = profiled ? newCodeSince(repoRoot) : undefined;
  const branchName = profile.branch ?? profile.profile ?? 'this branch';
  if (fix) await asOneStep(io.orchestrate, 'lint --fix', async (execute, run) => {
    // Nothing is rewritten without what the typed rules read; the check then reports what could not be made.
    if (io.checkApp === undefined && unmadeOf(await prepareAlone(io, use, run, side)) !== undefined) return;
    await fixLint({ repoRoot, side, run: linterOf(io, execute) });
  });
  const tracked = io.checkApp === undefined ? trackedFiles(repoRoot) : [];
  // The check judges the index, what a commit carries (and CI judges); a file git neither tracks nor ignores is counted and named as unjudged,
  // never read: a verdict that read the work tree would differ from the one of the commit. The run's own cache output is no such file.
  const unjudged = io.checkApp === undefined ? untrackedFiles(repoRoot).filter((file) => !file.startsWith(`${CACHE_DIR}/`)) : [];
  const session = io.checkApp === undefined ? openSession({ repoRoot, tracked, io, full, use, planned: tracked.length * Math.max(1, selected.size) }) : undefined;
  const raw: LinterRaw = { eslint: [], stylelint: [] };
  let eslint: CachedLinters['eslint'] | null = null;
  let nativeLint: CachedLinters['nativeLint'] | undefined;
  let packagesLint: string[] = [];
  let style: { results: Dynamic[]; errors: string[] } = { results: [], errors: [] };
  // What each step found, folded in graph order after every step ended, whatever order they ended in.
  const found = new Map<StepId, Dynamic[]>();
  const said = new Map<StepId, string[]>();
  const ratchetErrors: string[] = [];
  /** What a step that threw left: a missing verdict, which blocks whatever the branch profile only reports. */
  const brokenFindings: Dynamic[] = [];
  const brokenIn = (findings: readonly Dynamic[]): readonly Dynamic[] => {
    brokenFindings.push(...withWhy([...findings], readWhy(skillRoot, findings.length > 0 ? [STEP_FAILED] : [])));
    return findings;
  };
  const parts: AppPassParts = {};
  let seamResult: Dynamic;
  let tests: Awaited<ReturnType<typeof runTestForApp>> | undefined;
  const bodies = new Map<StepId, StepBody>();
  const appInput = (session_: DiskSession, execute: HeavyNodeRun | undefined): AppRunInput => ({ repoRoot, tracked, session: session_, selected, harness, presets, prettier, execute, prepared, nativeLint });
  // What a step found that turns the run red: an error of a family this branch's profile does not only report.
  const red = (findings: readonly Dynamic[] | undefined): StepVerdict => ({ findings: (findings ?? []).filter((finding) => finding.level === 'error' && modes[familyOf(finding)] !== 'report') });
  let prepared: Prepared | undefined;
  /** What was not judged because `prepare` could not make what it reads. */
  const notJudged: string[] = [];
  /** The body of a step that reads what `prepare` makes. Without it the step judges nothing: its findings would only say that the files are missing, and the check is red already. */
  const reader = (id: StepId, body: StepBody): void => {
    bodies.set(id, async (step) => {
      step.require('prepare');
      if (unmadeOf(prepared) !== undefined) { notJudged.push(id); return { findings: [] }; }
      return body(step);
    });
  };
  let analyses: StructureAnalyses | undefined;
  if (io.checkApp !== undefined) {
    const seam = io.checkApp;
    bodies.set('hfs', async () => {
      seamResult = await seam({ repoRoot, harness, presets, prettier, io, selected, full, use, session: undefined });
      return red(seamResult?.findings);
    });
  } else if (session !== undefined) {
    if ([...selected].some((family) => READS_PREPARED.has(family as StepId))) bodies.set('prepare', async (step) => {
      // `--side` narrows the lint alone, so another step that reads the packages still needs them all.
      const lintOnly = [...selected].every((family) => family === 'lint' || !READS_PREPARED.has(family as StepId));
      prepared = await prepareInputs({ session, repoRoot, tracked, env: io.env, run: step.run, side: lintOnly ? side : undefined });
      const failed = prepareFindings(prepared);
      found.set('prepare', withWhy(failed, readWhy(skillRoot, [...new Set(failed.map((finding) => finding.code))])));
      return { findings: failed };
    });
    if (selected.has('hfs') || selected.has('secrets')) {
      bodies.set('analyses', async (step) => {
        step.require('prepare');
        analyses = await runAnalysesStep(appInput(session, step.execute));
        return { findings: [] };
      });
      bodies.set('hfs', async (step) => {
        step.require('analyses');
        await runStructureStep(appInput(session, step.execute), analyses as StructureAnalyses, parts);
        analyses = undefined;
        return red(parts.pass?.result.findings);
      });
    }
    if (selected.has('format')) bodies.set('format', async (step) => { await runFormatStep(appInput(session, step.execute), parts); return red(parts.format); });
    // The project checks ext/manifest.json declares (`project-check-failed`) belong to the hfs gate, as the extension's hfs rules do: they run wherever its full form runs, as their own
    // step.
    if (selected.has('hfs') && modes.checks !== 'off') reader('checks', async (step) => {
      const parts = partsInTurn();
      const checked = await parts.of('project checks', () => runProjectChecks({ repoRoot, run: step.run, env: io.env, session, packagesLint }));
      // The nivoos packages hfs.json declares (`nivoos-package-missing`) are checked here too, as their own lines and their own code.
      const nivoos = await parts.of('nivoos packages', () => runNivoosPackageChecks({ repoRoot, run: step.run, env: io.env, session }));
      // The self-hosted distribution an app carries at its root (`dist-check-failed`: charts/, terraform/, deploy/k3s/) is judged here too, when it tracks one.
      const distribution = await parts.of('distribution', () => runDistributionChecks({ repoRoot, tracked: session.index.paths, run: step.run, env: io.env, store: machineStore(repoRoot, io.env), fresh: session.decide('hfs').reason === '--fresh' }));
      parts.end();
      if (checked === undefined || nivoos === undefined || distribution === undefined) throw new Error('a child of the checks reached no verdict');
      const findings: Dynamic[] = [...checked.findings, ...nivoos.findings, ...distribution.findings];
      found.set('checks', withWhy(findings, readWhy(skillRoot, [...(checked.findings.length > 0 ? [PROJECT_CHECK_FAILED] : []), ...(nivoos.findings.length > 0 ? [NIVOOS_PACKAGE_CHECK] : []), ...[DIST_TOOL_MISSING, DIST_CHECK_FAILED, DIST_DRIFT].filter((code) => distribution.findings.some((item) => item.code === code))])));
      said.set('checks', [...checked.lines, ...nivoos.lines, ...distribution.lines]);
      const broken = brokenIn(parts.broken.map(({ name, error }) => stepFailed(`checks (${name})`, 'hfs', error)));
      const { findings: refused } = red(found.get('checks'));
      return { findings: [...refused, ...broken] };
    });
  }
  let proved: Dynamic;
  /** The app pass merged with the coverage proof on top, once its steps have ended. */
  const proof = (): Dynamic => {
    proved ??= withCheckProofs(seamResult ?? mergeAppPass({ repoRoot, tracked }, parts, session?.reports ?? []), { repoRoot, wiring: false, coverageFrom: modes.coverage === 'off' ? undefined : coverageFrom });
    return proved;
  };
  /** What of the lint is red: its tool errors, every finding where lint blocks, and where a profile only reports it the ones on a line this branch changed. */
  const lintRed = (): Dynamic[] => [
    ...(eslint?.errors ?? []), ...style.errors,
    ...(eslint?.findings ?? []).filter((finding) => modes.lint !== 'report' || onChangedLine({ ...finding, level: 'error' }, since?.changed)),
    ...(modes.lint === 'report' ? [] : stylelintFindings(style.results, repoRoot).filter((finding) => finding.level === 'error')),
  ];
  if (selected.has('lint')) {
    reader('lint', async (step) => {
      const run = linterOf(io, step.execute);
      if (session !== undefined) {
        const app = readRepoDeclaration(loadSlotManifest(), repoRoot);
        const linted = await cachedLinters({ repoRoot, app, side, run, session });
        if (modes.lint === 'blocking' && linted.eslint.errors.length === 0) {
          nativeLint = linted.nativeLint;
          packagesLint = linted.packagesLint;
        }
        eslint = linted.eslint;
        style = linted.stylelint;
      } else eslint = await eslintRepository({ repoRoot, opts: side === undefined ? {} : { side }, changed: null, existing: [], run });
      raw.eslint = eslint.raw;
      raw.stylelint = style.results;
      return { findings: lintRed() };
    });
  }
  if (session !== undefined && selected.has('types')) bodies.set('types', async (step) => {
    step.require('prepare');
    // A program that reads nothing `prepare` could not make is judged all the same.
    const typed = await runTypesForApp(session, { repoRoot, tracked, env: io.env, execute: step.execute, prepared });
    notJudged.push(...typed.unread.map((program) => `types ${program}`));
    found.set('types', typed.findings);
    return red(found.get('types'));
  });
  if (session !== undefined && selected.has('test')) {
    reader('test', async (step) => {
      tests = await runTestForApp(session, { repoRoot, tracked, execute: step.execute });
      found.set('test', tests.findings);
      return red(tests.findings);
    });
    // A whole run also runs CI's own coverage step on the merged lcov (`app coverage verify`): the local merge proof.
    if (whole && modes.coverage !== 'off') bodies.set('coverage', async () => {
      if (tests?.result?.lcov !== undefined && tests.findings.length === 0) found.set('coverage', await coverageParity(repoRoot, tests.result.lcov));
      return red(found.get('coverage'));
    });
  }
  if (session !== undefined && selected.has('audit')) {
    const family = 'audit';
    bodies.set(family, async (step) => {
      const parity = await runParityFamilies(session, { repoRoot, families: new Set([family]), env: io.env, run: step.run });
      found.set(family, withWhy(parity.findings, readWhy(skillRoot, [...new Set(parity.findings.map((finding) => String(finding.code)))])));
      return red(found.get(family));
    });
  }
  if (session !== undefined && selected.has('sonar')) {
    bodies.set('sonar', async () => {
      const quality = runSonarForApp(session, { repoRoot, ...(since === undefined ? {} : { since }) });
      said.set('sonar', [...(quality?.lines ?? [])]);
      if (quality !== null && profile.profile !== null && modes.sonar === 'report') found.set('sonar', withWhy(newCodeCoverageFindings(quality.predictions, branchName) as Dynamic[], readWhy(skillRoot, [COVERAGE_NEW_CODE])));
      return red(found.get('sonar'));
    });
  }
  /** What the steps before the scan found, in graph order: what the Sonar scan uploads and what holds it back. */
  const scanned = (): Dynamic[] => [...proof().findings, ...SCAN_INPUTS.flatMap((id) => found.get(id) ?? [])];
  // Where the server is asked (cache/outside-gates.mts) the run also does the app's CI sonar job (cache/sonar-scan-family.mts), when everything before it is green, as CI's sonar job needs lint and coverage.
  // Whenever it does not run, the run says why in one line.
  if (!selected.has('sonar') || !(whole || asked.includes('sonar')) || !asksOutside('sonar', io.env, asked)) said.set('sonar-scan', ['  sonar scan: not run, the server is asked in CI and by --gate sonar']);
  else if (session === undefined) said.set('sonar-scan', ['  sonar scan: not run, this run keeps no check cache session']);
  else if (profile.declaredOff.sonar !== undefined) said.set('sonar-scan', [`  sonar scan: ${offLine(profile, 'sonar')}, not run`]);
  else if (profile.modes.sonar === 'off') said.set('sonar-scan', [`  sonar scan: not run, the branch profile ${profile.profile ?? profile.branch ?? 'in force'} turns the sonar gate off`]);
  else {
    bodies.set('sonar-scan', async (step) => {
      if (step.unjudged.length > 0) { said.set('sonar-scan', [`  sonar scan: not run, ${step.unjudged.join(', ')} reached no verdict`]); return { findings: [] }; }
      // A finding of a family the profile reports (old lint debt on dev) never makes the run red: the scan runs and reports; new-code findings still do.
      if (red(scanned()).findings.length > 0 || lintRed().length > 0) { said.set('sonar-scan', ['  sonar scan: not run, other families are red (CI runs the sonar job after lint and coverage are green)']); return { findings: [] }; }
      const progress = session.progress.step('sonar', 'Sonar scan against the server', 1);
      const scan = await runSonarScan({ repoRoot, env: io.env, io: { cwd: repoRoot, stdout: io.stdout, stderr: io.stderr, env: io.env, sops: io.sops, hostIdentity: io.hostIdentity, stackIo: io.stackIo }, run: step.run, index: session.index, fresh: full?.has('sonar') === true,
        writeLintReport: () => writeSonarImport({ repoRoot, file: path.join(repoRoot, LINT_REPORT), findings: scanned(), raw, side: undefined }) });
      progress.tick(1, 0, 1);
      progress.end();
      said.set('sonar-scan', [...scan.lines]);
      found.set('sonar-scan', withWhy(scan.findings, readWhy(skillRoot, [...new Set(scan.findings.map((finding) => finding.code))])));
      return red(found.get('sonar-scan'));
    });
  }
  // The lint ratchet of a branch whose profile reports lint: the commits since the base never add lint findings to a file they touch (blocking).
  if (selected.has('lint') && modes.lint === 'report' && profile.profile !== null) {
    reader('ratchet', async (step) => {
      const { base, source: baseSource } = ratchetBase(repoRoot, io.env, profile.branch);
      // The committed cache at the base and this run's lint records settle every touched file whose findings rose by no rule (warm-cache-push trusts
      // them as every family does); only the rest is linted, in bounded chunks.
      const ratchet = await ratchetFindings({ repoRoot, touched: rangeTouched(repoRoot, base), side, branch: branchName, run: linterOf(io, step.execute),
        base: committedLintCounts(repoRoot, base), now: session === undefined ? undefined : sessionLintCounts((folder) => session.records(folder)) });
      said.set('ratchet', [`  lint ratchet: ${String(ratchet.compared)} touched file(s) against ${baseSource}; ${String(ratchet.fromCache)} settled by the lint records, ${String(ratchet.linted)} linted`]);
      found.set('ratchet', withWhy(ratchet.findings, readWhy(skillRoot, ratchet.findings.length > 0 ? ['LINT_RATCHET_RAISED'] : [])));
      ratchetErrors.push(...ratchet.errors);
      return { findings: [...ratchet.errors, ...ratchet.findings] };
    });
  }
  const runs = await runPlan(orchestratorOf(io.orchestrate), { bodies });
  const linted = eslint as CachedLinters['eslint'] | null;
  const failed = brokenSteps(runs);
  brokenIn(failed.map(({ id, error }) => stepFailed(id, familyLeftBy(id), error)));
  // Said on stderr too: a caller that reads the report by code still tells a run whose heap ran out from one that judged the tree red.
  for (const finding of brokenFindings) io.stderr(`${STEP_FAILED}: ${String(finding.message)}\n`);
  const extra: Dynamic[] = CHECK_GRAPH.flatMap((spec) => found.get(spec.id) ?? []);
  const lines: string[] = ['test', 'lint', 'checks', 'sonar', 'sonar-scan', 'ratchet'].flatMap((id) => said.get(id as StepId) ?? []);
  lines.push(...unfollowedLines('hfs analyses', parts.pass?.unfollowed ?? []));
  for (const { id, readers } of failed) if (readers.length > 0) lines.push(`  not judged: ${readers.join(', ')}; the ${id} step they read reached no verdict`);
  // An app keeps main and dev (contexts/work/lane.md): a whole run warns when it has no dev branch.
  const noDev = whole && session !== undefined ? devBranchFinding(repoRoot) : null;
  if (noDev !== null) extra.push(...withWhy([noDev] as Dynamic[], readWhy(skillRoot, [noDev.code])));
  // Entity drift is CI's build step and the release's own row: a plain local run that touches its inputs says that it compared nothing (contexts/work/lane.md).
  if (whole && session !== undefined && !selected.has('build') && io.env.GITHUB_ACTIONS !== 'true') {
    const skipped = driftNotJudged(session, changedSince(repoRoot, landingBase(repoRoot, io.env, profile.branch).base));
    if (skipped !== null) extra.push(...withWhy([skipped] as Dynamic[], readWhy(skillRoot, [skipped.code])));
  }
  const unmade = unmadeOf(prepared);
  // What the families and the whole-program parts of hfs could not judge, in one line, so that a run never reads as their verdict.
  const unread = [...notJudged, ...(parts.pass?.heavySkipped ?? [])];
  if (unmade !== undefined && unread.length > 0) lines.push(`  not judged: ${unread.sort().join(', ')}; the ${unmade} they read could not be made`);
  // The commits since the base, the index and the work tree are the judged set of the gallery coupling: a screen.yaml that drops a region of its base version is refused wherever hfs runs.
  if (session !== undefined && selected.has('hfs')) {
    const landing = landingBase(repoRoot, io.env, profile.branch);
    const galleryBase = landing.base;
    const galleryChanged = changedSince(repoRoot, galleryBase);
    const lost = regionLostFindings({ repoRoot, changed: galleryChanged, base: galleryBase });
    if (lost.length > 0) extra.push(...withWhy(lost as Dynamic[], readWhy(skillRoot, [...new Set(lost.map((finding) => String(finding.code)))])));
    // What a commit hook would have held of the files the branch brings (managed/hygiene.mts): agent output or a plaintext secret under .starcistacks, a new logic file without its spec.
    const brought = branchHygieneFindings(repoRoot, galleryChanged, galleryBase);
    if (brought.length > 0) extra.push(...withWhy(brought.map((finding) => ({ code: finding.code, level: 'error', path: finding.file, message: `${finding.file} ${finding.message}` })) as Dynamic[], readWhy(skillRoot, [...new Set(brought.map((finding) => finding.code))])));
    // the base is stated, so the lane gate (a merge of the lane into origin/dev) and the push gate can be compared: both judge the diff from the merge-base with origin/dev
    if (whole) lines.push(`  gallery coupling: judged ${galleryChanged.length} file(s) changed since ${galleryBase === null ? 'no base (a root commit)' : galleryBase.slice(0, 10)}, ${landing.source}`);
  }
  // An environment declared `cutover: {state: pending}` (contexts/app/stack.md): its declaration is judged on every run that selects hfs, uncached, since its expiry reads the clock.
  const today = todayOf();
  const cutovers = declaredCutovers(repoRoot, today);
  if (selected.has('hfs')) {
    const declared = cutoverDeclarationFindings(cutovers, today);
    if (declared.length > 0) extra.push(...withWhy(declared as Dynamic[], readWhy(skillRoot, [...new Set(declared.map((finding) => finding.code))])));
  }
  // `--env local` also judges the LIVE dev environment (contexts/app/stack.md): the migration files its database has not applied and the queues that keep dead-lettering. Never cached; not asked of `--env prod`.
  if (env === 'local' && selected.has('hfs') && session !== undefined) {
    const live = await liveStateFindings({
      ctx: stackContext({ ...(io.stackIo ?? {}), cwd: repoRoot, env: io.env }), repoRoot, inLane: profile.branch?.startsWith('lane/') === true,
    });
    extra.push(...withWhy(live.findings as Dynamic[], readWhy(skillRoot, [...new Set(live.findings.map((finding) => finding.code))])));
    lines.push(...live.lines);
    // The SOPS_AGE_KEY guard (`sops-recipients`): the identity this machine would take opens the dev members `stack up` needs. Never cached.
    const guarded = identityGuardFindings(repoRoot, io.env, { host: io.hostIdentity ?? null });
    if (guarded.length > 0) extra.push(...withWhy(guarded as Dynamic[], readWhy(skillRoot, ['HFS_SOPS_IDENTITY_MISMATCH'])));
  }
  const flushed = session?.flush();
  const verdicts = session === undefined ? [] : verdictFindings(session);
  // The cache verdict of a whole run: an unwarmed cache is report-only here and an error only in the pre-push hook's run (STARCI_PUSH_GATE=1, cache/freshness.mts); unportable and too large stay errors.
  if (whole && session !== undefined && flushed !== undefined) {
    const refusals = freshnessFindings({ root: repoRoot, portable: session.fingerprint.portable, localReasons: session.fingerprint.localReasons, localRegistry: session.fingerprint.localRegistry, pushGate: io.env.STARCI_PUSH_GATE === '1', written: flushed.written, removed: flushed.removed });
    verdicts.push(...withWhy(refusals.map((refusal) => ({ code: refusal.code, level: refusal.level, path: refusal.path, message: refusal.message, ...(refusal.local === true ? { local: true } : {}) })), readWhy(skillRoot, refusals.map((refusal) => refusal.code))));
  }
  const checked = proof();
  // The families report as their steps end; they are listed in family order.
  const reports: FamilyReport[] = session === undefined ? [...(checked.families ?? [])] : [...session.reports].sort((a, b) => FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family));
  const countsOf = (id: StepId): { reused: number; checked: number } | undefined => {
    const families = id === 'hfs' ? ['hfs', 'secrets'] : FAMILY_OF_STEP[id] === undefined ? [] : [FAMILY_OF_STEP[id]];
    const mine = reports.filter((report) => families.includes(report.family));
    return mine.length === 0 ? undefined : { reused: mine.reduce((sum, report) => sum + report.reused, 0), checked: mine.reduce((sum, report) => sum + report.checked, 0) };
  };
  const steps = runs.map((run) => stepRow(run, countsOf(run.id)));
  // Error-only lint gate (--max-warnings=0, no warn budget): every ESLint and stylelint finding enters the verdict as an error.
  const lintedFindings = [...(linted?.findings ?? []).map(finding => ({ ...finding, code: finding.code ?? finding.rule, level: 'error' })), ...stylelintFindings(style.results, repoRoot)];
  // Where lint reports, a finding on a line this branch changed is new code: it becomes a blocking LINT_NEW_CODE_FINDING in place of its report-only listing.
  const newCode = since !== undefined && modes.lint === 'report' ? lintedFindings.filter((finding) => onChangedLine(finding, since.changed)) : [];
  const linterFindings = newCode.length === 0 ? lintedFindings : lintedFindings.filter((finding) => !newCode.includes(finding));
  if (newCode.length > 0) extra.push(...withWhy(newCode.map((finding) => newCodeLintFinding(finding as typeof finding & { path: string }, branchName)) as Dynamic[], readWhy(skillRoot, [LINT_NEW_CODE])));
  // A finding of a family the profile reports is marked `report`: listed and recorded, never part of the verdict.
  const branchJudged = [...checked.findings, ...extra, ...verdicts, ...linterFindings].map((finding) => (modes[familyOf(finding)] === 'report' && !(found.get('prepare') ?? []).includes(finding) ? { ...finding, report: true } : finding)).concat(brokenFindings);
  // `--env local` lists the findings only a local-registry loop causes as report-only (check-env.mts); `--env prod` judges them as every other finding.
  const localCodes = localOnlyCodes();
  // A pending cutover reports, for its environment alone, the findings of the codes the catalog marks cutoverTolerant (check-cutover.mts); every other finding still blocks.
  const findings = judgedForCutover(judgedForEnv(branchJudged, env, localCodes), cutovers);
  const cutover: CutoverReport[] = cutoverReports(cutovers, findings);
  const localListed = env === 'local' ? localReported(findings, localCodes) : [];
  // Green only with no error finding outside a report profile (gate-verdict.mts); every finding is still listed.
  const judged = gateVerdict(findings.filter(finding => finding.level === 'error' && finding.report !== true));
  const verdict = judged.pass ? { ...judged, line: localVerdictLine(localListed) } : judged;
  const toolErrors = [...(linted?.errors ?? []), ...style.errors, ...ratchetErrors];
  // The counts are of the findings as judged: `error` every error finding, `blocking` the ones in the verdict, `reportOnly` the ones a pending cutover, the local registry or a report profile keeps out of it; `byCode` splits each code the same way.
  const tally = judgedCounts(findings as Parameters<typeof judgedCounts>[0]);
  const counts = { ...checked.counts, error: tally.error, warning: tally.warning, blocking: tally.blocking, reportOnly: tally.reportOnly, byCode: tally.byCode };
  const reported = findings.filter(finding => finding.report === true && finding.level === 'error' && finding.cutover === undefined && !localListed.includes(finding)).length;
  if (reported > 0) Object.assign(counts, { reported });
  const cutoverReported = findings.filter(finding => finding.cutover !== undefined).length;
  if (cutoverReported > 0) Object.assign(counts, { cutover: cutoverReported });
  if (localListed.length > 0) Object.assign(counts, { local: localListed.length });
  const counting: Record<string, number> = {};
  for (const finding of linterFindings) if (finding.level === 'warning') counting[finding.rule] = (counting[finding.rule] ?? 0) + 1;
  const gatesOff = (Object.entries(profile.declaredOff) as [string, string][]).map(([gate, reason]) => ({ gate, reason }));
  const branchProfile = { branch: profile.branch, source: profile.source, profile: profile.profile, modes: profile.modes, gatesOff, notices: profileNotices(profile).filter((notice) => [...requested].some((family) => notice.startsWith(`${family}:`) || (family === 'sonar' && notice.startsWith('codecov:')))) };
  const result = { ...checked, untracked: unjudged.length, findings, families: reports, steps, predictions: lines, counting, branchProfile, cacheWarnings: [...(checked.cacheWarnings ?? []), ...(flushed?.warnings ?? [])], counts, ...(cutover.length > 0 ? { cutover } : {}), ...(linted ? { eslint: { ...linted.engine, errors: toolErrors } } : {}), ok: verdict.pass && toolErrors.length === 0, gate: verdict };
  return { result, seconds: (Date.now() - started) / 1000, raw };
}

/** The steps whose findings the Sonar scan uploads with the app pass and that hold it back when red: every step before it but the lint ratchet. */
const SCAN_INPUTS: readonly StepId[] = CHECK_GRAPH.filter((spec) => spec.id !== 'sonar-scan' && spec.id !== 'ratchet').map((spec) => spec.id);

/** `--out`: every finding the run produced as ONE Sonar Generic Issue Import document (the check findings under starci-hfs, then eslint and stylelint), placed on the `sonar.sources` roots of the side. */
function writeSonarImport({ repoRoot, file, findings, raw, side }: { repoRoot: string; file: string; findings: readonly Dynamic[]; raw: LinterRaw; side: string | undefined }): void {
  let properties = '';
  try { properties = fs.readFileSync(path.join(repoRoot, 'sonar-project.properties'), 'utf8'); } catch { /* no properties: every finding keeps its own path */ }
  const onSide = (candidate: string): boolean => {
    if (side === undefined) return true;
    const owner = [...SIDES, PACKAGES].find((each: string) => candidate === each || candidate.startsWith(`${each}/`));
    return (owner ?? 'be') === side;
  };
  const sourceRoots = sourceRootsOf(properties).filter(onSide);
  const tracked = sourceRoots.length ? trackedFiles(repoRoot) : [];
  const own = findings.filter(finding => finding.engine === undefined && finding.level === 'error' && onSide(String(finding.path ?? '').replace(/\\/g, '/')));
  writeReport(file, mergeReports([
    sonarReport(own, { sourceRoots, tracked }),
    linterReport('eslint', raw.eslint, { root: repoRoot, sourceRoots, tracked }),
    linterReport('stylelint', raw.stylelint, { root: repoRoot, sourceRoots, tracked }),
  ]));
}

/** `--profile`: the branch profile this run is under; with one --gate only that gate's mode (blocking, report or off), one word. */
function printProfile(opts: Opts, io: AppIo): number {
  const profile = activeProfile(io.cwd, io.env);
  const named = (listFlag(opts, 'gate') ?? []).map((gate) => {
    const known = PROFILE_GATES.find((candidate) => candidate === gate);
    if (known === undefined) throw new UsageError(`--gate accepts ${PROFILE_GATES.join('|')}; got ${JSON.stringify(gate)}`);
    return known;
  });
  if (named.length > 1) throw new UsageError('--profile takes at most one --gate');
  const [one] = named;
  if (opts.json === true) io.stdout(`${JSON.stringify(one === undefined ? profile : { gate: one, mode: profile.modes[one], branch: profile.branch, profile: profile.profile }, null, 2)}\n`);
  else if (one !== undefined) io.stdout(`${profile.modes[one]}\n`);
  else {
    io.stdout(`branch ${profile.branch ?? '(none)'} (${profile.source}): ${profile.profile === null ? 'no branch profile, the full gate' : profileLabel(profile)}\n`);
    for (const gate of PROFILE_GATES) io.stdout(`  ${gate} ${profile.declaredOff[gate] === undefined ? profile.modes[gate] : offLine(profile, gate)}\n`);
  }
  return 0;
}

/**
 * Stops a run whose install is not the one package-lock.json names, in front of everything that reads node_modules and keeps what it found under the lock file:
 * a tool reads the installed packages, the keys read the lock file. The staged guard of `git commit` reads no installed library and does not come here.
 */
// Only the local worker holds this map. Full checks always read the installation directly.
const manifests: InstalledManifests = new Map()
export const residentInstall = (root: string) => installDifference(root, manifests)

function requireInstall(repoRoot: string, behind = installDifference(repoRoot)): void {
  if (behind !== null) throw new UsageError(`CHECK_INSTALL_BEHIND: the install is not the one package-lock.json names (${behind}). ${installRemedy(repoRoot)}. No record was read or written`);
}

/** `--ratchet`: the lint ratchet over the staged files against HEAD, on a branch whose profile reports lint (lint/ratchet.mjs). */
async function stagedRatchet(io: AppIo): Promise<number> {
  const profile: ActiveProfile = activeProfile(io.cwd, io.env);
  if (profile.profile === null || profile.modes.lint !== 'report') {
    io.stdout(`lint is ${profile.modes.lint} on ${profile.branch === null ? 'this checkout' : `branch ${profile.branch}`}: the lint ratchet applies only where a branch profile reports lint\n`);
    return 0;
  }
  // A merge is often committed before `npm ci`, and a commit is not stopped for that (review 206-1): behind its lock file the ratchet only reports. It builds nothing,
  // so no stamp is kept under a lock file the installed packages are not, and it fails no commit on what old packages say.
  const behind = installDifference(io.cwd);
  const ratchet = await asOneStep(io.orchestrate, 'lint ratchet', async (execute, run) => {
    const failed = behind === null ? prepareFindings(await prepareAlone(io, 'normal', run)) : [];
    if (failed.length > 0) return { findings: [], errors: failed.map((finding) => `${finding.code}: ${String(finding.message)}`), compared: 0 };
    const touched = stagedTouched(io.cwd);
    const staged = behind === null && touched.length > 0 ? createDiskSession({ root: io.cwd, tracked: trackedFiles(io.cwd), env: io.env, progress: silentProgress, journalRoot: false }) : undefined;
    return ratchetFindings({ repoRoot: io.cwd, touched, branch: profile.branch ?? String(profile.profile), run: linterOf(io, execute), staged });
  });
  for (const error of ratchet.errors) io.stdout(`lint ratchet tool error: ${error}\n`);
  for (const finding of ratchet.findings) io.stdout(`[ERROR] LINT_RATCHET_RAISED ${finding.message}\n`);
  io.stdout(`lint ratchet on branch ${profile.branch ?? profile.profile} (${profileLabel(profile)}): ${String(ratchet.compared)} staged file(s) compared with HEAD, ${String(ratchet.findings.length)} raised\n`);
  if ('fromCache' in ratchet) {
    const reason = ratchet.linted > 0 ? ' (no matching clean record for the index and current inputs)' : '';
    io.stdout(`lint ratchet: ${String(ratchet.fromCache)} settled by the lint records, ${String(ratchet.linted)} linted${reason}\n`);
  }
  if (behind !== null) {
    io.stdout(`CHECK_INSTALL_BEHIND: the install is not the one package-lock.json names (${behind}): this ratchet built nothing, kept nothing and stops no commit; ${installRemedy(io.cwd)}\n`);
    return 0;
  }
  return ratchet.errors.length > 0 ? 2 : ratchet.findings.length > 0 ? 1 : 0;
}

function checkTargets(root: string, values: string[], listed: string[]): string[] {
    const tracked = new Set(listed)
    const files = new Set<string>()
    for (const value of values.flatMap(list => list.split(","))) {
        const file = value.trim().replaceAll("\\", "/")
        const refusal = () => new UsageError(`--files needs tracked, existing files relative to the repository root. Correct ${JSON.stringify(value)} or omit --files`)
        if (!file || path.win32.isAbsolute(file) || file.includes(":") || file.split("/").includes("..")) throw refusal()
        const relative = path.posix.normalize(file)
        if (!tracked.has(relative) || inCacheDir(relative)) throw refusal()
        const target = containedPath(root, relative, { label: "--files" })
        if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile()) throw refusal()
        files.add(relative)
    }
    return [...files]
}

type FileGate = Exclude<typeof CHECK_GATES[number], "wiring" | "build">

/** Only the admitted local worker calls this. No arbitrary executable or compiler arguments cross the channel. */
export async function residentCheck(cwd: string, name: string, requested: string[], tracked: string[]) {
    if (name !== "types" && name !== "lint" && name !== "test" && name !== "hfs") throw new Error("Unsupported diagnostic")
    const files = checkTargets(cwd, requested, tracked)
    if (!files.length || !files.every(file => /\.[cm]?[jt]sx?$/u.test(file))) throw new Error("Expected source files")
    const { residentNode, residentLint, residentScopes, architectureWatcher, residentResolver, RESIDENT_SPEC_LIMIT } = await import("./check-resident.mjs")
    const reasons: string[] = []
    const io = { cwd, env: process.env, stdout: () => undefined, stderr: () => undefined, runLinter: residentLint, lintScopes: residentScopes, watcher: architectureWatcher, structureResolver: name === "hfs" || name === "lint" ? residentResolver(cwd) : undefined }
    const outcomes = new Map<string, boolean>()
    const execute = residentNode(outcomes)
    const run = () => { throw new Error("No commands in a resident check") }
    const explain = (reason: string) => { reasons.push(reason) }
    const result = name === "test"
        ? await checkProgramFiles({ gate: name, repoRoot: cwd, env: io.env, files, tracked, execute, run, explain, outcomes, residentSpecs: RESIDENT_SPEC_LIMIT })
        : await fileDiagnostics(io, execute, run, name, files, tracked, explain, undefined)
    return { ...result, reasons }
}

/**
 * What the lint records answer for `files` in this very tree: the results the lint gate would reuse (cachedLinters `held`). Records are read alone, never written: a partial
 * run proves nothing for a gate. A file no record holds for is not in the answer, nor is any when the records cannot be read.
 */
async function recordedLint(io: AppIo, tracked: readonly string[], files: readonly string[]) {
    const answer: Map<string, EslintResult> = new Map()
    const app = readRepoDeclaration(loadSlotManifest(), io.cwd)
    const sides = declaredAppSides(app).filter((side: string) => files.some(file => file.startsWith(side + "/")))
    if (!sides.length || installElsewhere(io.cwd) !== null) return answer
    try {
        const held: Map<string, EslintResult> = new Map()
        const session = createDiskSession({ root: io.cwd, tracked: [...tracked], env: io.env, progress: silentProgress, journalRoot: false, hfsDir: io.hfsDir })
        for (const side of sides) await cachedLinters({ repoRoot: io.cwd, app, side, session, held })
        for (const file of files) { const result = held.get(file); if (result) answer.set(file, result) }
    } catch { answer.clear() }
    return answer
}

interface FileDiagnostics {
    checked: number
    findings: CheckFinding[]
    expanded: string[]
    lines?: string[]
    /** The resident worker's unit selection, too large to run inside it. */
    cold?: string[]
}

async function fileDiagnostics(io: AppIo, execute: HeavyNodeRun, run: CommandRun, gate: FileGate, files: string[], tracked: string[], explain: (reason: string) => void, coverage: ReturnType<typeof selectedCoverage> | undefined): Promise<FileDiagnostics> {
    const { cwd: repoRoot, env } = io
    const input = { repoRoot, tracked, files, env, execute, run, explain }
    let selected: string[] | undefined
    if (io.resident && !coverage && ["lint", "types", "test", "hfs"].includes(gate) && files.every(file => /\.[cm]?[jt]sx?$/u.test(file))) {
        const report = await io.resident(gate, files, tracked)
        if (report) {
            for (const reason of report.reasons) explain(reason)
            if (!report.cold) return { checked: report.checked, expanded: report.expanded, findings: report.findings }
            selected = report.cold
        }
    }
    if (coverage && (gate === "test" || gate === "sonar" || gate === "codecov")) return coverage({ ...input, gate })
    if (gate === "types" || gate === "test") return checkProgramFiles({ ...input, gate, ...(selected ? { selected } : {}) })
    if (gate === "format") {
        let checked = 0
        const findings = await checkBatch({ repoRoot, files, prettier: io.prettier ?? loadPrettier(repoRoot), onCheck: () => { checked += 1 } })
        return { checked, findings, expanded: [] }
    }
    if (gate === "lint") {
        // A type-aware rule in an importer can newly report when a named file's exported types change.
        const dependants = await dependantFiles(input)
        const recorded = await recordedLint(io, tracked, dependants)
        const asked = [...files, ...dependants.filter(file => !recorded.has(file))]
        const result = await lintSelectedFiles(repoRoot, asked, linterOf(io, execute), explain, io.lintScopes, io.structureResolver?.repo, recorded)
        const linted = result.linted.filter(file => !files.includes(file)), expanded = [...linted, ...recorded.keys()]
        if (linted.length) explain(`Changed exported types reach ${linted.length} dependent files: ESLint judges them too, with every rule of their config.`)
        if (recorded.size) explain(`Changed exported types reach ${recorded.size} dependent files that the lint gate judged as they stand: their recorded findings are given, ESLint does not judge them again.`)
        const findings = [...result.eslint, ...stylelintFindings(result.stylelint, repoRoot)].map(item => ({
            ...item, code: item.code ?? item.rule, level: "error", path: item.path ?? undefined,
            line: item.line ?? undefined, column: item.column ?? undefined
        }))
        return { checked: result.checked, findings, expanded }
    }
    if (gate === "hfs" || gate === "secrets") {
        const result = checkSelectedStructure(repoRoot, gate, files, tracked, explain, io.structureResolver)
        if (gate === "secrets") return result
        const graph = selectedArchitecture({ ...input, watcher: io.watcher })
        return { checked: result.checked, findings: [...result.findings, ...graph.findings], expanded: [...new Set([...result.expanded, ...graph.expanded])] }
    }
    return checkProjectFiles({ ...input, gate }, checkProgramFiles)
}

/** Inspect the requested files outside the check session so no partial result can replace a gate record. */
async function checkFiles(opts: Opts, io: AppIo, values: string[], selected?: { tracked: string[], comparisonMs: number }): Promise<number> {
    const started = performance.now()
    const { cwd: repoRoot, stdout: out } = io
    const gates = [...new Set(listFlag(opts, "gate") ?? [])].map(value => {
        const gate = CHECK_GATES.find(candidate => candidate === value)
        if (gate === undefined || gate === "build" || gate === "wiring") throw new UsageError(`--gate accepts ${CHECK_GATES.join("|")}. Correct ${JSON.stringify(value)}`)
        return gate
    })
    if (!gates.length) throw new UsageError("--files requires at least one explicit --gate")
    const other = Object.keys(opts).filter(key => !["positional", "gate", "files", "json", "env"].includes(key))
    if (other.length) throw new UsageError(`--files takes no ${other.map(key => `--${key}`).join(", ")}. Use starci app check --gate <gate> --files <path> [--json]`)
    if (inCi(io.env) || (opts.env ?? "local") !== "local") throw new UsageError("--files is local only. Omit --files for an official check.")
    const selecting = performance.now()
    const tracked = selected?.tracked ?? trackedFiles(repoRoot).filter(file => !inCacheDir(file))
    const files = checkTargets(repoRoot, values, tracked)
    const setup = performance.now()
    const selectionMillis = setup - selecting
    if (!selected) requireInstall(repoRoot, await io.resident?.install?.(gates))
    const modes = selectedModes(repoRoot, io.env, gates)
    const setupMillis = performance.now() - setup
    const coverage = gates.some(gate => (gate === "sonar" || gate === "codecov") && modes[gate] !== "off") ? selectedCoverage(checkProgramFiles) : undefined
    const reports = await asOneStep(io.orchestrate, "file diagnostics", async (execute, run) => {
        const inspect = async (gate: FileGate) => {
            const start = performance.now()
            const reasons: string[] = []
            const explain = (reason: string): void => {
                reasons.push(reason)
                if (!io.quiet) io.stderr(`PARTIAL ${gate} — ${reason}\n`)
            }
            let result: FileDiagnostics = { findings: [], expanded: [], checked: 0 }
            try {
                if (modes[gate] === "off") explain("This gate is disabled by the active profile.")
                else result = await fileDiagnostics(io, execute, run, gate, files, tracked, explain, coverage)
            } catch (error) {
                explain((error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "Tool error.")
            }
            if (!result.checked) explain(`${gate} not judged. No applicable files or the tool could not complete.`)
            const findings = modes[gate] === "report" ? result.findings.map(item => ({ ...item, report: true })) : result.findings
            return { ...result, gate, reasons, findings, counts: judgedCounts(findings), elapsedMs: performance.now() - start }
        }
        // One governor plan. Only independent program jobs overlap. Jest and its coverage consumers stay ordered.
        const parallel = new Set<FileGate>(["lint", "types"])
        const unit = new Set<FileGate>(["test", "sonar", "codecov"])
        const ordered = async (group: FileGate[]) => {
            const reports = []
            for (const gate of group) reports.push(await inspect(gate))
            return reports
        }
        const others = await ordered(gates.filter(gate => !parallel.has(gate) && !unit.has(gate)))
        const [programs, tests] = await Promise.all([
            Promise.all(gates.filter(gate => parallel.has(gate)).map(inspect)),
            ordered(gates.filter(gate => unit.has(gate)))
        ])
        return [...others, ...programs, ...tests].sort((a, b) => gates.indexOf(a.gate) - gates.indexOf(b.gate))
    })
    const expanded = [...new Set(reports.flatMap(report => report.expanded))]
    const reasons = reports.flatMap(report => report.reasons)
    const findings = reports.flatMap(report => report.findings)
    const counts = judgedCounts(findings)
    const elapsedMs = performance.now() - started
    if (opts.json) {
        const report = { status: "PARTIAL", partial: true, ...(selected ? { comparisonMs: selected.comparisonMs } : {}), ...(gates.length === 1 ? { gate: gates[0] } : {}), gates, files, expanded, reasons, reports, findings, counts, selectionMillis, setupMillis, elapsedMs }
        out(`${JSON.stringify(report, null, 2)}\n`)
    } else {
        out(`PARTIAL ${gates.join(", ")} — ${files.join(", ")} (local diagnostics only, no gate verdict, ${elapsedMs.toFixed(2)} ms)\n`)
        for (const report of reports) {
            out(`${report.gate} checked ${report.checked} in ${report.elapsedMs.toFixed(2)} ms\n`)
            for (const line of [...report.reasons, ...(report.lines ?? [])]) out(`  ${line}\n`)
            for (const finding of report.findings) out(`[${finding.level}] ${finding.code} ${finding.path ?? ""} ${finding.message ?? ""}\n`)
        }
    }
    return reports.some(report => !report.checked) ? 2 : counts.blocking ? 1 : 0
}

/** Inspect or save local inputs. With a gate, the diff is only a selector for the same explicit file diagnostics. */
async function localInputs(opts: Opts, io: AppIo): Promise<number> {
    const started = performance.now()
    const { cwd: root, env } = io
    const action = opts["save-baseline"] ? "save-baseline" : opts["cache-status"] ? "cache-status" : "compute-diff"
    const allowed = ["positional", action, "env", "json", ...(action === "save-baseline" ? [] : ["gate"])]
    if (inCi(env) || env.STARCI_PUSH_GATE === "1" || (opts.env ?? "local") !== "local" || Object.keys(opts).some(key => !allowed.includes(key))) {
        throw new UsageError("--" + action + " is a separate local operation. Omit other selectors.")
    }
    const gates = selectedFamilies(opts, [])
    const show = (data: object, lines: string[], code = 0) => {
        const elapsedMs = performance.now() - started
        io.stdout((opts.json ? JSON.stringify({ ...data, elapsedMs }, null, 2) : lines.join("\n") + "\n" + elapsedMs.toFixed(2) + " ms") + "\n")
        return code
    }
    const { inputs, status: baseline } = readBaseline(root, env)
    if (action === "compute-diff" && !inputs) {
        const reason = "Input baseline " + baseline.reason + ". Run starci app check --save-baseline first."
        return show({ status: "NO_BASELINE", baseline, reason }, [reason], 2)
    }
    const tracked = trackedFiles(root).filter(file => !inCacheDir(file))
    if (action === "cache-status") {
        const behind = installDifference(root) !== null || installElsewhere(root) !== null
        const session = createDiskSession({ root, env, tracked, progress: silentProgress, journalRoot: false, bypass: behind })
        const { formats, decisions } = cacheStatus(session, gates.size ? [...gates] : FAMILIES)
        const rows = decisions.map(row => behind ? { ...row, usable: false, reason: "install unavailable or inconsistent" } : row)
        const lines = ["input baseline " + baseline.reason,
            ...formats.map(row => row.name + " " + (row.saved?.slice(0, 12) ?? "missing") + " expected " + row.expected.slice(0, 12)),
            ...rows.map(row => row.gate + " " + (row.usable ? "eligible" : "unavailable") + " (" + row.records + " records, " + row.reason + ")")]
        return show({ status: "CACHE_STATUS", baseline, formats, decisions: rows }, lines)
    }
    const index = createContentIndex(root, tracked)
    try {
        if (!inputs || action === "save-baseline") {
            const saved = saveBaseline(root, env, index)
            return show(saved, ["Saved local baseline for " + saved.sources + " tracked files and " + saved.installs + " StarCi installs."])
        }
        const diff = inputDiff(root, index, inputs, gates)
        const lines = ["Changed files " + diff.files.length, ...diff.files, ...diff.source.deleted.map(file => "deleted " + file),
            ...diff.packages.map(item => item.install + " " + JSON.stringify({ added: item.added, modified: item.modified, deleted: item.deleted }))]
        if (diff.fullGateRequired) lines.push("Run the ordinary gate for deleted paths or dependency changes.")
        if (!gates.size || diff.fullGateRequired || !diff.files.length) {
            return show({ status: "DIFF", ...diff }, lines, gates.size && diff.fullGateRequired ? 2 : 0)
        }
        if (diff.files.some(file => file.includes(",") || file.trim() !== file)) return show({ status: "DIFF", ...diff, fullGateRequired: true }, ["A changed path requires the ordinary gate."], 2)
        const forwarded = { ...opts }
        delete forwarded["compute-diff"]
        requireInstall(root)
        return checkFiles(forwarded, io, diff.files, { tracked, comparisonMs: performance.now() - started })
    } catch (error) {
        if (error instanceof UsageError) throw error
        const reason = "Cannot compare or store inputs. Check the install, package tables, lockfile and tool cache."
        return show({ status: "INPUT_ERROR", reason }, [reason], 2)
    }
}

async function checkMain(opts: Opts, io: AppIo): Promise<number> {
  const { cwd: repoRoot, stdout: out } = io;
  if (opts.positional.length) throw new UsageError('starci app check takes no path');
  if (opts["build-tree"]) {
    if (Object.keys(opts).some((key) => !["positional", "build-tree", "json", "env"].includes(key))) throw new UsageError("--build-tree builds the tree of the app and judges nothing. Omit other selectors.")
    const report = buildTree(repoRoot)
    out(`${opts.json ? JSON.stringify(report, null, 2) : treeLines(report).join("\n")}\n`)
    return 0
  }
  if (opts["compute-diff"] || opts["save-baseline"] || opts["cache-status"]) return localInputs(opts, io)
  const files = listFlag(opts, "files")
  if (files !== undefined) return checkFiles(opts, io, files)
  if (opts.staged === true) {
    const given = STAGED_REFUSES.filter((flag) => opts[flag.slice(2)] !== undefined);
    if (given.length) throw new UsageError(`starci app check --staged is the guard of the staged files alone and takes no ${given.join(', ')}`);
    return stagedGuard(io);
  }
  if (opts.profile === true || opts.ratchet === true) {
    const other = Object.keys(opts).filter((key) => key !== 'positional' && key !== 'profile' && key !== 'ratchet' && !(opts.profile === true && (key === 'gate' || key === 'json')));
    if (opts.profile === true && opts.ratchet === true) throw new UsageError('--profile and --ratchet are two verbs of their own; give one');
    if (other.length > 0) throw new UsageError(`starci app check --${opts.profile === true ? 'profile takes only --gate <gate> and --json' : 'ratchet (the lint ratchet of the staged files) takes no other flag'}; got ${[...other.map((key) => `--${key}`)].join(', ')}`);
    return opts.profile === true ? printProfile(opts, io) : stagedRatchet(io);
  }
  requireInstall(repoRoot); // Validate the installation before reading any gate records.
  const coverageFrom = valueFlag(opts, 'coverage-from');
  const shard = valueFlag(opts, 'shard');
  const side = valueFlag(opts, 'side');
  if (side !== undefined && isProjectSide(side)) requireSides(repoRoot, [side], `starci app check --side ${side}`);
  const sonarOut = valueFlag(opts, 'out');
  const fix = booleanFlag(opts, 'fix') === true;
  const fresh = booleanFlag(opts, 'fresh') === true;
  const freshGates = familiesNamed(opts, 'fresh-gate');
  if (fresh && freshGates.size > 0) throw new UsageError('--fresh recomputes every selected family; it takes no --fresh-gate');
  const verdictFile = valueFlag(opts, 'verdict');
  const env = checkEnvOf(valueFlag(opts, 'env'));
  if (env === undefined) throw new UsageError(`--env accepts ${CHECK_ENVS.join('|')}; got ${JSON.stringify(valueFlag(opts, 'env'))}`);
  const asked = [...new Set(listFlag(opts, 'gate') ?? [])];
  const explicit = selectedFamilies(opts, []);
  // The scan uploads the coverage and the lint report this run makes, as CI's sonar job needs both.
  if (asked.includes('sonar')) for (const needed of ['test', 'lint'] as const) explicit.add(needed);
  if (side !== undefined && !['be', 'fe', PACKAGES].includes(side)) throw new UsageError('LINT_SIDE_INVALID: --side is be, fe or packages');
  if (fix && !explicit.has('lint')) throw new UsageError('--fix runs the linters and needs --gate lint');
  if (shard !== undefined) {
    if (freshGates.size > 0 || verdictFile !== undefined) throw new UsageError('--shard <i>/<n> records nothing: it takes no --fresh-gate or --verdict');
    if (side !== undefined || sonarOut !== undefined) throw new UsageError('--shard <i>/<n> takes no --side or --out');
    // A selected test shard is always a whole-unit shard, in the shape the coverage merge reads; nothing is recorded.
    const match = /^(\d+)\/(\d+)$/.exec(shard);
    if (explicit.size !== 1 || !explicit.has('test') || coverageFrom !== undefined) throw new UsageError('--shard <i>/<n> requires --gate test alone and takes no --coverage-from');
    const index = Number(match?.[1]);
    const total = Number(match?.[2]);
    if (match === null || !Number.isSafeInteger(index) || !Number.isSafeInteger(total) || index < 1 || total < index) throw new UsageError('--shard needs <i>/<n> with 1 <= i <= n');
    return asOneStep(io.orchestrate, `test shard ${shard}`, (execute) => runTestShard(repoRoot, index, total, execute));
  }
  // A coverage report judged on its own (the merge job of a sharded run) runs no family; with selectors it comes on top of them.
  // A whole run reports a local quality verdict. CI also asks the registry.
  const whole = explicit.size === 0 && side === undefined && coverageFrom === undefined && !fix;
  const selected = explicit.size > 0 ? explicit : coverageFrom === undefined ? new Set<FamilyId>(whole && asksOutside('audit', io.env, asked) ? FAMILIES : DEFAULT_FAMILIES) : new Set<FamilyId>();
  // --fresh: the selected families ignore their records and are recomputed from scratch (and written back).
  // --fresh-gate: only the named families among the selected ones are recomputed; a named family the run does not select has nothing to recompute.
  const full = fresh ? new Set(selected) : freshGates.size > 0 ? new Set([...freshGates].filter((family) => selected.has(family))) : undefined;
  const { result, seconds, raw } = await checkRun({ io, selected, full, use: coverageFrom !== undefined && explicit.size === 0 ? 'bypass' : 'normal', coverageFrom, side, fix, whole, env, asked });
  if (sonarOut !== undefined) writeSonarImport({ repoRoot, file: path.resolve(repoRoot, sonarOut), findings: result.findings, raw, side });
  if (opts.json) out(`${JSON.stringify(result, null, 2)}\n`);
  else { printCheck(result, out); printCheckProofs(result, out); if (result.gate.line) out(`${result.gate.line}\n`); }
  const exit = result.eslint?.errors.length ? 2 : result.ok ? 0 : 1;
  if (verdictFile !== undefined) writeCheckVerdict(path.resolve(repoRoot, verdictFile), repoRoot, { families: selected, side, ok: result.ok === true, forged: result.findings.filter((finding: { code?: string }) => finding.code === FORGED).length });
  writeRunLog(repoRoot, { command: `check${asked.map((gate) => ` --gate ${gate}`).join('')}${side === undefined ? '' : ` --side ${side}`}${fix ? ' --fix' : ''}${fresh ? ' --fresh' : ''}${coverageFrom === undefined ? '' : ` --coverage-from ${JSON.stringify(coverageFrom)}`}`, seconds, exit, families: (result.families as FamilyReport[]).map((report) => ({ ...report, seconds: (result.steps as Dynamic[] | undefined)?.find((row) => row.step === report.family || (row.step === 'hfs' && report.family === 'secrets'))?.seconds ?? 0 })) }, io.env);
  return exit;
}

async function emitMain(opts: Opts, { cwd: repoRoot, stdout: out, orchestrate }: AppIo): Promise<number> {
  if (opts.positional.length) throw new UsageError('starci app emit takes no path');
  requireSides(repoRoot, ['be'], 'starci app emit');
  const be = readRepoDeclaration(loadSlotManifest(), repoRoot).sides?.be;
  if (!be) throw new Error('starci app emit runs at the app root (the folder of hfs.json)');
  const { written, skipped, standIns } = await asOneStep(orchestrate, 'emit', (execute) => emitContractsAsync({ repoRoot: path.join(repoRoot, 'be'), declaration: be, execute }));
  for (const file of written) out(`wrote be/${file}\n`);
  const skipSummary = skipped.length ? `, ${skipped.join(', ')} serve no GraphQL` : '';
  out(`starci app emit: ${written.length} written${skipSummary}\n`);
  for (const [app, lines] of Object.entries(standIns) as [string, string[]][]) {
    out(`${app}: ${lines.length} dependenc${lines.length === 1 ? 'y' : 'ies'} of the resolvers could not load here and stood in (no GraphQL type is affected):\n`);
    for (const line of lines) out(`  ${line}\n`);
  }
  return 0;
}

/** The nouns of `add` that write into an existing app's files by their own generators (scaffold/service.mjs, scaffold/image.mjs) and take no pattern option. */
const ADD_FILE_NOUNS = ['service', 'spec', 'image'];

/** `add service <dir> <name> [--inject ...]`, `add spec <file>.service.ts` and `add image`: never overwrites; an option another noun takes is refused. */
function addFileNoun(noun: string, opts: Opts, repoRoot: string, out: (text: string) => unknown): number {
  const [, ...args] = opts.positional;
  const [first = '', second = ''] = args;
  const foreign = ADD_FLAGS_ALL.filter((flag) => opts[flag.slice(2)] !== undefined);
  if (foreign.length) throw new UsageError(`starci app add ${noun} takes no ${foreign.join(', ')}`);
  if (noun !== 'service' && opts.inject !== undefined) throw new UsageError(`starci app add ${noun} takes no --inject; only add service does`);
  let written: string[];
  if (noun === 'service' && args.length === 2) written = newService({ repoRoot, dir: first, name: second, inject: listFlag(opts, 'inject') ?? [] });
  else if (noun === 'spec' && args.length === 1) written = newSpec({ repoRoot, file: first });
  else if (noun === 'image' && args.length === 0) written = newImages({ repoRoot });
  else throw new UsageError('starci app add takes `service <dir> <name> [--inject ...]`, `spec <file>.service.ts` or `image`');
  for (const file of written) out(`created ${file}\n`);
  return 0;
}

/** The files of the work tree git shows as changed or new, each with its content digest: what an add touched is the difference of two. */
function workTreeState(repoRoot: string): Map<string, string> {
  const listed = lsFiles(['-z', '--modified', '--others', '--exclude-standard'], { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 });
  const state = new Map<string, string>();
  if (listed.status !== 0) return state;
  for (const file of String(listed.stdout).split('\0').filter(Boolean)) {
    try { state.set(file, createHash('sha256').update(fs.readFileSync(path.join(repoRoot, file))).digest('hex')); } catch { state.set(file, 'absent'); }
  }
  return state;
}

/**
 * Writes the files an add touched (created, and existing ones it rewrote such as a compose group) as the app's own prettier prints them, so the
 * generated code passes HFS_FORMAT whatever the lengths of the names it filled in. An app with no prettier installed yet keeps them as written.
 */
async function formatTouched(repoRoot: string, before: Map<string, string>, prettier: Prettier | undefined): Promise<void> {
  let formatter = prettier;
  try { formatter ??= loadPrettier(repoRoot); } catch { return; }
  const touched = [...workTreeState(repoRoot)].filter(([file, digest]) => before.get(file) !== digest).map(([file]) => file);
  await formatFiles({ repoRoot, files: touched, prettier: formatter });
}

async function addMain(opts: Opts, { cwd: repoRoot, stdout: out, prettier }: AppIo): Promise<number> {
  const [noun, given, ...extra] = opts.positional;
  // an app has one job-progress door, so the noun names it
  const name = given ?? (noun === 'job-progress' ? noun : undefined);
  if (noun !== undefined) requireSides(repoRoot, addNounSides(noun, { fe: booleanFlag(opts, 'fe') === true, kind: valueFlag(opts, 'kind') }), `starci app add ${noun}`);
  if (noun !== undefined && ADD_FILE_NOUNS.includes(noun)) return addFileNoun(noun, opts, repoRoot, out);
  if (opts.inject !== undefined) throw new UsageError(`starci app add ${noun ?? '<noun>'} takes no --inject; only add service does`);
  if (!noun || !name || extra.length) throw new UsageError('starci app add takes `<noun> <name>` and the options of the noun');
  const before = workTreeState(repoRoot);
  const { created, registered, updated, notes } = addKind({ repoRoot, noun, name, options: { event: opts.event, from: opts.from, service: opts.service, connection: opts.connection, owner: opts.owner, failed: opts.failed, done: opts.done, fe: booleanFlag(opts, 'fe'), shapes: valueFlag(opts, 'shapes'), read: valueFlag(opts, 'read'), app: valueFlag(opts, 'app'), kind: valueFlag(opts, 'kind'), form: booleanFlag(opts, 'form'), blocks: valueFlag(opts, 'blocks'), tabs: valueFlag(opts, 'tabs'), isolation: valueFlag(opts, 'isolation'), envPrefix: valueFlag(opts, 'env-prefix') } });
  await formatTouched(repoRoot, before, prettier);
  for (const file of created) out(`created ${file}\n`);
  for (const file of updated ?? []) out(`updated ${file}\n`);
  for (const note of notes ?? []) out(`owner step: ${note}\n`);
  const kinds = registered.kinds.length ? `; kinds ${registered.kinds.join(', ')}` : '';
  // A noun that registers nothing in hfs.json (a table, an app, a front-end unit) ends with what it wrote.
  if (registered.patterns.length || registered.kinds.length) out(`starci app add ${noun}: registered patterns ${registered.patterns.join(', ')}${kinds}\n`);
  return 0;
}

/**
 * The sides `starci app scaffold --without <side[,side]>` leaves the new project (contexts/app/stack.md): every side but the named ones, in canonical
 * order. An unknown side, a side named twice and a list that leaves no side are usage errors. Without the flag: be and fe.
 */
export function scaffoldSides(without: string | undefined): ProjectSide[] {
  if (without === undefined) return ['be', 'fe'];
  const named = without.split(',').map((side) => side.trim());
  const unknown = named.filter((side) => !isProjectSide(side));
  if (unknown.length || named.some((side) => side === '')) throw new UsageError(`starci app scaffold --without takes a comma list of ${PROJECT_SIDES.join(', ')} (got ${without})`);
  if (new Set(named).size !== named.length) throw new UsageError(`starci app scaffold --without names a side twice (${without})`);
  const sides = PROJECT_SIDES.filter((side) => !named.includes(side));
  if (!sides.length) throw new UsageError(`starci app scaffold --without ${without} leaves no side: a project declares at least one of ${PROJECT_SIDES.join(', ')}`);
  return sides;
}

async function scaffoldMain(opts: Opts, { cwd, harness, presets, lock, settleBranches, stdout: out, env, peers }: AppIo): Promise<number> {
  const [name, ...extra] = opts.positional;
  const registryVisibility = valueFlag(opts, 'registry-visibility');
  if (!name || extra.length) throw new UsageError(`starci app scaffold takes \`${((VERB_USAGE.scaffold as string[])[0] as string).slice('starci app scaffold '.length)}\``);
  const sides = scaffoldSides(valueFlag(opts, 'without'));
  const contract = valueFlag(opts, 'contract');
  if (contract !== undefined && !(CONTRACT_KINDS as readonly string[]).includes(contract)) throw new UsageError(`starci app scaffold --contract takes ${CONTRACT_KINDS.join(' or ')} (got ${contract})`);
  if (contract === 'rest' && !sides.includes('be')) throw new UsageError('starci app scaffold --contract rest declares the contract of the be api app, but --without leaves out be');
  // Each project owns its own hundred (contexts/app/stack.md): the base is checked against every project the machine's registries know.
  const root = path.resolve(cwd, name);
  const found = peers ? peers() : machinePeers({ env }, { repoRoot: root, appProject: name, env: 'dev' });
  const base = scaffoldBase({ name, root, explicit: valueFlag(opts, 'base-port'), found });
  const { root: created, files } = scaffoldApp({ name, into: path.resolve(cwd), harness, presets: presets ?? scaffoldPresets(), sides, basePort: base.port, ...(contract === undefined ? {} : { contract: contract as ContractKind }), ...(registryVisibility === undefined ? {} : { registryVisibility }), ...(lock ? { lock } : {}) });
  out(`starci app scaffold: created ${created} (${files.length} files)\n`);
  out(`${base.line}\n`);
  const branches = (settleBranches ?? settleScaffoldBranches)(created, name);
  out(branches.branch === 'dev'
    ? 'git: the app is the first commit of main and dev is checked out at it; work on dev (and branches cut from it), main moves only by a release, and the first push sends both: git push -u origin main dev (contexts/work/lane.md)\n'
    : `git: ${branches.committed ? 'the app is the first commit of main, but dev is not checked out' : 'every file is staged on unborn main, not committed'} (${branches.detail}); ${branches.committed ? '' : 'commit it, then '}run git switch --create dev and work there (contexts/work/lane.md)\n`);
  out('next: npm ci (the lockfile, then the git hooks through npm run prepare; after npm ci --ignore-scripts run npm run prepare), then npx starci app check (npm run lint is its lint gate alone)\n');
  return 0;
}

function slotMain(opts: Opts, { cwd: repoRoot, stdout: out }: AppIo): number {
  if (opts.positional.length !== 1) throw new UsageError('starci app slot takes exactly one path');
  const [input = ''] = opts.positional;
  const explained = explainPath({ repoRoot, input });
  if (opts.json) out(`${JSON.stringify(explained, null, 2)}\n`); else printExplain(explained, out);
  return explained.status === 'no-slot' || explained.status === 'ambiguous' ? 1 : 0;
}

/** `starci app stack`: the deploy actions (prepare, render, deploy, converge, verify, rollback, prune, backup, jobs, ...) are the Swarm tooling of stack/cli.mjs. */
async function stackAppMain(argv: string[], { cwd, stdout: out, stderr: err, env, sops, hostIdentity, stackIo, harness }: AppIo): Promise<number> {
  // build-args hands the front end's public build configuration to an fe image.
  if (argv[0] === 'build-args') requireSides(cwd, ['fe'], 'starci app stack build-args');
  return deployStackMain(argv, { ...stackIo, cwd, stdout: out, stderr: err, env, hostIdentity, harness, ...(sops ? { sops } : {}) });
}

/** The actions of `starci test world`: the test-world infrastructure, run by the app's installed @starci/test-world cli on request. */
const WORLD_ACTIONS = ['up', 'down', 'status'];

/** `starci test world <up|down|status>`: the local test world. */
async function worldAppMain(argv: string[], { cwd, stackMain, stdout: out, stderr: err }: AppIo): Promise<number> {
  if (!WORLD_ACTIONS.includes(argv[0] as string)) throw new UsageError(`starci test world takes ${WORLD_ACTIONS.join(', ')}`);
  requireSides(cwd, ['be'], `starci test world ${argv[0] as string}`);
  const run = stackMain ?? await installedStackMain(cwd);
  return run(argv, { cwd, out, err }) as Promise<number>;
}

const DIRECT_VERBS = new Map<string, (argv: string[], io: AppIo) => Promise<number> | number>([['ci', async (argv: string[], io: AppIo) => (await import('../ci/cli.mjs')).ciMain(argv, io)], ['secret', secretMain], ['db', databaseMain], ['data', dataMain], ['stack', stackAppMain], ['world', worldAppMain], ['desktop', (argv: string[], io: AppIo) => desktopMain(argv, io)], ['release', releaseMain], ['coverage', async (argv: string[], io: AppIo) => (await import('../coverage/cli.mjs')).coverageMain(argv, io)], ['audit', async (argv: string[], io: AppIo) => (await import('../audit/cli.mjs')).auditMain(argv, { cwd: io.cwd, stdout: io.stdout, stderr: io.stderr })], ['uiaudit', async (argv: string[], io: AppIo) => (await import('../uiaudit/cli.mjs')).uiauditMain(argv, { cwd: io.cwd, stdout: io.stdout, stderr: io.stderr })], ['shape', async (argv: string[], io: AppIo) => (await import('../uiaudit/shape-cli.mjs')).shapeMain(argv, { cwd: io.cwd, stdout: io.stdout, stderr: io.stderr })], ['draw', async (argv: string[], io: AppIo) => (await import('../emit/brand-draw.mjs')).drawMain(argv, { cwd: io.cwd, stdout: io.stdout, stderr: io.stderr })], ['artifact', async (argv: string[], io: AppIo) => (await import('../ci/artifact.mjs')).artifactMain(argv, { cwd: io.cwd, stdout: io.stdout, stderr: io.stderr })]]);

/** The verbs whose `--env` names a unit of the stack declaration (`<env>/<stack>`, or a bare environment holding one stack). */
const UNIT_VERBS: ReadonlySet<string> = new Set(['stack', 'secret', 'db', 'data', 'ci']);

/** The app root of `cwd`: the nearest folder holding hfs.json, else `cwd`. */
function findAppRoot(cwd: string): string {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'hfs.json'))) return dir;
    if (path.dirname(dir) === dir) return cwd;
  }
}

/**
 * The arguments of a unit verb with its `--env` resolved to a unit id (stack-units.mts resolveUnit): a bare `prod` names the app's one prod stack,
 * several refuse STACKS_UNIT_AMBIGUOUS. A declaration with a key that is no unit id is refused
 * STACKS_UNIT_UNKNOWN before any verb reads it. An app without a declaration is left to the verb.
 */
export function unitArgv(verb: string, argv: readonly string[], cwd: string): string[] {
  if (!UNIT_VERBS.has(verb)) return [...argv];
  const declaration = findStackDeclaration(findAppRoot(cwd));
  if (!declaration.doc) return [...argv];
  const unknown = undeclaredEnvironmentKeys(declaration.doc);
  if (unknown.length) throw Object.assign(new Error(`STACKS_UNIT_UNKNOWN: ${undeclaredStackMessage(`environments.${unknown.join(', environments.')} of .starcistacks/application-stacks.yaml`)}`), { code: 'STACKS_UNIT_UNKNOWN' });
  const units = declaredUnits(declaration.doc);
  return argv.map((arg, index) => {
    if (arg.startsWith('--env=')) return `--env=${resolveUnit(units, arg.slice('--env='.length))}`;
    return argv[index - 1] === '--env' && !arg.startsWith('--') ? resolveUnit(units, arg) : arg;
  });
}

function dispatchMain(verb: string, givenArgv: string[], io: AppIo): Promise<number> | number {
  const argv = unitArgv(verb, givenArgv, io.cwd);

  // `check --release` is the release check : its own flags, parsed by the release verb.
  if (verb === 'check' && argv.includes(RELEASE_CHECK_FLAG)) return releaseCheckMain(argv.filter((arg) => arg !== RELEASE_CHECK_FLAG), io);
  const direct = DIRECT_VERBS.get(verb);
  if (direct) return direct(argv, io);
  return (PARSED[verb] as ParsedVerb).run(parse(verb, argv), io);
}

/** What `main` prints for a thrown error: the usage only after a usage error; a refusal or a tool failure prints its code and message alone. */
function errorMessage(error: unknown): string {
  if (error instanceof ScaffoldRefusal || error instanceof HfsSlotsError || error instanceof ManagedError) return `${(error as Error).message}\n`;
  if (error instanceof ScaffoldError || error instanceof SideRefusal || error instanceof DesktopRefusal) return `${(error as { code: string }).code}: ${(error as Error).message}\n`;
  if (error instanceof UsageError) return `starci app: ${error.message}\n${USAGE}`;
  return `starci app: ${(error as Error).message}\n`;
}

/**
 * `harness` ({ version }) is the CLI that runs this package in-process: its version is the starci-harness an app is judged and
 * scaffolded at (runtime/scripts/hfs/canon-pins.mjs). `run` injects the database runner, `runLinter` the linter transport, `checkApp`
 * the HFS check and `stackIo` Swarm tools; production defaults execute every check. `hostIdentity` ({ label, read }) is the
 * harness CLI's own secret.env SOPS_AGE_KEY, which every verb that opens a sealed member (secret, stack, release, db) reads last for the age identity (decryptionIdentity); `prompt` replaces its masked prompt.
 */
export async function main(argv: string[], {
  cwd: baseCwd = process.cwd(), harness, stdout = (s: string): unknown => process.stdout.write(s), stderr = (s: string): unknown => process.stderr.write(s), presets, prettier, lock, run, stackMain,
  env = process.env, stdin, prompt, hostIdentity, sops, tools, platform, stackIo, runLinter, orchestrate, resident, checkApp, hfsDir, stderrIsTty = process.stderr.isTTY === true,
}: MainOptions = {}): Promise<number> {
  try {
    const global = globalOptions(argv, path.resolve(baseCwd));
    const [verb, ...given] = global.argv;
    // --quiet silences stdout for every verb but check, whose diagnosis it keeps (its progress on stderr is what it mutes).
    const out = global.quiet && verb !== 'check' ? () => {} : stdout;
    if (global.help) { out(usageOf(verb)); return 0; }
    if (!VERBS.includes(verb as string)) { stderr(USAGE); return 2; }
    return await dispatchMain(verb as string, given, { cwd: global.cwd, harness, quiet: global.quiet, stderrIsTty, stdout: out, stderr, presets, prettier, lock, run, stackMain, env, stdin, prompt, hostIdentity, sops, tools, platform, stackIo, orchestrate, resident, runLinter, checkApp, hfsDir });
  } catch (error) {
    stderr(errorMessage(error));
    return 2;
  }
}

// Run when this file is the entry point, compared by real path. The package itself has no bin; this is useful for local diagnostics.
if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
