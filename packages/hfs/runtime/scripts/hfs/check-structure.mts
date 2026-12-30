// check-structure.mts - the HFS app check, behind `starci app check | slot` (packages/hfs) and reusable by any
// runtime check. It reads three things and nothing else: the app's hfs.json, the slot manifest
// (contexts/hfs/slot through scripts/hfs/slots.mts) and the pins (canon-pins.mts: the bundled knowledge/hfs/canon-pins.yaml
// and the version of the starci-harness that runs the check). It never
// writes to the repository it inspects.
//
// checkRepo() answers, for the tracked paths of one app (git ls-files), per scope (the app root and each side folder):
//   HFS_SLOT_UNDECLARED              a tracked path no slot owns (the nearest slot is named)
//   HFS_SLOT_NOT_ENABLED          a tracked path in an opt-in slot the repository did not declare
//   HFS_SLOT_AMBIGUOUS            two slots of equal specificity own the path (a manifest gap, reported not guessed)
//   HFS_TRACKED_MUST_BE_IGNORED   a tracked path in an `ignored` slot (build output, generated files)
//   HFS_FORBIDDEN_PRESENT         a tracked path in a forbidden / `external` slot; in the slot be.tool-config-local (.eslintrc*,
//                                 .eslintignore, a second eslint.config.*, another prettier or jest config) the code is HFS_TOOL_CONFIG_LOCAL instead
//   HFS_MANAGED_FILE_DRIFT, HFS_TOOL_CONFIG_LOCAL (content), HFS_TS_STRICT
//                                 the managed files: produced by packages/hfs/managed/managed.mts, which renders the templates,
//                                 and passed in as `extraFindings` (this module does not read the templates)
//   HFS_SLOT_REQUIRED_MISSING     a file or directory a required slot (or an instance of one) must contain
//   HFS_MIN_INSTANCES             fewer instances of a slot than minInstances
//   HFS_PLAINTEXT_SECRET          (`plaintext-secret`, rules/secrets.mts) a plaintext secret file or value in a tracked file; a `.enc` that is no sops envelope
//   HFS_STACKS_SHAPE              (`stacks-shape`, rules/stacks.mts) invalid stack shape, Swarm runtime policy, host crontab installation or backing duplication
//   HFS_SEEDS_SHAPE (`seeds-shape`, rules/seeds.mts) seed
//                                 data outside the seed levels or unlisted, custody, a schema statement, a document off its schema, test data
//                                 production applies outside its one test account, a secret reference to no sealed seeds-<name> member
//   HFS_CI_LINT_GATE_MISSING          (`ci-lint-gate-missing`, rules/pipeline.mts) CI without the pinned `starci app check`, pre-push without typecheck or lint
//   HFS_DEP_VERSION_SKEW          (`dep-version-skew`, rules/deps.mts) a dependency at two versions in the workspace, or a nested copy in the lockfile
//   HFS_CONTRACT_SNAPSHOT_DRIFT   (`contract-snapshot-drift`, rules/contract.mts) an uncommitted back-end snapshot, or a front-end copy that differs from it
//   HFS_MCP_TOOLS_SNAPSHOT        (`mcp-tools-snapshot`, rules/mcp-tools.mts) a committed MCP tool catalog that is not the canonical `tools/list` snapshot
//   HFS_MCP_TOOLS_SNAPSHOT_MISSING (`mcp-tools-snapshot`, rules/mcp-tools.mts) a back end that serves an MCP server and commits no tool catalog
//   BE_TEST_TOPOLOGY              (`be-test-topology`, rules/test-topology.mts) a `.test` file, a testing/ folder, a second jest configuration
//   FE_NO_TESTS                   (`fe-no-tests`, rules/fe-no-tests.mts) a front end holds a spec, e2e or test-tool file, a test script or a test dependency; no exception
//   BE_FAILURE_CLASS_BY_TEXT      (`be-failure-class-by-text`, rules/failure-class.mts) a back-end source matches a failure code text to decide what a failure is
//   HFS_CONCEPT_CONVENTIONS_MISSING (`concept-conventions-missing`, rules/concepts-conventions.mts) the app root has no conventions concept or its catalog does not link it
//   HFS_CONCEPT_UNCATALOGUED      (`concept-conventions-missing`, rules/concepts-conventions.mts) a concept no catalog row links, or a row whose concept is not tracked
//   BE_LOGGER_REQUIRED            (`be-logger-required`, rules/log-push.mts) an environment declares monitoring.logPush but be/src/modules/platform/logging imports no winston-loki
//   FE_STACK_FORBIDDEN            (rules/fe-stack.mts) a front-end manifest (the fe side's, or the app root's minus the back end's own libraries)
//                                 declares a package knowledge/hfs/fe-stack.yaml forbids
//   HFS_SECRET_CUSTODY       (`secret-custody`, rules/secret-custody.mts) secret material or a forbidden custody path, beside the one `plaintext-secret` scan
//   HFS_BACKING_UNDECLARED, HFS_BACKING_UNUSED (`starciwork-forbidden`, rules/edition.mts) a client library or a pattern of a backing
//                                 service hfs.json sides.be.backing does not declare, or a declared service no dependency consumes
//   DB_MIGRATION_SHAPE ... DB_MIGRATION_PATH, DB_PRIMARY_KEY_SHAPE, DB_FOREIGN_KEY_NAME, DB_FOREIGN_KEY_INDEX (`db-migration-shape`, `db-rls-required`, `db-definer-safe`, `db-migration-path`, `db-primary-key-shape`, rules/database.mts, async: passed in as extraFindings) the db/ migrations, policies, definer functions and buckets; generated types
//   BE_SPEC_PLACEMENT             (`be-spec-placement`, rules/spec-placement.mts) a spec or test file outside the four test layers, scripts/ and tools/ included
//   HFS_REPO_LOCAL_CHECK          (`repo-local-check`, rules/repo-local-checks.mts) a local eslint rule or plugin, a check-named script outside the project program folders, an undeclared project check
//   HFS_LINT_SUPPRESSION_FILE     (`lint-suppression-file`, rules/lint-suppression.mts) an eslint suppressions file, script or option
//   HFS_BYPASS_MARKER             (`bypass-marker`, rules/bypass-markers.mts) an inline disable, type-check escape, skipped test or swallowed failure
//   FE_GRAPHQL_CONTRACT           (`fe-graphql-contract`, rules/fe-contract-documents.mts) a front-end GraphQL document the back end's contract snapshot does not serve
//   HFS_MONO_* (`mono-workspaces`, `mono-fe-workspace`, `mono-nest-projects`, `mono-workspace-dep`, rules/monorepo.mts) the monorepo shape; BE_CLI_REQUIRED (`be-cli-required`, rules/cli.mts) the one cli app
//   HFS_SERVICE_PLACEMENT, HFS_IMAGE_UNPINNED, HFS_SERVICE_STACK_DECLARATION, HFS_EVENT_CONTRACT   (`service-placement`, `image-unpinned`, `service-stack-declaration`, `event-contract`, rules/services.mts) the microservice policy of a product with more than one service
//   BE_EVENT_CLASS_CONTRACT, BE_KIND_DECLARATION, BE_KIND_EMPTY, BE_KIND_UNKNOWN, BE_KIND_TRANSPORT, BE_SSE_DOOR_PLACEMENT   (rules/app-root.mts: event-bus.mts and kinds.mts) a typed event class the vendored contract does not list, a declared pattern whose proof scenarios have no test, and the trigger kinds of the features (declared, whole, never empty)
//   HFS_IMAGE_INPUT_MISSING      (`image-input-missing`, rules/image-inputs.mts) an input the build of an image reads (an installed or built workspace, a script's file, an import, turbo.json, the canon root inputs) that its Dockerfile does not copy
//   DB_CROSS_SCHEMA_REFERENCE, BE_CROSS_DATABASE_SQL   (`db-cross-schema-reference`, `be-cross-database-sql`, rules/database-cross-schema.mts) a migration or a back-end module of one database that names an object of another declared database's schema
//   FE_WIRE_GENERATED, FE_I18N_PLACEMENT, FE_I18N_CATALOG   (`fe-wire-generated`, `fe-i18n-placement`, `fe-i18n-catalog`, rules/frontend.mjs) the front-end tree of each app
//   FE_I18N_LOCALE_MISSING        (`fe-i18n-catalog`, rules/i18n-locales.mts) a locale defineI18n declares with no catalog, or a catalog of an undeclared locale
//   HFS_GITIGNORE_BLOCK_DRIFT, HFS_SONAR_CONFIG, HFS_COVERAGE_SCOPE_DRIFT   (`gitignore-block-drift`, `sonar-config`, `coverage-scope-drift`) produced by packages/hfs/managed/managed.mts, which renders the templates
//   HFS_FORMAT                    (`format`) produced by packages/hfs/managed/format.mts, which runs the repository's own prettier
//                                 both are passed in as `extraFindings`: this module reads no template and starts no tool
//   HFS_CANON_PIN_DRIFT           a dependency whose declared version is not the pinned one
//   BE_SOURCE_FORM                (be) a tracked src/apps .ts file whose name is not index.ts, main.ts or <kebab>.<suffix>.ts with a suffix of ruleParams.be.suffixes
//   HFS_EMPTY_DIR                 a directory with no file below it (git never tracks one), outside .git, node_modules and ignored slots
//   HFS_GHOST_TREE                an empty directory beside a sibling within two edits of its name (business / bussiness)
//   HFS_UNTRACKED_ROOT_ENTRY      an entry git neither tracks nor ignores, outside an `ignored` slot (`untracked-root-entry`)
// A runtime repository (hfs.json kind runtime, judged with knowledge/hfs/runtime-slots.yaml) gets the per-path slot findings,
// the required files and minimum instances and the tree findings only; scripts/hfs/runtime-check.mjs adds the runtime rules.
// checkRepository() is the whole `starci app check`: checkRepo() plus the architecture machine (scripts/hfs/architecture/index.mts, one
// implementation; the published bundle carries a byte copy), its violations and errors reported as findings under their own
// codes; `fast` limits both to the owners changed since the merge-base. Every finding carries its code and the Vietnamese why text of modules/core/failure-codes.yaml. Only `error`
// findings fail the check.
import { extensionWhy } from '../lib/project-ext.mjs';
import path from 'node:path';
import { appWiring, BOOT_PROOF_CODE, BOOT_PROOF_TIMEOUT, DI_RING_CODE } from './app-wiring.mjs';
import { coverageFrom as coverageFromReport } from './coverage-from.mjs';
import { skillRoot } from '../../engine/runtime-root.mjs';
import { ARCHITECTURE_RULE_IDS, checkArchitecture } from './architecture/index.mjs';
import { canonPins } from './canon-pins.mjs';
import { readCatalogOnce } from './catalog-once.mjs';
import { APP_SCOPE, HFS_DECLARATION_FILE, appRelativeMessages, HfsSlotsError, createSlotResolver, declaredAppSides, loadSlotManifest, openHfs, readRepoDeclaration, resolveRepoDeclaration, type OwnerUnit, type RepoView, type RequiredPaths, type Resolver, type Slot, type SlotManifest } from './slots.mjs';
import type { CanonPins } from './canon-pins.mjs';
import type { Side } from './slot-manifest-shape.mjs';
import { judgePackages, workspaceCommandFindings } from './rules/package-use.mjs';
import { collectPackageFacts } from './rules/package-facts.mjs';
import { summarize, withWhy, type Finding, type Summary, type Why } from './check-results.mjs';
import { RUNTIME_KIND } from './manifest-shape.mjs';
import { lsFiles } from '../api/git/ls-files.mjs';
import { diff as gitDiff } from '../api/git/diff.mjs';
import { mergeBase } from '../api/git/merge-base.mjs';
import { gitOutputOf } from '../lib/git.mjs';
import { posixPath } from '../lib/path-key.mjs';
import { treeFindings } from './tree-findings.mjs';
import { contractFindings } from './rules/contract.mjs';
import { mcpToolsSnapshotFindings } from './rules/mcp-tools.mjs';
import { appRootFindings } from './rules/app-root.mjs';
import { conceptConventionsFindings } from './rules/concepts-conventions.mjs';
import { TECH_DEBT_DIR } from './rules/tech-debt.mjs';
import { logPushFindings } from './rules/log-push.mjs';
import { failureClassFindings } from './rules/failure-class.mjs';
import { frontendFindings } from './rules/frontend-tree.mjs';
import { localeCatalogFindings } from './rules/i18n-locales.mjs';
import { lintSuppressionFindings } from './rules/lint-suppression.mjs';
import { bypassMarkerFindings, bypassReadsContent } from './rules/bypass-markers.mjs';
import { MANAGED_CI } from '../lib/bypass-markers.mjs';
import { DECLARATION, STACK_ROOT } from '../lib/stack-declaration.mjs';
import { repoLocalCheckFindings } from './rules/repo-local-checks.mjs';
import { sealedSecretFindings } from './rules/secret-custody.mjs';
import { readmeManifestOf, secretReadsContent, untrackedSecretFindings } from './rules/secrets.mjs';
import { memoFiles, type FileRule } from './rule-memo.mjs';
import { isLegacyWorkPath, LEGACY_WORK_DIR, legacyWorkFolderOf } from '../lib/legacy-work.mjs';
import { legacyWorkFinding, pathFindings } from './path-findings.mjs';
import type { Surface } from './architecture/index.mjs';
import { checkAppRoot, checkRepoPresentation, trackedTreeView } from "./architecture/hfs.mjs"
import { scenarioFindings } from "./rules/scenario-index.mjs"
import { testTopologyFindings } from './rules/test-topology.mjs';
import { testInfraPlacementFindings } from './rules/test-infra-placement.mjs';
import { feNoTestsFindings } from './rules/fe-no-tests.mjs';
import { editionFindings } from './rules/edition.mjs';
import { feStackFindings } from './rules/fe-stack.mjs';
import { A15_CODES, a15Findings } from './rules/a15-findings.mjs';
import { trackedStacksGateFindings } from './stacks-gate.mjs';
import { byCodeUnit } from '../lib/list.mjs';
import { pinFindings, pinnedManifests } from './pin-findings.mjs';
import { requiredFileApplies } from './slot-required.mjs';
import { REFUSAL_CODES } from './refusal-codes.mjs';
export { REFUSAL_CODES } from './refusal-codes.mjs';

