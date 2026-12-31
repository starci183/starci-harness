import path from 'node:path';
import type { ArchitectureConfig, OwnerRecord, TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { ArchitectureError } from './typescript.mjs';
import type { TypeContext } from './type-context.mjs';
import { canonical, loadArchitectureConfig, withCanonicalPaths } from './config.mjs';
import { sameOrUnder } from '../../lib/path-key.mjs';
import { buildTypeScriptContext, relativePath } from './typescript.mjs';
import { withTypeScriptProgramRun } from '../typescript-programs.mjs';
import { rulePulse } from '../rule-memo.mjs';
import { checkBackend } from './backend.mjs';
import { checkBackendContracts, PUBLIC_CONTRACT_RULE_ID, READONLY_BOUNDARY_RULE_ID } from './contracts.mjs';
import { checkFrontend } from './frontend.mjs';
import { checkOwners } from './owners.mjs';
import { checkModuleRegistration, REGISTRATION_RULE_IDS } from './registration.mjs';
import { checkFrontendDataLifecycle, SWR_DATA_RULE_IDS } from './next-data.mjs';
import { checkBackendSourceShape, SOURCE_LAYOUT_RULE_ID, SOURCE_NAME_RULE_ID } from './source-names.mjs';
import { checkHfs, checkHfsWithoutConfig, HFS_RULE_IDS } from './hfs.mjs';
import { buildHfsGraph } from './hfs-graph.mjs';
import { checkTiers, TIER_RULE_IDS } from './tiers.mjs';
import { checkReachability, REACHABILITY_RULE_IDS } from './reachability.mjs';
import { checkDeadExports, DEAD_EXPORT_RULE_IDS } from './dead-exports.mjs';
import { checkRequiredFiles, REQUIRED_FILE_RULE_IDS, withTreeCache } from './required-files.mjs';
import { checkClones, CLONE_RULE_IDS } from './clones.mjs';
import { checkSymbols, SYMBOL_RULE_IDS } from './symbols.mjs';
import { checkConnectionMap, CONNECTION_RULE_IDS } from './connection-map.mjs';
import { checkSqlOwner, SQL_OWNER_RULE_IDS } from './sql-owner.mjs';
import { checkRegisterOnce, REGISTER_ONCE_RULE_IDS } from './register-once.mjs';
import { checkErrorMasked, ERROR_MASKED_RULE_IDS } from './error-masked.mjs';
import { checkDefaultDeny, DEFAULT_DENY_RULE_IDS } from './default-deny.mjs';
import { checkEntrypoints, ENTRYPOINT_RULE_IDS } from './entrypoint.mjs';
import { checkErrorCodes, ERROR_CODE_RULE_IDS } from './error-codes.mjs';
import { checkConfigUnread, CONFIG_UNREAD_RULE_IDS } from './config-unread.mjs';
import { checkFeatureShape, FEATURE_SHAPE_RULE_IDS } from './feature-shape.mjs';
import { checkTestWorldFiles, TEST_WORLD_FILES_RULE_IDS } from './test-world-files.mjs';
import { checkUnitSpecProviders, UNIT_SPEC_PROVIDERS_RULE_IDS } from './unit-spec-providers.mjs';
import { checkInjectionTokenExported, INJECTION_TOKEN_EXPORTED_RULE_IDS } from './injection-token-exported.mjs';
import { checkContractFixtureGuard, CONTRACT_FIXTURE_GUARD_RULE_IDS } from './contract-fixture-guard.mjs';
import { checkSchemaOwner, SCHEMA_OWNER_RULE_IDS } from './schema-owner.mjs';
import { checkSqlReturning, SQL_RETURNING_RULE_IDS } from './sql-returning.mjs';
import { checkContextOwner, CONTEXT_OWNER_RULE_IDS } from './context-owner.mjs';
import { checkContextCoupling, CONTEXT_COUPLING_RULE_IDS } from './context-coupling.mjs';
import { checkContextTransaction, CONTEXT_TRANSACTION_RULE_IDS } from './context-transaction.mjs';
import { checkContextPlatformTables, CONTEXT_PLATFORM_TABLES_RULE_IDS } from './context-platform-tables.mjs';
import { checkModulePerTransport, MODULE_PER_TRANSPORT_RULE_IDS } from './module-per-transport.mjs';
import { checkBackgroundUnowned, BACKGROUND_UNOWNED_RULE_IDS } from './background-unowned.mjs';
import { checkTransportOwner, TRANSPORT_OWNER_RULE_IDS } from './transport-owner.mjs';
import { checkRouteFilesThin, ROUTE_FILES_THIN_RULE_IDS } from './route-files-thin.mjs';
import { checkHooksAreHooks, HOOKS_ARE_HOOKS_RULE_IDS } from './hooks-are-hooks.mjs';
import { checkRenderPropAcrossServer, RENDER_PROP_ACROSS_SERVER_RULE_IDS } from './render-prop-across-server.mjs';
import { checkSurfaceNesting, SURFACE_NESTING_RULE_IDS } from './surface-nesting.mjs';
import { checkClientReachesServer, CLIENT_REACHES_SERVER_RULE_IDS } from './client-reaches-server.mjs';
import { checkServerSafeEntry, SERVER_SAFE_ENTRY_RULE_IDS } from './server-safe-entry.mjs';
import { checkCrossAppDuplicate, CROSS_APP_DUPLICATE_RULE_IDS } from './cross-app-duplicate.mjs';
import { checkPackageShape, PACKAGE_SHAPE_RULE_IDS } from './package-shape.mjs';
import { COMPONENT_TIER_RULE_IDS, checkGrammarTiers } from './component-tiers.mjs';
import { checkFeSlotAllows, FE_SLOT_ALLOWS_RULE_IDS } from './fe-slot-allows.mjs';
import { checkI18nKeys, I18N_KEYS_RULE_IDS } from './i18n-keys.mjs';
import { checkDocLanguage, DOC_LANGUAGE_RULE_IDS } from './doc-language.mjs';
import { checkBackendIdentity, IDENTITY_RULE_IDS } from './identity.mjs';
import { checkServerActions, SERVER_ACTION_RULE_IDS } from './server-action.mjs';
import { checkHealthSignals, HEALTH_SIGNALS_RULE_IDS } from './health-signals.mjs';
import { checkJobNextDeclared, checkJobProgress, JOB_NEXT_DECLARED_RULE_IDS, JOB_PROGRESS_RULE_IDS } from './job-declarations.mjs';
import { checkJobShape, JOB_SHAPE_RULE_IDS } from './job-shape.mjs';
import { checkWebhookScope, checkWebhookShape, WEBHOOK_SCOPE_RULE_IDS, WEBHOOK_SHAPE_RULE_IDS } from './webhook-doors.mjs';
import { checkRestDoorReason, checkRestRouteDeclared, REST_DOOR_RULE_IDS, REST_ROUTE_RULE_IDS } from './rest-doors.mjs';
import { checkModuleDefinition, MODULE_DEFINITION_RULE_IDS } from './module-definition.mjs';
import { checkThirdPartyOwner, THIRD_PARTY_OWNER_RULE_IDS } from './third-party-owner.mjs';
import { checkUnitTestColocated, UNIT_TEST_COLOCATED_RULE_IDS } from './unit-test-colocated.mjs';
import { checkFeSurfaceFolder, checkFeHelperFolder, checkFeTierSide, checkFeRouteTree, checkFeFolderExport, checkFeTierMarker, checkFeRouteSlotName, checkFeShapeImport, FE_FILE_MOLD_RULE_IDS } from './fe-file-mold.mjs';
import { checkFeClientMark, checkFeClientImport, checkFeServerMark, checkFeWebStorage, FE_CLIENT_MARK_RULE_IDS, FE_CLIENT_IMPORT_RULE_IDS, FE_SERVER_MARK_RULE_IDS, FE_WEB_STORAGE_RULE_IDS } from './fe-boundary-mold.mjs';
import { checkFeStackImport, checkFeSecondI18nStack, checkFeI18nModule, checkFeNavigation, checkFeFontOwner, checkFePageMetadata, FE_STACK_IMPORT_RULE_IDS, FE_I18N_STACK_RULE_IDS, FE_NAVIGATION_RULE_IDS, FE_FONT_OWNER_RULE_IDS, FE_PAGE_METADATA_RULE_IDS } from './fe-owner-mold.mjs';
import { checkFeEnvOwner, FE_ENV_OWNER_RULE_IDS } from './fe-env-mold.mjs';
import { checkFeWireOwner, FE_WIRE_OWNER_RULE_IDS } from './fe-transport-mold.mjs';
import { checkFeClassNamesFile, checkFeBaseImportPair, FE_COMPONENT_MOLD_RULE_IDS } from './fe-component-mold.mjs';
import { checkFeHooksMold, FE_HOOKS_MOLD_RULE_IDS } from './fe-hooks-mold.mjs';
import { checkFeSwrOwner, FE_SWR_OWNER_RULE_IDS } from './fe-swr-mold.mjs';
import { CORE_MOLD_MACHINE } from './mold-core-checks.mjs';
import { checkDoorImports, DOOR_IMPORTS_RULE_IDS } from './mold-door-imports.mjs';
import { checkDoorClasses, DOOR_CLASSES_RULE_IDS } from './mold-door-classes.mjs';
import { checkDoorOwners, DOOR_OWNERS_RULE_IDS } from './mold-door-owners.mjs';
import { checkDoorOwnership, DOOR_OWNERSHIP_RULE_IDS } from './mold-door-ownership.mjs';
import { LINT_CODES, onLintSurface } from './surface.mjs';
import { byCodeUnit } from '../../lib/list.mjs';

export { REGISTRATION_RULE_IDS, SWR_DATA_RULE_IDS };

/** What a check reports about how much of the program it could judge. */
export interface Coverage {
  [detail: string]: unknown;
  status: string;
}

/** The finding lists every machine check returns. */
interface MachineResult {
  violations: ReportedViolation[];
  coverage: Coverage;
}

/** One check of the backend or frontend machine: it reads the shared input and reports findings and coverage. */
type MachineCheck = (input: CheckInput) => MachineResult;

/** A machine check with the rule ids it makes truthful. */
type MachineEntry = [MachineCheck, readonly string[]];

/** Which findings a run reports: every one, the ones an editor shows on a line, or the rest. */
export type Surface = 'all' | 'lint' | 'check';

/** The options of `checkArchitecture`. */
export interface ArchitectureCheckOptions {
  repositoryRoot?: string | undefined;
  injectedTypeScript?: TypeScriptApi | null | undefined;
  paths?: string[] | undefined;
  base?: string | undefined;
  fast?: boolean | undefined;
  hfs?: ArchitectureConfig['hfs'] | undefined;
  surface?: Surface | undefined;
}

/** The coverage of the contract checks. */
interface ContractCoverage {
  publicContracts?: Coverage;
  readonlyBoundaries?: Coverage;
}

/** The coverage of the backend source-shape check. */
interface SourceShapeCoverage {
  status?: string;
  layout?: { status: string };
  naming?: { status: string };
}

/** A finding as the machine accumulates it: a check's violation (a check may leave its path null) with the check that found it. */
interface ReportedViolation {
  ruleId: string;
  message: string;
  path?: string | null | undefined;
  line?: number | undefined;
  column?: number | undefined;
  check?: string | undefined;
}

/** The coverage of every basis the machine judges, and the rule ids it can call checked. */
interface ArchitectureCoverage {
  sourceFiles: string[];
  hfs: Coverage;
  configUnread: Coverage;
  backendContractTypeForm: ContractCoverage;
  backendSourceShape: SourceShapeCoverage;
  frontendDataLifecycle: Coverage;
  moduleRegistration: Coverage;
  hfsMachine: HfsChecks;
  ownerPublicApi: Coverage;
  grammarContract: Coverage;
  checkedRuleIds?: string[];
}

/** The coverage of each check of the HFS machine, null for one that did not run. */
type HfsChecks = Record<string, Coverage | null>;

/** What the HFS declaration check reports. */
interface HfsResult {
  violations: ArchitectureViolation[];
  coverage: Coverage;
}

/** A finding the machine reports: a violation, or a context error that is an obligation of the lint surface. */
export type Finding = ReportedViolation | ArchitectureError;

/** What `scopeFindings` reads. */
interface ScopeInput {
  config: ArchitectureConfig;
  context: TypeContext;
  violations: ReportedViolation[];
  paths: string[];
  surface: Surface;
}

/** An error that may carry a message (what a catch clause receives). */
interface CaughtError {
  message?: unknown;
}

/** What `checkArchitecture` returns. */
export interface ArchitectureCheckResult {
  schema: string;
  ok: boolean;
  repository: string;
  kinds: string[];
  files: number;
  compiler: { version: string; resolved: string; projects: string[] } | null;
  coverage: ArchitectureCoverage | { hfs: Coverage };
  violations: Finding[];
  errors: ArchitectureError[];
  limitations: string[];
}

const LIMITATIONS: string[] = [
  'This is a static TypeScript dependency and source-shape check; it does not prove runtime dependency-injection bindings, global/provider scope, state lifetime, server/client behavior, feature-versus-capability ownership, route behavior, or business correctness.',
  'Dependencies hidden behind constructed aliases, reflection, or calls other than direct import()/require() syntax require separate review.',
  'Protocol surfaces selected through reflection, nonliteral computed properties, or aliases constructed beyond static import/re-export bindings require separate review.',
  'Backend source-shape rules classify only resolved roots, declarations, framework symbols, and static decorator arguments; cohesive capability, error, persistence, and migration ownership still require design and runtime evidence.',
  'Backend contract rules prove selected declaration and readonly field forms only; they do not prove runtime validation, serialization compatibility, provider scope, token identity, or dependency behavior.',
  'Frontend SWR lifecycle rules prove declared key bindings and installed SWR identity only; domain identity completeness, stale-result behavior and mutation effects require target behavior evidence.',
];

/**
 * The molds: the entries that judge a file by where it sits and what it declares. The whole machine runs them over every file,
 * a selected run (`check files --gate hfs`) over the named files only, so a mold is entered here and in no second list.
 */
export const BACKEND_MOLDS: Record<string, MachineEntry> = {
  healthSignals: [checkHealthSignals, HEALTH_SIGNALS_RULE_IDS],
  jobNextDeclared: [checkJobNextDeclared, JOB_NEXT_DECLARED_RULE_IDS],
  jobProgress: [checkJobProgress, JOB_PROGRESS_RULE_IDS],
  jobShape: [checkJobShape, JOB_SHAPE_RULE_IDS],
  moduleDefinition: [checkModuleDefinition, MODULE_DEFINITION_RULE_IDS],
  thirdPartyOwner: [checkThirdPartyOwner, THIRD_PARTY_OWNER_RULE_IDS],
  unitTestColocated: [checkUnitTestColocated, UNIT_TEST_COLOCATED_RULE_IDS],
  webhookScope: [checkWebhookScope, WEBHOOK_SCOPE_RULE_IDS],
  webhookShape: [checkWebhookShape, WEBHOOK_SHAPE_RULE_IDS],
  restDoorReason: [checkRestDoorReason, REST_DOOR_RULE_IDS],
  restRouteDeclared: [checkRestRouteDeclared, REST_ROUTE_RULE_IDS],
  // The molds that moved here from the back-end canon (mold-core-checks.mts), one check per canon rule.
  ...CORE_MOLD_MACHINE,
  // the door, event, error and test molds (mold-door-*.mts)
  doorImports: [checkDoorImports, DOOR_IMPORTS_RULE_IDS],
  doorClasses: [checkDoorClasses, DOOR_CLASSES_RULE_IDS],
  doorOwners: [checkDoorOwners, DOOR_OWNERS_RULE_IDS],
  doorOwnership: [checkDoorOwnership, DOOR_OWNERSHIP_RULE_IDS],
};
export const FRONTEND_MOLDS: Record<string, MachineEntry> = {
  feSurfaceFolder: [checkFeSurfaceFolder, FE_FILE_MOLD_RULE_IDS],
  feHelperFolder: [checkFeHelperFolder, FE_FILE_MOLD_RULE_IDS],
  feTierSide: [checkFeTierSide, FE_FILE_MOLD_RULE_IDS],
  feRouteTree: [checkFeRouteTree, FE_FILE_MOLD_RULE_IDS],
  feFolderExport: [checkFeFolderExport, FE_FILE_MOLD_RULE_IDS],
  feTierMarker: [checkFeTierMarker, FE_FILE_MOLD_RULE_IDS],
  feRouteSlotName: [checkFeRouteSlotName, FE_FILE_MOLD_RULE_IDS],
  feShapeImport: [checkFeShapeImport, FE_FILE_MOLD_RULE_IDS],
  feClientMark: [checkFeClientMark, FE_CLIENT_MARK_RULE_IDS],
  feClientImport: [checkFeClientImport, FE_CLIENT_IMPORT_RULE_IDS],
  feServerMark: [checkFeServerMark, FE_SERVER_MARK_RULE_IDS],
  feWebStorage: [checkFeWebStorage, FE_WEB_STORAGE_RULE_IDS],
  feStackImport: [checkFeStackImport, FE_STACK_IMPORT_RULE_IDS],
  feSecondI18nStack: [checkFeSecondI18nStack, FE_I18N_STACK_RULE_IDS],
  feI18nModule: [checkFeI18nModule, FE_I18N_STACK_RULE_IDS],
  feNavigation: [checkFeNavigation, FE_NAVIGATION_RULE_IDS],
  feFontOwner: [checkFeFontOwner, FE_FONT_OWNER_RULE_IDS],
  fePageMetadata: [checkFePageMetadata, FE_PAGE_METADATA_RULE_IDS],
  feEnvOwner: [checkFeEnvOwner, FE_ENV_OWNER_RULE_IDS],
  feWireOwner: [checkFeWireOwner, FE_WIRE_OWNER_RULE_IDS],
  feClassNamesFile: [checkFeClassNamesFile, FE_COMPONENT_MOLD_RULE_IDS],
  feBaseImportPair: [checkFeBaseImportPair, FE_COMPONENT_MOLD_RULE_IDS],
  feHooksMold: [checkFeHooksMold, FE_HOOKS_MOLD_RULE_IDS],
  feSwrOwner: [checkFeSwrOwner, FE_SWR_OWNER_RULE_IDS],
  serverActions: [checkServerActions, SERVER_ACTION_RULE_IDS],
};

// The backend composition and data machine (`be-feature-shape`, `be-app-composition-only`, `be-entrypoint-only-in-apps`, `be-schema-owner`, `be-error-home`, `be-error-masked`, `be-default-deny`, `be-module-shape`, `be-background-unowned`, `be-test-topology`, `be-spec-quality`, `be-connection-duplicate`, `be-raw-inject`, `be-sql-table-owner`): name -> [check, the rule ids it makes truthful].
const BACKEND_MACHINE: Record<string, MachineEntry> = {
  connectionMap: [checkConnectionMap, CONNECTION_RULE_IDS],
  sqlOwner: [checkSqlOwner, SQL_OWNER_RULE_IDS],
  registerOnce: [checkRegisterOnce, REGISTER_ONCE_RULE_IDS],
  errorMasked: [checkErrorMasked, ERROR_MASKED_RULE_IDS],
  defaultDeny: [checkDefaultDeny, DEFAULT_DENY_RULE_IDS],
  entrypoints: [checkEntrypoints, ENTRYPOINT_RULE_IDS],
  errorCodes: [checkErrorCodes, ERROR_CODE_RULE_IDS],
  featureShape: [checkFeatureShape, FEATURE_SHAPE_RULE_IDS],
  unitSpecProviders: [checkUnitSpecProviders, UNIT_SPEC_PROVIDERS_RULE_IDS],
  injectionTokenExported: [checkInjectionTokenExported, INJECTION_TOKEN_EXPORTED_RULE_IDS],
  schemaOwner: [checkSchemaOwner, SCHEMA_OWNER_RULE_IDS],
  sqlReturning: [checkSqlReturning, SQL_RETURNING_RULE_IDS],
  contextOwner: [checkContextOwner, CONTEXT_OWNER_RULE_IDS],
  contextCoupling: [checkContextCoupling, CONTEXT_COUPLING_RULE_IDS],
  contextTransaction: [checkContextTransaction, CONTEXT_TRANSACTION_RULE_IDS],
  contextPlatformTables: [checkContextPlatformTables, CONTEXT_PLATFORM_TABLES_RULE_IDS],
  modulePerTransport: [checkModulePerTransport, MODULE_PER_TRANSPORT_RULE_IDS],
  backgroundUnowned: [checkBackgroundUnowned, BACKGROUND_UNOWNED_RULE_IDS],
  testWorldFiles: [checkTestWorldFiles, TEST_WORLD_FILES_RULE_IDS],
  contractFixtureGuard: [checkContractFixtureGuard, CONTRACT_FIXTURE_GUARD_RULE_IDS],
  identity: [checkBackendIdentity, IDENTITY_RULE_IDS],
  ...BACKEND_MOLDS,
};

// The frontend repository machine (`duplicate-code`, `fe-transport-owner`, `fe-route-files-thin`, `fe-client-boundary`, `fe-hooks-are-hooks`, `fe-package-shape`, `fe-slot-file-role`, `fe-i18n-keys`): same shape, run for a front-end repository only.
const FRONTEND_MACHINE: Record<string, MachineEntry> = {
  ...FRONTEND_MOLDS,
  transportOwner: [checkTransportOwner, TRANSPORT_OWNER_RULE_IDS],
  routeFilesThin: [checkRouteFilesThin, ROUTE_FILES_THIN_RULE_IDS],
  hooksAreHooks: [checkHooksAreHooks, HOOKS_ARE_HOOKS_RULE_IDS],
  packageShape: [checkPackageShape, PACKAGE_SHAPE_RULE_IDS],
  clientReachesServer: [checkClientReachesServer, CLIENT_REACHES_SERVER_RULE_IDS],
  serverSafeEntry: [checkServerSafeEntry, SERVER_SAFE_ENTRY_RULE_IDS],
  surfaceNesting: [checkSurfaceNesting, SURFACE_NESTING_RULE_IDS],
  renderPropAcrossServer: [checkRenderPropAcrossServer, RENDER_PROP_ACROSS_SERVER_RULE_IDS],
  crossAppDuplicate: [checkCrossAppDuplicate, CROSS_APP_DUPLICATE_RULE_IDS],
  feSlotAllows: [checkFeSlotAllows, FE_SLOT_ALLOWS_RULE_IDS],
  i18nKeys: [checkI18nKeys, I18N_KEYS_RULE_IDS],
  grammarTiers: [checkGrammarTiers, COMPONENT_TIER_RULE_IDS],
};

/** Errors the machine reports when a program cannot be built or an edge cannot be proven: it cannot judge, so it refuses. */
const COMMON_REFUSAL_RULE_IDS = [
  'ARCH_DYNAMIC_DEPENDENCY_UNPROVEN',
  'ARCH_INTERNAL_IMPORT_OUTSIDE',
  'ARCH_INTERNAL_IMPORT_UNRESOLVED',
  'ARCH_NO_SOURCE',
  'ARCH_SYNTAX_INVALID',
  'ARCH_TSCONFIG_INVALID',
  'ARCH_TSCONFIG_MISSING',
  'ARCH_TSCONFIG_REFERENCE_OUTSIDE',
];
const COMMON_RULE_IDS = [
  ...COMMON_REFUSAL_RULE_IDS,
  'ARCH_PACKAGE_EXPORT_BYPASS',
  'ARCH_PACKAGE_IMPORTS_APP',
];
const BACKEND_RULE_IDS = [
  'BE_APP_BUSINESS_ROLE',
  'BE_APP_COMPOSITION_ONLY',
  'BE_APPLICATION_IMPORTS_TRANSPORT',
  'BE_APPLICATION_TRANSPORT_FRAMEWORK',
];
const FRONTEND_RULE_IDS = [
  'FE_BLOCK_PRODUCT_HOOK_DEFINITION',
  'FE_COMPONENT_WORLD_OWNERSHIP',
  'FE_COMPONENT_DEEP_HOOK_IMPORT',
  'FE_CONNECTED_BLOCK_RENDER_PAIR',
  'FE_CUSTOM_HOOK_LOCATION',
  'FE_PURE_REACHES_DATA',
  'FE_PURE_WORLD_HOOK',
  'FE_PURE_WORLD_IMPORT',
  'FE_ROUTE_CLIENT_BOUNDARY',
  'FE_ROUTE_CLIENT_HOOK',
  'FE_ROUTE_DEFAULT_EXPORT',
  'FE_ROUTE_DRAWING_DECISION',
  'FE_ROUTE_ONE_PAGE',
  'FE_SOURCE_LAYOUT_INVALID',
  'FE_WORLD_OWNER_RENDER_BOUNDARY',
];
const OWNER_RULE_IDS = ['ARCH_OWNER_EXPORT_BYPASS', 'ARCH_OWNER_EXPORT_STAR'];
const GRAMMAR_RULE_IDS = ['ARCH_GRAMMAR_CONTRACT_INVALID', 'ARCH_GRAMMAR_EXPORT_BYPASS'];

/**
 * Every code the machine reports as an error because it cannot judge (a check that cannot run is an error, never a pass).
 * These are infrastructure refusals, not obligations, so no rule of packages/hfs/catalog/rule owns them.
 */
export const ERROR_RULE_IDS = Object.freeze([
  'ARCH_COMPILER_FAILURE', 'ARCH_CONFIG_INVALID', 'ARCH_EXECUTION_UNAVAILABLE', 'ARCH_KNOWLEDGE_UNAVAILABLE', 'ARCH_TYPESCRIPT_INVALID', 'ARCH_TYPESCRIPT_MISSING',
  ...COMMON_REFUSAL_RULE_IDS,
]);

const machineIds = (): string[] => [
  ...TIER_RULE_IDS, ...REACHABILITY_RULE_IDS, ...DEAD_EXPORT_RULE_IDS, ...REQUIRED_FILE_RULE_IDS, ...CLONE_RULE_IDS, ...SYMBOL_RULE_IDS,
  ...Object.values(BACKEND_MACHINE).flatMap(([, ids]) => ids), ...Object.values(FRONTEND_MACHINE).flatMap(([, ids]) => ids),
];
/**
 * The rules only the HFS machine emits: the tier, reachability, dead-export, required-file, clone and symbol checks and the
 * backend composition and data machine and frontend repository machine. A spec about another rule judges its own
 * report without these (they have their own specs); every one of them is in ARCHITECTURE_RULE_IDS.
 */
export const HFS_MACHINE_RULE_IDS = Object.freeze((() => {
  const ordinary = new Set([...COMMON_RULE_IDS, ...BACKEND_RULE_IDS, ...FRONTEND_RULE_IDS, ...OWNER_RULE_IDS, ...GRAMMAR_RULE_IDS, ...REGISTRATION_RULE_IDS,
    ...SWR_DATA_RULE_IDS, SOURCE_LAYOUT_RULE_ID, SOURCE_NAME_RULE_ID, PUBLIC_CONTRACT_RULE_ID, READONLY_BOUNDARY_RULE_ID]);
  return [...new Set(machineIds().filter((id) => !ordinary.has(id)))].sort(byCodeUnit);
})());

/** Every code the machine can emit, derived from the rule id lists of its checks (`starci app check` ships exactly these why entries). */
export const ARCHITECTURE_RULE_IDS = Object.freeze([...new Set([
  ...COMMON_RULE_IDS, ...BACKEND_RULE_IDS, ...FRONTEND_RULE_IDS, ...HFS_RULE_IDS, ...TIER_RULE_IDS, ...REACHABILITY_RULE_IDS,
  ...DEAD_EXPORT_RULE_IDS, ...DOC_LANGUAGE_RULE_IDS, ...REQUIRED_FILE_RULE_IDS, ...CLONE_RULE_IDS, ...OWNER_RULE_IDS, ...GRAMMAR_RULE_IDS,
  ...REGISTRATION_RULE_IDS, ...SWR_DATA_RULE_IDS, ...SYMBOL_RULE_IDS, SOURCE_LAYOUT_RULE_ID, SOURCE_NAME_RULE_ID, PUBLIC_CONTRACT_RULE_ID,
  READONLY_BOUNDARY_RULE_ID, ...ERROR_RULE_IDS, ...CONFIG_UNREAD_RULE_IDS, ...Object.values(BACKEND_MACHINE).flatMap(([, ids]) => ids), ...Object.values(FRONTEND_MACHINE).flatMap(([, ids]) => ids),
])].sort(byCodeUnit));

function stable<T extends { ruleId: string; path?: string | null | undefined; line?: number | undefined; column?: number | undefined }>(items: T[]): T[] {
  return items.sort((a, b) => `${a.path ?? ''}:${a.line ?? 0}:${a.column ?? 0}:${a.ruleId}`.localeCompare(`${b.path ?? ''}:${b.line ?? 0}:${b.column ?? 0}:${b.ruleId}`));
}

const ownerPublicApiOf = (owners: OwnerRecord[], missingEntries: OwnerRecord[]): Coverage => {
  if (!owners.length) return { status: 'unavailable', reason: 'no slot owner instance with an entry file exists in the repository' };
  if (missingEntries.length) return { status: 'unavailable', reason: 'one or more declared owner entries are outside the checked production TypeScript or JavaScript program',
    missingEntries: missingEntries.map(owner => owner.entry).sort(byCodeUnit) };
  return { status: 'checked', declarations: owners.length };
};

const grammarContractOf = (config: ArchitectureConfig): Coverage => {
  if (!config.kinds.includes('frontend')) return { status: 'not-applicable' };
  if (config.frontend.grammar) return { status: 'checked', package: config.frontend.grammar.package };
  return { status: 'unavailable', reason: 'no app has a src/app/globals.css to judge against the Grammar style entry' };
};

function invalidConfigurationResult(repositoryRoot: string | undefined, error: CaughtError): ArchitectureCheckResult {
  const hfs: HfsResult = repositoryRoot === undefined ? { violations: [], coverage: { status: 'unavailable', reason: 'repository root is unavailable' } } : checkHfsWithoutConfig(repositoryRoot);
  return { schema: 'starci/architecture-check', ok: false, repository: String(repositoryRoot ?? ''), kinds: [], files: 0,
    compiler: null, violations: stable(hfs.violations), coverage: { hfs: hfs.coverage },
    errors: [{ ruleId: /^(HFS_[A-Z_]+):/.exec(String(error.message))?.[1] ?? 'ARCH_CONFIG_INVALID', message: String(error.message ?? error).replace(/^HFS_[A-Z_]+:\s*/, '') }], limitations: LIMITATIONS };
}

function compilerFailureResult(config: ArchitectureConfig, hfs: HfsResult, error: CaughtError): ArchitectureCheckResult {
  const message = String(error.message ?? error);
  const match = /^(ARCH_[A-Z_]+):\s*/.exec(message);
  return { schema: 'starci/architecture-check', ok: false, repository: config.root, kinds: config.kinds, files: 0,
    compiler: null, violations: hfs.violations, coverage: { hfs: hfs.coverage },
    errors: [{ ruleId: match?.[1] ?? 'ARCH_COMPILER_FAILURE', message: message.replace(/^(ARCH_[A-Z_]+):\s*/, '') }], limitations: LIMITATIONS };
}

function runBackendChecks(config: ArchitectureConfig, context: TypeContext, paths: string[], injectedTypeScript: TypeScriptApi | null | undefined, violations: ReportedViolation[]) {
  violations.push(...checkBackend(config, context));
  // A slice may omit every app root. Registration ownership needs the complete
  // composition graph even when the caller asks for findings in only one path.
  const registrationContext = paths.length && config.backend.moduleRegistration
    ? buildTypeScriptContext(config, injectedTypeScript) : context;
  rulePulse();
  const registration = checkModuleRegistration(config, registrationContext);
  violations.push(...registration.violations);
  rulePulse();
  const sourceShape = checkBackendSourceShape(config, context);
  violations.push(...sourceShape.violations);
  rulePulse();
  const contracts = checkBackendContracts(config, context);
  violations.push(...contracts.violations);
  return { moduleRegistration: registration.coverage, backendSourceShape: sourceShape.coverage, backendContractTypeForm: contracts.coverage };
}

function runFrontendChecks(config: ArchitectureConfig, context: TypeContext, violations: ReportedViolation[]) {
  let frontendChecked = true;
  try {
    violations.push(...checkFrontend(config, context));
  } catch (error) {
    const message = String((error as CaughtError).message ?? error);
    const match = /^(ARCH_[A-Z_]+):\s*/.exec(message);
    if (!match) throw error;
    context.errors.push({ ruleId: match[1] ?? '', message: message.slice(match[0].length) });
    frontendChecked = false;
  }
  const dataLifecycle = checkFrontendDataLifecycle(config, context);
  violations.push(...dataLifecycle.violations);
  return { frontendChecked, frontendDataLifecycle: dataLifecycle.coverage };
}

function runHfsMachine(config: ArchitectureConfig, context: TypeContext, paths: string[], injectedTypeScript: TypeScriptApi | null | undefined, base: string | undefined, fast: boolean, violations: ReportedViolation[]): HfsChecks {
  // HFS machine: the slot-driven graph checks read the whole program, also when the caller asked for one path.
  const hfsContext = paths.length ? buildTypeScriptContext(config, injectedTypeScript) : context;
  const hfsChecks: HfsChecks = { tiers: null, reachability: null, deadExports: null, requiredFiles: null, clones: null, symbols: null, docLanguage: null };
  if (!hfsContext.program) return hfsChecks;
  const graph = buildHfsGraph(config, hfsContext);
  const input: CheckInput & { base: string | undefined } = { config, context: hfsContext, graph, base };
  const runs: Record<string, () => MachineResult> = { tiers: () => checkTiers(graph, hfsContext.ts), reachability: () => checkReachability(input), deadExports: () => checkDeadExports(input),
    requiredFiles: () => checkRequiredFiles(input), clones: () => checkClones(input), symbols: () => checkSymbols(input), docLanguage: () => checkDocLanguage(input) };
  if (graph.profile === 'be') for (const [name, [check]] of Object.entries(BACKEND_MACHINE)) runs[name] = () => check(input);
  if (graph.profile === 'fe') for (const [name, [check]] of Object.entries(FRONTEND_MACHINE)) runs[name] = () => check(input);
  if (fast) { delete runs.deadExports; delete runs.clones; delete runs.symbols; }
  for (const [name, run] of Object.entries(runs)) {
    rulePulse();
    const result = run();
    violations.push(...result.violations.map(violation => ({ ...violation, check: name })));
    hfsChecks[name] = result.coverage;
  }
  return hfsChecks;
}

function hfsRuleIds(hfs: HfsResult): readonly string[] {
  return hfs.coverage.status === 'checked' ? HFS_RULE_IDS : [];
}

function hfsCheckRuleIds(hfsChecks: HfsChecks): string[] {
  return [
    ...(hfsChecks.tiers ? TIER_RULE_IDS : []),
    ...(hfsChecks.reachability?.status === 'checked' ? REACHABILITY_RULE_IDS : []),
    ...(hfsChecks.deadExports?.status === 'checked' ? DEAD_EXPORT_RULE_IDS : []),
    ...(hfsChecks.requiredFiles?.status === 'checked' ? REQUIRED_FILE_RULE_IDS : []),
    ...(hfsChecks.clones?.status === 'checked' ? CLONE_RULE_IDS : []),
    ...(hfsChecks.symbols?.status === 'checked' ? SYMBOL_RULE_IDS : []),
    ...(hfsChecks.docLanguage?.status === 'checked' ? DOC_LANGUAGE_RULE_IDS : []),
  ];
}

function derivedCoverageRuleIds(coverage: ArchitectureCoverage): string[] {
  return [
    ...(coverage.ownerPublicApi.status === 'checked' ? OWNER_RULE_IDS : []),
    ...(coverage.grammarContract.status === 'checked' ? GRAMMAR_RULE_IDS : []),
    ...(coverage.moduleRegistration.status === 'checked' ? REGISTRATION_RULE_IDS : []),
    ...(coverage.backendSourceShape.layout?.status === 'checked' ? [SOURCE_LAYOUT_RULE_ID] : []),
    ...(coverage.backendSourceShape.naming?.status === 'checked' ? [SOURCE_NAME_RULE_ID] : []),
    ...(coverage.backendContractTypeForm.publicContracts?.status === 'checked' ? [PUBLIC_CONTRACT_RULE_ID] : []),
    ...(coverage.backendContractTypeForm.readonlyBoundaries?.status === 'checked' ? [READONLY_BOUNDARY_RULE_ID] : []),
  ];
}

function checkedRuleIdsFor(config: ArchitectureConfig, hfs: HfsResult, hfsChecks: HfsChecks, frontendChecked: boolean, coverage: ArchitectureCoverage): string[] {
  const machineRuleIds = Object.entries({ ...BACKEND_MACHINE, ...FRONTEND_MACHINE })
    .flatMap(([name, [, ids]]) => (hfsChecks[name]?.status === 'checked' ? ids : []));
  const checked = [...new Set([
    ...COMMON_RULE_IDS,
    ...hfsRuleIds(hfs),
    ...(config.kinds.includes('backend') ? BACKEND_RULE_IDS : []),
    ...hfsCheckRuleIds(hfsChecks),
    ...CONFIG_UNREAD_RULE_IDS,
    ...machineRuleIds,
    ...(frontendChecked ? FRONTEND_RULE_IDS : []),
    ...derivedCoverageRuleIds(coverage),
    ...(config.kinds.includes('frontend') && ['checked', 'not-applicable'].includes(coverage.frontendDataLifecycle.status) ? SWR_DATA_RULE_IDS : []),
  ])];
  return checked.filter(id => !(id.startsWith('FE_') && !config.kinds.includes('frontend')) && !(id.startsWith('BE_') && !config.kinds.includes('backend')))
    .sort(byCodeUnit);
}

/** The errors and the violations a surface reports: findings under the requested paths, on the requested surface, in stable order. */
function scopeFindings({ config, context, violations, paths, surface }: ScopeInput) {
  const inScope = (item: { path?: string | null | undefined }): boolean => {
    const itemPath = item.path;
    return !paths.length || Boolean(itemPath && paths.some(prefix => sameOrUnder(itemPath, prefix.replace(/\/$/, ''))));
  };
  // Two findings travel as context errors (package boundary edges); they are obligations of the lint surface like any other finding.
  const asViolation = (item: { ruleId: string }): boolean => LINT_CODES.has(item.ruleId);
  const allErrors = context.errors.filter(item => item.ruleId.startsWith('ARCH_TSCONFIG_') || !item.path || inScope(item));
  const obligations = surface === 'all' ? violations : [...violations, ...context.errors.filter(asViolation).filter(inScope)];
  // Standalone editors can request the lint subset. APP CHECK owns the complete graph in HFS.
  const onSurface = (item: Finding): boolean => surface !== 'lint' || onLintSurface(config.root, item);
  // The lint of the front end reads no generated code, and neither do the rules it handed over: nobody deletes or merges what a generator writes.
  const generated = (item: Finding): boolean => config.kinds.includes('frontend') && /(?:^|\/)__generated__\//.test(item.path ?? '') && onLintSurface(config.root, item);
  const errors = stable(surface === 'all' ? allErrors : allErrors.filter(item => !asViolation(item)));
  const scopedViolations = stable(obligations.filter(inScope).filter(onSurface).filter((item) => !generated(item)));
  return { errors, scopedViolations };
}

/**
 * Check a target repository. injectedTypeScript exists only for hermetic rule fixtures. `fast` leaves out the checks
 * that read the whole repository to answer (clones, dead exports, repository-wide symbols); the pre-push check of the changed owners uses it.
 */
export function checkArchitecture(options: ArchitectureCheckOptions = {}): ArchitectureCheckResult {
  return withTypeScriptProgramRun(() => withTreeCache(() => withCanonicalPaths(() => checkArchitectureOnce(options))))
}

function checkArchitectureOnce({ repositoryRoot, injectedTypeScript, paths = [], base, fast = false, hfs: openedHfs, surface = 'all' }: ArchitectureCheckOptions): ArchitectureCheckResult {
  if (!['all', 'lint', 'check'].includes(surface)) throw new Error(`unknown surface ${surface}`);
  let config: ArchitectureConfig;
  try {
    // an absent root reaches path.resolve, which throws and is reported as an invalid configuration
    config = loadArchitectureConfig(repositoryRoot as string, { hfs: openedHfs });
  } catch (error) {
    return invalidConfigurationResult(repositoryRoot, error as CaughtError);
  }
  const hfs = checkHfs(config);
  // The machine runs inside the synchronous structure step: each phase pulses it, so its progress line keeps printing (rule-memo.mts).
  rulePulse();
  let context: TypeContext;
  try {
    context = buildTypeScriptContext(config, injectedTypeScript, paths);
  } catch (error) {
    return compilerFailureResult(config, hfs, error as CaughtError);
  }
  rulePulse();
  const violations: ReportedViolation[] = [...hfs.violations];
  const configUnread = checkConfigUnread({ context });
  violations.push(...configUnread.violations);
  let moduleRegistration: Coverage = { status: 'not-applicable' };
  let backendSourceShape: SourceShapeCoverage = { status: 'not-applicable' };
  let backendContractTypeForm: ContractCoverage = { publicContracts: { status: 'not-applicable' }, readonlyBoundaries: { status: 'not-applicable' } };
  let frontendDataLifecycle: Coverage = { status: 'not-applicable' };
  if (context.program) violations.push(...checkOwners(config, context));
  rulePulse();
  if (context.program && config.kinds.includes('backend')) {
    const backend = runBackendChecks(config, context, paths, injectedTypeScript, violations);
    moduleRegistration = backend.moduleRegistration;
    backendSourceShape = backend.backendSourceShape;
    backendContractTypeForm = backend.backendContractTypeForm;
  }
  rulePulse();
  let frontendChecked = config.kinds.includes('frontend');
  if (context.program && config.kinds.includes('frontend')) {
    // A broken authored input (the framework-pinned root list in knowledge) is an error, never a
    // silently different contract: the frontend rules are then not reported as checked.
    const frontend = runFrontendChecks(config, context, violations);
    frontendChecked = frontend.frontendChecked;
    frontendDataLifecycle = frontend.frontendDataLifecycle;
  }
  rulePulse();
  const hfsChecks = runHfsMachine(config, context, paths, injectedTypeScript, base, fast, violations);
  const { errors, scopedViolations } = scopeFindings({ config, context, violations, paths, surface });
  const sourceFiles = new Set(context.files.map(file => canonical(file.fileName)));
  const missingOwnerEntries = config.owners?.filter(owner => !sourceFiles.has(canonical(path.resolve(config.root, ...owner.entry.split('/'))))) ?? [];
  const coverage: ArchitectureCoverage = {
    sourceFiles: context.files.map(file => relativePath(config.root, canonical(file.fileName))).sort(byCodeUnit),
    hfs: hfs.coverage,
    configUnread: configUnread.coverage,
    backendContractTypeForm,
    backendSourceShape,
    frontendDataLifecycle,
    moduleRegistration,
    hfsMachine: hfsChecks,
    ownerPublicApi: ownerPublicApiOf(config.owners, missingOwnerEntries),
    grammarContract: grammarContractOf(config),
  };
  coverage.checkedRuleIds = checkedRuleIdsFor(config, hfs, hfsChecks, frontendChecked, coverage);
  return {
    schema: 'starci/architecture-check',
    ok: errors.length === 0 && scopedViolations.length === 0,
    repository: config.root,
    kinds: config.kinds,
    files: context.files.length,
    compiler: { version: context.loaded.version, resolved: context.loaded.resolved, projects: context.projects.map(item => item.relative) },
    coverage,
    violations: scopedViolations,
    errors,
    limitations: LIMITATIONS,
  };
}