export const FAILURE_CODES_FILE = 'modules/core/failure-codes.yaml';
/** The codes this module emits that are not the slot loader's own: the why bundle of packages/hfs ships exactly these plus the loader's. */
export const CHECK_CODES = Object.freeze([
  'HFS_SLOT_UNDECLARED', 'HFS_SLOT_NOT_ENABLED', 'HFS_SLOT_AMBIGUOUS', 'HFS_TRACKED_MUST_BE_IGNORED', 'HFS_FORBIDDEN_PRESENT',
  'HFS_SLOT_REQUIRED_MISSING', 'HFS_MIN_INSTANCES', 'HFS_CANON_PIN_DRIFT', 'BE_SOURCE_FORM',
  'HFS_MANAGED_FILE_DRIFT', 'HFS_TOOL_CONFIG_LOCAL', 'HFS_RULE_OFF_WITHOUT_REPLACEMENT', 'HFS_TS_STRICT',
  'HFS_PLAINTEXT_SECRET', 'HFS_STACKS_SHAPE', 'HFS_BRANCH_PROFILE_INVALID', 'HFS_GATE_DECLARATION_INVALID', 'HFS_CUTOVER_DECLARATION_INVALID', 'HFS_CUTOVER_EXPIRED', 'LINT_RATCHET_RAISED', 'LINT_NEW_CODE_FINDING', 'COVERAGE_NEW_CODE_BELOW', 'HFS_DEV_BRANCH_MISSING', 'STACK_PENDING_MIGRATIONS', 'STACK_DEAD_LETTER_REPEAT', 'STACK_BASE_PORT_OVERLAP', 'HFS_SEEDS_SHAPE', 'HFS_CI_LINT_GATE_MISSING', 'HFS_DEP_VERSION_SKEW', 'HFS_CONTRACT_SNAPSHOT_DRIFT', 'HFS_MCP_TOOLS_SNAPSHOT', 'HFS_MCP_TOOLS_SNAPSHOT_MISSING',
  'BE_TEST_TOPOLOGY', 'BE_SPEC_PLACEMENT', 'BE_KIND_UNKNOWN', 'BE_KIND_TRANSPORT', 'BE_SSE_DOOR_PLACEMENT', 'HFS_REPO_LOCAL_CHECK', 'HFS_PROJECT_CHECK_FAILED', 'HFS_STEP_FAILED', 'HFS_DIST_TOOL_MISSING', 'HFS_DIST_CHECK_FAILED', 'HFS_DIST_DEPS_FAILED', 'HFS_DIST_DRIFT', 'HFS_LINT_SUPPRESSION_FILE', 'HFS_BYPASS_MARKER', 'FE_GRAPHQL_CONTRACT', 'FE_NO_TESTS', 'HFS_MONO_WORKSPACES', 'HFS_MONO_FE_WORKSPACE', 'HFS_MONO_NEST_PROJECTS', 'HFS_MONO_WORKSPACE_DEP', 'BE_CLI_REQUIRED', 'BE_CLI_COMMAND_SHAPE', 'FE_WIRE_GENERATED', 'FE_I18N_PLACEMENT', 'FE_I18N_CATALOG', 'FE_I18N_LOCALE_MISSING', 'HFS_SERVICE_PLACEMENT', 'HFS_IMAGE_UNPINNED', 'HFS_SERVICE_STACK_DECLARATION', 'HFS_EVENT_CONTRACT', 'BE_EVENT_CLASS_CONTRACT', 'BE_PATTERN_SPEC_MISSING', 'BE_CONTRACT_BREAKING', 'BE_KIND_DECLARATION', 'BE_KIND_EMPTY', 'HFS_DOCKER_BUILD_CONTEXT', 'HFS_DOCKER_STAGES', 'HFS_DOCKER_ENTRY', 'HFS_DOCKER_BASE_PIN', 'HFS_DOCKER_SECRETS', 'HFS_IMAGE_INPUT_MISSING',
  'FE_STACK_FORBIDDEN', 'HFS_BACKING_UNDECLARED', 'HFS_BACKING_UNUSED', 'HFS_SECRET_CUSTODY', 'HFS_STARCIWORK_FORBIDDEN',
  'DB_MIGRATION_SHAPE', 'DB_RLS_REQUIRED', 'DB_DYNAMIC_DDL', 'DB_POLICY_SHAPE', 'DB_DEFINER_SAFE', 'DB_STORAGE_POLICY', 'DB_MIGRATION_PATH', 'DB_MIGRATION_PUBLIC_SCHEMA', 'DB_CROSS_SCHEMA_REFERENCE', 'BE_CROSS_DATABASE_SQL',
  'HFS_DOCKER_HEALTHCHECK_FAKE', 'DB_APP_ROLE', 'DB_FORCE_RLS_DEFAULT', 'DB_PRIMARY_KEY_SHAPE', 'DB_FOREIGN_KEY_NAME', 'DB_FOREIGN_KEY_INDEX', 'BE_FAILURE_CLASS_BY_TEXT', 'HFS_CONCEPT_CONVENTIONS_MISSING', 'HFS_CONCEPT_UNCATALOGUED',
  'DB_POLICY_TAUTOLOGY', 'DB_VIEW_UNSAFE', 'DB_STORAGE_PREFIX', 'DB_DEFINER_REVOKE',
  'HFS_GITIGNORE_BLOCK_DRIFT', 'HFS_SONAR_CONFIG', 'HFS_COVERAGE_SCOPE_DRIFT', 'HFS_FORMAT', 'HFS_CHECK_CACHE_FORGED', 'HFS_CHECK_CACHE_STALE', 'HFS_CHECK_CACHE_MISSING', 'HFS_CHECK_CACHE_UNWARMED', 'HFS_CHECK_CACHE_UNPORTABLE', 'HFS_CHECK_CACHE_VERIFY_LOCKED',
  'HFS_EMPTY_DIR', 'HFS_GHOST_TREE', 'HFS_UNTRACKED_ROOT_ENTRY',
  ...A15_CODES,
  ...REFUSAL_CODES,
]);
/** Every code `starci app check` can report: its own and every code the architecture machine can emit (derived from the machine's rule id lists). */
export const ALL_CHECK_CODES = Object.freeze([...new Set([...CHECK_CODES, ...ARCHITECTURE_RULE_IDS])].sort(byCodeUnit));
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;
const VAR = /<([a-z][a-z0-9-]*)>/g;

/** A finding of `starci app check`: the code and level of every finding, with the path and message most carry. */
export interface CheckFinding extends Finding { path?: string | undefined; message?: string; origin?: string; side?: string; line?: number | undefined; column?: number | undefined }
/** The CLI that runs the check. */
export interface Harness { version?: string }
/** One violation or error of the architecture machine. */
export interface MachineItem { ruleId: string; message: string; path?: string | null | undefined; line?: number | undefined; column?: number | undefined }
/** A report of the architecture machine. */
export interface MachineReport { ok?: boolean; files: number; kinds: string[]; violations: MachineItem[]; errors: MachineItem[] }
export type MachineFn = (input: { repositoryRoot: string; base?: string | undefined; surface?: Surface | undefined; paths?: string[] | undefined; fast?: boolean | undefined }) => MachineReport;
/** The result of checkRepo. */
export interface CheckResult { ok: boolean; repoRoot: string; manifest: string; profile: string | null; apps: readonly unknown[]; tracked: number; findings: CheckFinding[]; counts: Summary }
/** The result of checkRepository: checkRepo's plus the machine, the fast marker and the optional proof reports. */
export interface RepositoryResult extends CheckResult { machine: Record<string, unknown>; fast?: { base: string; changed: number }; [key: string]: unknown }

const refuse: (code: string, message: string, details?: Record<string, unknown>) => never = (code, message, details = {}) => { throw new HfsSlotsError(code, message, details); };

type CheckManifest = SlotManifest;
type CheckRepo = RepoView;
type CheckResolver = Resolver;
type CheckSlot = Slot;
type SlotInstance = OwnerUnit;

/** {code: {title, title_vi, meaning_vi, nextStep_vi}} for the codes asked for, read from the failure-code catalog under `root`. */
export function readWhy(root: string = skillRoot, codes: readonly string[] = CHECK_CODES): Record<string, Why> {
  const catalog = readCatalogOnce(path.join(root, FAILURE_CODES_FILE));
  const why: Record<string, Why> = {};
  for (const code of codes) {
    // A code of the project's extension (`ext-invalid`) is no catalog code: its entry is the rule's own id and doc, known once the extension is loaded.
    const entry = catalog?.[code] ?? extensionWhy(code);
    if (!entry) refuse('HFS_MANIFEST_INVALID', `${FAILURE_CODES_FILE} has no entry for ${code}`, { code });
    why[code] = { title: entry.title, titleVi: entry.title_vi, whyVi: entry.meaning_vi, nextStepVi: entry.nextStep_vi };
  }
  return why;
}

/** Repository-relative tracked paths (git ls-files, posix separators; what the index holds, whatever the work tree shows). A directory that is not a Git work tree is a refusal. */
export function trackedFiles(repoRoot: string): string[] {
  let out: string;
  try {
    out = gitOutputOf(lsFiles(['-z', '--cached', '--exclude-standard'], { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 }), 'git ls-files');
  } catch (error) {
    refuse('HFS_REPO_UNREADABLE', `${repoRoot} is not a readable Git work tree (${String((error as { stderr?: unknown; message?: unknown } | null | undefined)?.stderr ?? (error as { message?: unknown } | null | undefined)?.message ?? error).trim().split('\n')[0]})`, { repoRoot });
  }
  return out.split('\0').filter(Boolean).map(posixPath);
}

/**
 * Repository-relative files git neither tracks nor ignores (git ls-files --others --exclude-standard): what a check, which judges the
 * index (trackedFiles), leaves unjudged until `git add` stages them. A directory that is not a Git work tree is a refusal.
 */
export function untrackedFiles(repoRoot: string): string[] {
  let out: string;
  try {
    out = gitOutputOf(lsFiles(['-z', '--others', '--exclude-standard'], { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 }), 'git ls-files');
  } catch (error) {
    refuse('HFS_REPO_UNREADABLE', `${repoRoot} is not a readable Git work tree (${String((error as { stderr?: unknown; message?: unknown } | null | undefined)?.stderr ?? (error as { message?: unknown } | null | undefined)?.message ?? error).trim().split('\n')[0]})`, { repoRoot });
  }
  return out.split('\0').filter(Boolean).map(posixPath);
}

const fill =(text: string, bindings: Record<string, string>): string => String(text).replace(VAR, (whole: string, name: string) => bindings[name] ?? whole);

/** Instances (slot, root, bindings) present in the tracked tree, for every slot that names required files or a minimum. */
function instancesOf(resolver: CheckResolver, files: string[]): SlotInstance[] {
  const found = new Map<string, SlotInstance>();
  const note = (slotId: string, root: string, bindings: Record<string, string>): void => {
    const slot = resolver.slot(slotId);
    if (!slot || !(slot.requires?.length || slot.minInstances)) return;
    const key = `${slotId}|${root}`;
    if (!found.has(key)) found.set(key, { slot: slotId, root, bindings });
  };
  for (const file of files) {
    const c = resolver.classifyPath(file);
    if (c.status === 'owned') note(c.slot, c.root, c.bindings);
    const owner = c.status === 'owned' ? resolver.ownerOf(file) : null;
    if (owner) note(owner.slot, owner.root, owner.bindings);
  }
  return [...found.values()];
}

const requiredOf = (slot: CheckSlot, instance: SlotInstance): string[] => (slot.requires ?? []).map((entry: string) => {
  const rooted = entry.startsWith('/');
  const filled = fill(rooted ? entry.slice(1) : entry, instance.bindings);
  return rooted || !instance.root ? filled : `${instance.root}/${filled}`;
});

const appOf = (p: string): string | undefined => /^apps\/([^/]+)\//.exec(p)?.[1];

/** A side-relative path (or null) as an app-relative one. */
const onSide = (side: string, p: string | undefined): string | undefined => (p ? path.posix.normalize(`${side}/${p}`) : p);

function appendRequiredPathFindings(findings: CheckFinding[], resolver: CheckResolver, files: string[], required: RequiredPaths, present: (p: string) => boolean, selected = files): SlotInstance[] {
  const missing = new Set<string>();
  const missingFile = (slot: string, p: string, via: string): void => {
    const key = `${slot}|${p}`;
    if (missing.has(key) || present(p) || !requiredFileApplies(slot, p, files)) return;
    missing.add(key);
    const app = appOf(p);
    const appNote = app ? ` (app ${app})` : '';
    findings.push({ code: 'HFS_SLOT_REQUIRED_MISSING', level: 'error', path: p, slot, via, ...(app ? { app } : {}), message: `${slot} requires ${p}${appNote}, which is not tracked${p === TECH_DEBT_DIR ? `: make ${p}.gitkeep, an empty file, and track it (an app with no known debt has that file alone)` : ''}` });
  };
  for (const entry of required.paths) if (!entry.side) missingFile(entry.slot, entry.path, entry.via);
  const instances = instancesOf(resolver, selected)
  for (const instance of instances) for (const p of requiredOf(resolver.slot(instance.slot) as CheckSlot, instance)) missingFile(instance.slot, p, 'requires');
  return instances;
}

function minimumInstanceFindings(resolver: CheckResolver, required: RequiredPaths, instances: SlotInstance[]): CheckFinding[] {
  const findings: CheckFinding[] = [];
  for (const { slot, min, appKind, side } of required.minimums) {
    if (appKind !== undefined || side) continue;     // an app-kind minimum is checked by requiredPaths (one path set per declared app)
    const count = instances.filter((instance) => instance.slot === slot).length;
    if (count < min) findings.push({ code: 'HFS_MIN_INSTANCES', level: 'error', path: (resolver.slot(slot) as CheckSlot).path, slot, min, count, message: `${slot} needs at least ${min} instance${min === 1 ? '' : 's'} (${(resolver.slot(slot) as CheckSlot).path}), found ${count}` });
  }
  return findings;
}

interface ContentRuleInput {
  repoRoot: string; repo: CheckRepo; resolver: CheckResolver; files: string[]; all: string[]; scoped: Set<string> | null; pins: () => CanonPins; harness: Harness | undefined; fileFindings: CheckFinding[];
  inScope: (file: string) => boolean; isRoot: boolean; appSide: boolean; withDeclaration: boolean; manifest: CheckManifest; phase: string
}

/**
 * The rules whose findings for a file depend on that file alone (and the files `deps` names), so the result cache keeps them per file by content hash
 * (contexts/lane/cache/what-is-reused.yaml): the plaintext secrets (`plaintext-secret` and the custody L17), the bypass markers (`bypass-marker`).
 * Each rule's findings carry the path of the file they judge; `check-cache-structure-rules.spec.mts` proves that and the declared `deps` under a file-system recorder.
 */
export function perFileRules({ repoRoot, repo, resolver, inScope }: { repoRoot: string; repo: CheckRepo; resolver: CheckResolver; inScope: (file: string) => boolean }): FileRule[] {
  return [
    { id: 'secret', readsContent: secretReadsContent, run: (list) => sealedSecretFindings({ repoRoot, files: list.filter((file) => inScope(file)), resolver, repo }), deps: (file) => readmeManifestOf(file) ?? [] },
    // The managed ci.yml is judged with the gate declaration, whose idled jobs are its render (`bypass-marker`, contexts/lane/lint/gate-off.yaml).
    { id: 'bypass-marker', readsContent: bypassReadsContent, run: (list) => bypassMarkerFindings({ repoRoot, files: list.filter((file) => inScope(file)) }), deps: (file) => (file === MANAGED_CI ? [`${STACK_ROOT}/${DECLARATION}`] : []) },
  ];
}

/** Direct diagnostics for --files. Only the selected slots and rule readers run, without a structure session or TypeScript program. */
export function checkSelectedStructure(repoRoot: string, gate: "hfs" | "secrets", files: string[], tracked: string[], explain: (reason: string) => void, cached?: Resolver) {
    const root = cached ?? openHfs({ repoRoot })
    const app = root.repo
    const expanded = new Set<string>()
    const findings: CheckFinding[] = []
    const inspect = (resolver: CheckResolver, selected: string[], candidates: string[], side?: string): void => {
        if (!selected.length) return
        const repo = resolver.repo
        const cwd = side ? path.join(repoRoot, side) : repoRoot
        const prefix = side ? side + "/" : ""
        const scoped = new Set(selected)
        const found: CheckFinding[] = []
        if (gate === "hfs") {
            if (repo.profile === "be") found.push(...scenarioFindings(cwd, candidates, selected, file => {
                if (!scoped.has(file)) expanded.add(prefix + file)
            }))
            found.push(...pathFindings({ files: selected, resolver, profile: repo.profile }))
            for (const file of selected) {
                const owner = resolver.ownerOf(file)
                if (owner) expanded.add(prefix + owner.root)
            }
            const present = (file: string): boolean => file.endsWith("/") ? tracked.some(name => name.startsWith(prefix + file)) : tracked.includes(prefix + file)
            appendRequiredPathFindings(found, resolver, candidates, { paths: [], minimums: [] }, present, selected)
            for (const item of found) if (item.path && !scoped.has(item.path)) expanded.add(prefix + item.path)
            if (repo.profile === APP_SCOPE && scoped.has("README.md")) {
                const presentation = checkRepoPresentation({ root: cwd, tree: trackedTreeView(tracked) })
                for (const item of presentation.violations) if (item.path === "README.md") {
                    found.push({ code: item.ruleId, level: "error", path: item.path, message: item.message, line: item.line, column: item.column })
                }
            }
        }
        for (const rule of perFileRules({ repoRoot: cwd, repo, resolver, inScope: () => true })) {
            if ((rule.id === "secret") !== (gate === "secrets")) continue
            const readers = candidates.filter(name => !scoped.has(name) && rule.deps?.(name).some(input => scoped.has(input)))
            if (readers.length) explain(`${rule.id} also checks ${readers.map(name => prefix + name).join(", ")} because they read selected inputs.`)
            for (const reader of readers) expanded.add(prefix + reader)
            found.push(...rule.run([...selected, ...readers]))
        }
        if (side && found.length) {
            const entries = new Set([...selected, ...found.flatMap(item => item.path ?? [])].map(name => name.split("/")[0] ?? "").filter(Boolean))
            const message = appRelativeMessages(side, cwd, [...entries])
            for (const item of found) findings.push({ ...item, side, path: onSide(side, item.path), message: message(item.message ?? item.code) })
        } else findings.push(...found)
    }
    if (gate === "hfs") explain("Checks selected slots, required owner files and declared cross-file inputs. Whole-program architecture and repository-wide rules are not judged.")
    if (app.profile !== APP_SCOPE) inspect(root, files, tracked)
    else {
        const sides = declaredAppSides(app)
        const own = (file: string): boolean => root.sideOf!(file) === null
        const rootFiles = files.filter(own)
        if (files.some(file => !own(file) && !sides.some(side => file.startsWith(side + "/")))) {
            throw new Error("The selection includes a file on an undeclared side. Check hfs.json.")
        }
        if (rootFiles.length) inspect(root, rootFiles, tracked.filter(own))
        if (gate === "hfs" && rootFiles.length && root.sides?.be) {
            findings.push(...workspaceCommandFindings(repoRoot, tracked, root.sides.be.ruleParams(), rootFiles))
        }
        for (const side of sides) {
            const local = (names: string[]): string[] => names.filter(file => file.startsWith(side + "/")).map(file => file.slice(side.length + 1))
            const selected = local(files)
            if (selected.length) inspect(root.sides![side], selected, local(tracked), side)
        }
    }
    return { findings, checked: files.length, expanded: [...expanded] }
}

function contentRuleFindings({ repoRoot, repo, resolver, files, all, scoped, pins, harness, fileFindings, inScope, isRoot, appSide, withDeclaration, manifest, phase }: ContentRuleInput): CheckFinding[] {
  // The table of pins is read only where a manifest is judged by it: the verdict over a tree without one rests on no pin.
  const manifests = pinnedManifests(files, repo.profile, scoped);
  const findings: CheckFinding[] = [
    ...(manifests.length === 0 ? [] : pinFindings({ repoRoot, files: manifests, profile: repo.profile, pins: pins() })),
    ...fileFindings,
    ...editionFindings({ repoRoot, files: files.filter((file) => inScope(file)), all, repo, manifest, withDeclaration }),
    ...feStackFindings({ repoRoot, files: files.filter((file) => inScope(file)), repo, manifest }),
    ...repoLocalCheckFindings({ repoRoot, files }),
    ...lintSuppressionFindings({ repoRoot, files }),
    ...a15Findings({ repoRoot, files, all, repo, resolver, manifest, isRoot, appSide, inScope }),
  ];
  findings.push(...trackedStacksGateFindings({ repoRoot, files, all, repo, resolver, manifest, isRoot, inScope, existingFindings: findings as { code: string; path: string; message: string }[] }));
  if (isRoot) {
    findings.push(
      ...appRootFindings({ repoRoot, files, all, repo, resolver, harness, phase }),
      ...(files.some(isLegacyWorkPath) ? [] : conceptConventionsFindings({ repoRoot, files: files.filter((file) => inScope(file) || file.startsWith('.starcistacks/concepts/')) })), // the retired folder is one finding (`starciwork-forbidden`), its concepts judged once they moved
      ...logPushFindings({ repoRoot, all }),
      ...checkAppRoot({ root: repoRoot, resolver, tree: trackedTreeView(all) }).violations.filter((item) => item.path !== LEGACY_WORK_DIR).map((item) => ({ code: item.ruleId, level: 'error', path: item.path, line: item.line, column: item.column, source: 'machine', message: `${item.path}: ${item.message}` })),
    );
  } else if (repo.profile === 'be') {
    findings.push(...contractFindings({ repoRoot, files, repo, resolver }), ...mcpToolsSnapshotFindings({ repoRoot, files, repo }), ...testTopologyFindings({ repoRoot, files }), ...testInfraPlacementFindings({ repoRoot, files }), ...failureClassFindings({ repoRoot, files: files.filter((file) => inScope(file)) }));
  } else {
    findings.push(...frontendFindings({ repoRoot, files, repo }), ...localeCatalogFindings({ repoRoot, files, repo }), ...feNoTestsFindings({ repoRoot, files: files.filter((file) => inScope(file)) }));
  }
  return findings;
}

/**
 * The findings of one scope: the app root (profile app; its own files, and the rules of the files only the root holds: the one
 * package.json and lockfile, CI, hooks, .starcistacks) or one side (profile be or fe; the side folder is `repoRoot` and every path is
 * relative to it, exactly as the standalone repository root was). `files` are the scope's tracked paths; `all` (root only) every
 * tracked path of the app, for the rules that read across it (dependency skew, proof commands).
 */
interface ScopeInput {
  repoRoot: string; root: string; harness: Harness | undefined; pins: CanonPins | undefined; repo: CheckRepo; resolver: CheckResolver; files: string[]; all?: string[];
  scoped: Set<string> | null; manifest: CheckManifest; appSide?: boolean; withDeclaration?: boolean; phase: string
}

function scopeFindings({ repoRoot, root, harness, pins, repo, resolver, files, all = files, scoped, manifest, appSide = false, withDeclaration = true, phase }: ScopeInput): CheckFinding[] {
  const inScope = (file: string): boolean => !scoped || scoped.has(file);
  // A required directory of the root (be/, fe/) is present through the files below it, which are the sides' own.
  const trackedSet = new Set(all);
  const present = (p: string): boolean => (p.endsWith('/') ? all.some((f) => f.startsWith(p)) : trackedSet.has(p));
  const isRoot = repo.profile === APP_SCOPE;
  const findings: CheckFinding[] = pathFindings({ files: files.filter(inScope), resolver, profile: repo.profile });
  const required = resolver.requiredPaths();
  const instances = appendRequiredPathFindings(findings, resolver, files, required, present);
  findings.push(...minimumInstanceFindings(resolver, required, instances));
  // The runtime repository (kind runtime) is judged here by its tree law only; its own rules run in scripts/hfs/runtime-check.mjs.
  if (repo.kind === RUNTIME_KIND) return findings;

  const fileFindings = memoFiles(repoRoot, files, perFileRules({ repoRoot, repo, resolver, inScope }));
  findings.push(...contentRuleFindings({ repoRoot, repo, resolver, files, all, scoped, pins: () => pins ?? canonPins({ root, harness }), harness, fileFindings, inScope, isRoot, appSide, withDeclaration, manifest, phase }));
  return findings;
}

/**
 * The check of one app. `repoRoot` is the app root (a side folder is checked as that side alone). `harness` ({ version }) is the CLI
 * that runs the check, whose version is the app's starci-harness pin (canon-pins.mts). `pins` is the table the manifests are judged by, the canon's when absent
 * (a spec that is not about the numbers of the canon hands its own). `declaration` overrides hfs.json
 * (a dry run over an app that has none); `files` overrides git ls-files (specs), app-relative. `only` (a list of app-relative paths)
 * limits the per-path checks (slot, pin, size) to those paths; the checks of the tree as a whole (required files, minimum instances,
 * empty directories, untracked entries) are not per-path. `tree: false` skips the file-system checks (empty directories, ghosts,
 * untracked); they also do not run over `files`, which is a dry run. `extraFindings` are findings another emitter produced for the
 * same app (the managed files, the formatter, the contract emit), app-relative, judged and counted with this module's own.
 * The root scope and each side run their own rules over their own files (hfs checks per side, the side folder as the old repository
 * root, plus the root checks); every finding path is app-relative. Returns {ok, profile, apps, manifest, tracked, findings, counts};
 * a missing or invalid hfs.json is one HFS_DECLARATION_INVALID / HFS_MANIFEST_MAJOR_MISMATCH error finding, never an exception.
 * `phase: 'source'` is the runtime's no-install example-render pass: tracked obligations still run, while ignored generated
 * artifact presence/freshness belongs to the default `workspace` phase after codegen. Ordinary app check/lint always use it.
 */
export interface CheckRepoInput {
  repoRoot: string; root?: string; harness?: Harness | undefined; pins?: CanonPins | undefined; declaration?: unknown; files?: string[]; only?: string[]; extraFindings?: CheckFinding[];
  tree?: boolean; manifest?: CheckManifest; surface?: string; phase?: string
}

export function checkRepo({ repoRoot, root = skillRoot, harness, pins, declaration, files, only, extraFindings = [], tree = files === undefined, manifest = loadSlotManifest({ root }), phase = 'workspace', surface }: CheckRepoInput): CheckResult {
  if (!['source', 'workspace'].includes(phase)) throw new Error(`unknown HFS inspection phase ${phase}`);
  const why = readWhy(root);
  let repo: CheckRepo;
  try {
    repo = (declaration === undefined ? readRepoDeclaration(manifest, repoRoot) : resolveRepoDeclaration(manifest, declaration));
  } catch (error) {
    if (!(error instanceof HfsSlotsError) || !['HFS_DECLARATION_INVALID', 'HFS_MANIFEST_MAJOR_MISMATCH'].includes(error.code)) throw error;
    const findings = withWhy([{ code: error.code, level: 'error', path: HFS_DECLARATION_FILE, message: error.message.replace(/^[A-Z_]+: /, ''), problems: error.details.problems }], why);
    return { ok: false, repoRoot, manifest: manifest.version, profile: null, apps: [], tracked: 0, findings, counts: summarize(findings) };
  }
  const resolver = createSlotResolver(manifest, repo);
  const tracked = files ?? trackedFiles(repoRoot);
  const scoped = only ? new Set(only) : null;
  const findings: CheckFinding[] = [];
  // `starci app check` leaves to the lint canon the per-path findings that sit on an existing TypeScript file (hfs-path-findings.mjs).
  if (repo.profile === APP_SCOPE) {
    const own = tracked.filter((file) => resolver.sideOf!(file) === null);
    if (surface !== "secrets" && resolver.sides?.be) findings.push(...workspaceCommandFindings(repoRoot, own, manifest.ruleParams.be, only ?? undefined));
    findings.push(...scopeFindings({ repoRoot, root, harness, pins, repo, resolver, files: own, all: tracked, scoped, manifest, phase }));
    for (const side of declaredAppSides(repo)) {
      const prefix = `${side}/`;
      const sideRoot = path.join(repoRoot, side);
      const sideFiles = tracked.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length));
      const sideScoped = scoped ? new Set([...scoped].filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length))) : null;
      if (surface !== 'secrets' && (!scoped || sideScoped?.size || scoped.has('package.json') || scoped.has('hfs.json'))) {
        const rows = collectPackageFacts(sideRoot, sideFiles);
        findings.push(...judgePackages({ root: repoRoot, side, params: manifest.ruleParams.be, rows, editionChecked: true, scope: sideScoped ?? undefined, metadata: only }));
      }
      const sideFindings = scopeFindings({ repoRoot: sideRoot, root, harness, pins, repo: repo.sides![side], resolver: resolver.sides![side], files: sideFiles, scoped: sideScoped, manifest, appSide: true, withDeclaration: false, phase });
      const message = appRelativeMessages(side, sideRoot);
      findings.push(...sideFindings.map((finding) => ({ ...finding, side, path: onSide(side, finding.path), message: message(finding.message as string) })));
    }
  } else {
    findings.push(...scopeFindings({ repoRoot, root, harness, pins, repo, resolver, files: tracked, scoped, manifest, phase }));
  }
  // A managed file that is missing is reported once, by the finding that carries its whole expected text.
  const shown = new Set(extraFindings.filter((finding) => typeof finding['difference'] === 'string').map((finding) => finding.path));
  const judged = findings.filter((finding) => !(finding.code === 'HFS_SLOT_REQUIRED_MISSING' && shown.has(finding.path)));
  findings.splice(0, findings.length, ...judged, ...extraFindings);
  const untrackedSecrets: CheckFinding[] = untrackedSecretFindings({ repoRoot, files: tracked, repo });
  findings.push(...untrackedSecrets);
  if (tree) findings.push(...treeFindings({ repoRoot, resolver, tracked, reportedUntracked: new Set(untrackedSecrets.map((finding) => finding.path as string)) }));

  // The app-root tree check reports machine codes: their why is read with the check's own.
  const finished = withWhy(findings, { ...why, ...readWhy(root, [...new Set(findings.map((f) => f.code).filter((code) => !why[code]))]) }) as CheckFinding[];
  const counts = summarize(finished);
  const apps = repo.profile === APP_SCOPE ? declaredAppSides(repo).flatMap((side) => repo.sides![side].apps.map((app) => ({ ...app, side }))) : repo.apps;
  return { ok: counts.error === 0, repoRoot, manifest: manifest.version, profile: repo.profile, apps, tracked: tracked.length, findings: finished, counts };
}

// ------------------------------------------------------------------------------------------ the whole check

/** The merge-base of HEAD with `base`, else with origin/main, else with main; null when none resolves. */
function mergeBaseOf(repoRoot: string, base: string | undefined): string | null {
  for (const ref of base ? [base] : ['origin/main', 'main']) {
    const sha = mergeBase(repoRoot, 'HEAD', ref); // null: this ref has no merge-base with HEAD; try the next
    if (sha) return sha;
  }
  return null;
}

/** Tracked paths that differ from the merge-base (commits, staged and unstaged edits; deletions are not paths to judge). */
export function changedSince(repoRoot: string, base: string | undefined): { base: string; files: string[] } {
  const sha = mergeBaseOf(repoRoot, base);
  if (!sha) {
    throw new Error(base
      ? `--base ${base} has no merge-base with HEAD; pass a ref this branch descends from`
      : '--fast needs a merge-base with origin/main or main and found none; run `git fetch origin main` or pass --base <ref>');
  }
  const files = gitOutputOf(gitDiff(['--name-only', '--diff-filter=ACMRT', '-z', sha], { dir: repoRoot, maxBuffer: 256 * 1024 * 1024 }), 'git diff').split('\0').filter(Boolean).map(posixPath);
  return { base: sha, files };
}

/** The machine's violations and errors as findings: each keeps the machine's rule id as its code. */
function machineFindings(report: MachineReport): CheckFinding[] {
  const of = (item: MachineItem): CheckFinding => ({ code: item.ruleId, level: 'error', ...(item.path ? { path: item.path } : {}), ...(item.line ? { line: item.line, column: item.column } : {}), source: 'machine', message: ((item.path && item.path + (item.line && ':' + item.line || '') + ': ') || '') + item.message });
  return [...report.errors.map(of), ...report.violations.map(of)];
}

/**
 * The whole `starci app check` of one app: checkRepo() (the root and both sides: slots, pins, size, tree) and then the architecture machine
 * over each side folder (the side as the repository root it judges), its violations and errors merged in as findings with the
 * Vietnamese why of their codes and the side prefixed onto their paths. `fast` judges only what changed since the merge-base (`base`
 * names another ref): the per-path slot and pin checks on the changed paths, the machine on the owners of the changed source files
 * without clones and dead exports, and no file-system tree checks. `extraFindings` are the findings of the emitters that render
 * templates or run the formatter (packages/hfs/managed), judged with checkRepo's own. `machine` is injectable for specs. A missing
 * merge-base under `fast` is an Error, never a silent full pass. `repoRoot` may also be a side folder: that side alone is checked.
 */
export interface CheckRepositoryInput {
  repoRoot: string; root?: string; harness?: Harness | undefined; pins?: CanonPins | undefined; fast?: boolean; base?: string | undefined; extraFindings?: CheckFinding[];
  manifest?: CheckManifest; machine?: MachineFn; wiring?: boolean; coverageFrom?: string | undefined
}

export function checkRepository({ repoRoot, root = skillRoot, harness, pins, fast = false, base, extraFindings = [], manifest = loadSlotManifest({ root }), machine = checkArchitecture, wiring = false, coverageFrom }: CheckRepositoryInput): RepositoryResult {
  const changed = fast ? changedSince(repoRoot, base) : null;
  const slotResult = checkRepo({ repoRoot, root, harness, pins, manifest, extraFindings, surface: 'check', ...(changed ? { only: changed.files, tree: false } : {}) });
  if (slotResult.profile === null) return { ...slotResult, machine: { status: 'skipped', reason: 'hfs.json is not valid' } };
  const repo = readRepoDeclaration(manifest, repoRoot);
  const scopes = repo.profile === APP_SCOPE
    ? declaredAppSides(repo).map((side) => ({ side, repoRoot: path.join(repoRoot, side), prefix: `${side}/` }))
    : [{ side: null, repoRoot, prefix: '' }];
  const runs: MachineRunInfo[] = [];
  const found: CheckFinding[] = [];
  for (const scope of scopes) {
    const run = machineOver({ scope, manifest, machine, changed });
    runs.push(run.info);
    found.push(...run.findings);
  }
  const why = readWhy(root, [...new Set(found.map((f) => f.code))]);
  const findings = [...slotResult.findings, ...withWhy(found, why)] as CheckFinding[];
  const counts = summarize(findings);
  const ran = runs.filter((info) => info.status === 'ran');
  const result: RepositoryResult = {
    ...slotResult,
    ok: counts.error === 0,
    findings,
    counts,
    machine: ran.length
      ? { status: 'ran', files: ran.reduce((sum, info) => sum + (info.files as number), 0), kinds: [...new Set(ran.flatMap((info) => info.kinds ?? []))], sides: runs, ...(changed ? { paths: ran.flatMap((info) => info.paths ?? []), base: changed.base } : {}) }
      : { status: 'skipped', reason: runs.map((info) => info.reason).join('; '), sides: runs, ...(changed ? { base: changed.base } : {}) },
    ...(changed ? { fast: { base: changed.base, changed: changed.files.length } } : {}),
  };
  return withCheckProofs(result, { repoRoot, root, manifest, wiring, coverageFrom });
}

/** Optional CLI proofs run over the whole tracked tree. */
export interface CheckProofsInput { repoRoot: string; root?: string; manifest?: CheckManifest; wiring?: boolean; coverageFrom?: string | undefined }

export function withCheckProofs(result: RepositoryResult, { repoRoot, root = skillRoot, manifest = loadSlotManifest({ root }), wiring = false, coverageFrom }: CheckProofsInput): RepositoryResult {
  if ((!wiring && coverageFrom === undefined) || result.profile === null) return result;
  const repo: CheckRepo = readRepoDeclaration(manifest, repoRoot);
  const context = { repoRoot, repo, manifest, files: trackedFiles(repoRoot) };
  // reason: the wiring and coverage reports are produced by the proof modules; only their findings are read here.
  const reports: { wiring?: { findings: CheckFinding[] }; coverage?: { findings: CheckFinding[] } } = {};
  if (wiring) reports.wiring = appWiring(context);
  if (coverageFrom !== undefined) reports.coverage = coverageFromReport({ ...context, coverageFrom });
  const proofFindings = Object.values(reports).flatMap((report) => report.findings);
  const why = readWhy(root, [...new Set(proofFindings.map((finding) => finding.code))]);
  // The explicit whole-tree wiring proof supersedes the ordinary finder's scoped result.
  const previous = result.findings.filter((finding) => !wiring || ![BOOT_PROOF_CODE, BOOT_PROOF_TIMEOUT, DI_RING_CODE].includes(finding.code));
  const findings = [...previous, ...withWhy(proofFindings, why)] as CheckFinding[];
  const counts = summarize(findings);
  return { ...result, ...reports, findings, counts, ok: counts.error === 0 };
}

/** The architecture machine over one scope (a side folder): `{ info, findings }`, finding paths app-relative. */
/** How one scope's architecture run went. */
interface MachineRunInfo { side: string | null; status: string; reason?: string; files?: number; kinds?: string[]; paths?: string[] }
interface MachineScope { side: string | null; repoRoot: string; prefix: string }

function machineOver({ scope, manifest, machine, changed }: { scope: MachineScope; manifest: CheckManifest; machine: MachineFn; changed: { base: string; files: string[] } | null }): { info: MachineRunInfo; findings: CheckFinding[] } {
  const { side, prefix } = scope;
  const label = side ?? 'repository';
  let paths: string[] | undefined;
  if (changed) {
    const resolver = createSlotResolver(manifest, readRepoDeclaration(manifest, scope.repoRoot));
    const mine = changed.files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
    paths = [...new Set(mine.filter((f) => SOURCE_EXT.test(f) || resolver.ownerOf(f)).map((f) => resolver.ownerOf(f)?.root ?? f))].sort(byCodeUnit);
    if (!paths.length) return { info: { side, status: 'skipped', reason: `no changed source file in ${label}` }, findings: [] };
  }
  let report: MachineReport;
  try {
    report = machine({ repositoryRoot: scope.repoRoot, base: changed?.base, surface: 'check', ...(changed ? { paths, fast: true } : {}) });
  } catch (error) {
    report = { ok: false, files: 0, kinds: [], violations: [], errors: [{ ruleId: 'ARCH_EXECUTION_UNAVAILABLE', message: String((error as { message?: unknown } | null | undefined)?.message ?? error) }] };
  }
  const message = side ? appRelativeMessages(side, scope.repoRoot) : null;
  const findings = machineFindings(report).map((finding) => (side ? { ...finding, side, message: (message as (text: string) => string)(finding.message as string), ...(finding.path ? { path: onSide(side, finding.path) } : {}) } : finding));
  return { info: { side, status: 'ran', files: report.files, kinds: report.kinds, ...(paths ? { paths: paths.map((p) => `${prefix}${p}`) } : {}) }, findings };
}
// --------------------------------------------------------------------------------------------------- explain

const TEST_KIND: Record<string, string> = {
  'unit-beside': 'a <name>.service.spec.ts beside each <name>.service.ts in this slot (only services are unit-tested; a webhook or realtime door has its own spec beside it)',
  e2e: 'an integration, e2e or contract spec covering the flow; no unit spec is required',
  none: 'no test is required for files in this slot',
};

/** What owns `input` and what that means: slot, tier, allowed imports, required tests, required files. */
export function explainPath({ repoRoot, input, root = skillRoot, declaration, manifest = loadSlotManifest({ root }) }: { repoRoot: string; input: string; root?: string; declaration?: unknown; manifest?: CheckManifest }): Record<string, unknown> {
  const repo = (declaration === undefined ? readRepoDeclaration(manifest, repoRoot) : resolveRepoDeclaration(manifest, declaration));
  const resolver = createSlotResolver(manifest, repo);
  const why = readWhy(root);
  const c = resolver.classifyPath(input);
  const workFolder = legacyWorkFolderOf(c.path), workFinding = workFolder === null ? null : legacyWorkFinding(workFolder);
  if (workFinding) {
    const entry = why[workFinding.code] as Why;
    return { ...c, ...workFinding, status: 'forbidden', titleVi: entry.titleVi, whyVi: entry.whyVi };
  }
  if (c.status === 'no-slot') {
    return { path: c.path, status: 'no-slot', code: 'HFS_SLOT_UNDECLARED', nearest: c.nearest, titleVi: (why.HFS_SLOT_UNDECLARED as Why).titleVi, whyVi: (why.HFS_SLOT_UNDECLARED as Why).whyVi };
  }
  if (c.status === 'ambiguous') return { path: c.path, status: 'ambiguous', code: 'HFS_SLOT_AMBIGUOUS', candidates: c.candidates, titleVi: (why.HFS_SLOT_AMBIGUOUS as Why).titleVi, whyVi: (why.HFS_SLOT_AMBIGUOUS as Why).whyVi };
  const slot = resolver.slot(c.slot) as CheckSlot;
  const tier = resolver.tierOf(c.path);
  const owner = resolver.ownerOf(c.path);
  // A path of a side imports by its side's direction matrix; the app root has none of its own.
  const scope = c.side ? resolver.sides![c.side as Side] : resolver;
  const mayImport = tier && tier !== 'none' ? scope.allowedImports(tier) : null;
  return {
    path: c.path,
    status: c.status,
    slot: slot.id,
    pattern: slot.path,
    presence: slot.presence,
    tracking: slot.tracked,
    tier: tier ?? 'none',
    owner: owner ? { slot: owner.slot, root: owner.root } : null,
    allowedImports: mayImport,
    importRule: mayImport ? manifest.crossOwner : (tier === 'none' && 'the slot takes no part in import checks' || null),
    tests: slot.tests,
    testsMeaning: TEST_KIND[slot.tests],
    requiredFiles: resolver.requiredFiles(c.path),
    ...(slot.goesTo ? { goesTo: slot.goesTo } : {}),
    ...(slot.rules ? { rules: slot.rules } : {}),
    ...(c.status === 'forbidden' ? { code: 'HFS_FORBIDDEN_PRESENT', titleVi: (why.HFS_FORBIDDEN_PRESENT as Why).titleVi, whyVi: (why.HFS_FORBIDDEN_PRESENT as Why).whyVi } : {}),
    ...(c.status === 'not-enabled' ? { code: 'HFS_SLOT_NOT_ENABLED', titleVi: (why.HFS_SLOT_NOT_ENABLED as Why).titleVi, whyVi: (why.HFS_SLOT_NOT_ENABLED as Why).whyVi } : {}),
  };
}
