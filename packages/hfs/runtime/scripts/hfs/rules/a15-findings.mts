// a15-findings.mts - the one place where the alpha.15 content rules (`env-required-unset`, `env-value-shape`, `host-cron`, `deploy-workflow`, `script-plaintext-load`, `age-key-custody`, `db-app-role`, `db-policy-tautology`, `db-pgmq-declared`, `db-extension-allowed`, `be-jwt-alg-pinned`, `be-cors-allowlist`, `be-ready-real`, `be-webhook-scope`, `feature-logic-role`, `be-composition-untyped`, `stacks-secret-not-external`, `stacks-release-undeclared`, `schedule-undeclared`, `dependabot-missing`, `doc-path-missing`, `release-tag-mismatch`, `be-app-boot-proof-missing`, `coverage-below`, `stacks-ingress-invalid`, `stacks-backing-undeclared-store`, `secret-plaintext-file`, `be-rest-door-evidence`, `be-third-party-owner`, `unused-symbol`) are wired into `starci app check`.
// Each rule module of a batch exports a synchronous finder `({ repoRoot, files, all, repo, resolver, manifest, isRoot, inScope }) => finding[]`
// and is wired here by appending ONE import line and ONE entry to FINDERS. Nothing else in this file changes; the file is union-merged.
// finders-import-begin
import { featureFileFindings } from './feature-files.mjs';
import { textIntegrityFindings } from './text-integrity.mjs';
import { assetsFindings } from './assets.mjs';
import { unusedSymbolFindings } from './unused-symbol.mjs';
import { databaseQueuesFindings } from './database-queues.mjs';
import { databaseConfigFindings } from './database-config.mjs';
import { docFreshFindings } from './doc-fresh.mjs';
import { releaseProvenanceFindings } from './release-provenance.mjs';
import { feStackAllowlistFindings } from './fe-stack.mjs';
import { appEnvRequiredFindings } from './app-env-required.mjs';
import { ageKeyCustodyFindings } from './secrets.mjs';
import { canonCopyDriftFindings } from './canon-copy-drift.mjs';
import { secretCustodyOnlyFindings } from './secret-custody-only.mjs';
import { bootProofFindings } from './boot-proof.mjs';
import { flowFailureFindings } from './flow-failure.mjs';
import { packageSlotFindings, projectExtCheckFindings } from './app-extension-findings.mjs';
import { coverageBelowFindings } from './coverage-below.mjs';
import { deployScanFindings } from './deploy-scan.mjs';
import { deployWorkflowFindings } from './deploy-workflow.mjs';
import { scriptHygieneFindings } from './script-hygiene.mjs';
import { supplyChainFindings } from './supply-chain.mjs';
import { envParityFindings } from './env-parity.mjs';
import { envValueShapeFindings } from './env-value-shape.mjs';
import { proofLaneFindings } from './proof-lane.mjs';
import { stacksSwarmFindings } from './stacks-swarm.mjs';
import { stacksReleaseFindings } from './stacks-release.mjs';
import { stacksIngressFindings } from './stacks-ingress.mjs';
import { stacksBackingFindings } from './stacks-backing.mjs';
import { stackToolingFindings } from './stack-tooling.mjs';
import { stacksDeployFindings } from './stacks-deploy.mjs';
import { stacksLocalFindings } from './stacks-local.mjs';
import { stacksServiceImageFindings } from './stacks-service-images.mjs';
import { ciCustodyFindings } from './ci-custody.mjs';
import { workflowContextsFindings } from './workflow-contexts.mjs';
import { ciStandardAppFindings } from './ci-standard.mjs';
import { feBuildArgsFindings } from './fe-build-args.mjs';
import { appGalleryFindings } from './gallery.mjs';
import { brandFindings } from './brand.mjs';
import { techDebtFindings } from './tech-debt.mjs';
import { restContractFindings } from './rest-contract.mjs';
import { projectSidesFindings } from './project-sides.mjs';
import { dataBoundaryFindings } from './data-copies.mjs';
import { brandOneFindings, canvasBrandFindings } from './brand-one.mjs';
import { fontLoadFindings } from './font-load.mjs';
import { globalsOneFindings } from './globals-one.mjs';
import { statePageFindings } from './state-pages.mjs';
import { dataStoresFindings } from './data-stores.mjs';
import { dataSetsFindings } from './data-sets.mjs';
import { storagePublicRuleFindings } from './stacks-storage-public.mjs';
import { staticsShapeFindings } from './statics-shape.mjs';
import { staticsOutsideFindings } from './statics-outside.mjs';
import { stackStorageRuleFindings } from './stack-storage.mjs';
import { secretTargetFindings } from './secret-targets.mjs';
import { masterPlanFindings } from './master-plan.mjs';
import { appSopsRecipientFindings } from './sops-recipients.mjs';
import type { Parsed } from './rule-types.mjs';
import type { CheckFinding } from '../check.mjs';
import { memoKeyed } from '../rule-memo.mjs';
// finders-import-end

/** The failure codes the finders above emit, so `starci app check` ships their labels (check.mts adds them to CHECK_CODES). Append-only; the coordinator regenerates it at merge time. */
export const A15_CODES = [
  // codes-begin
  'BE_DI_RING', 'BE_BOOT_ENTRY_FAILED', 'BE_BOOT_ENTRY_UNJUDGED',
  'HFS_DATA_IN_CODE', 
  'HFS_DATA_ADAPTER_DRIFT', 
  
  'HFS_STATICS_FILE_KIND', 'HFS_STATICS_KEY', 'HFS_STATICS_FILE_SIZE', 'HFS_STATIC_ASSET_OUTSIDE_STATICS',
  'STACK_STORAGE_MISSING', 'STACK_STORAGE_IMAGE_SHAPE',
  'STORAGE_PUBLIC_ROUTE_CONSOLE', 
  'HFS_SECRET_TARGET_MISSING', 'HFS_SECRET_TARGET_UNSEALED', 'HFS_SECRET_TARGET_PLAIN',
  'DATA_COPY_NAME', 
  'HFS_NIVOOS_PACKAGE_MISSING', 'HFS_NIVOOS_UNDECLARED', 'HFS_NIVOOS_PACKAGE_CHECK', 'HFS_NIVOOS_SPEC_MISSING',
  'HFS_DOCS_SITE_UNDECLARED', 'HFS_DOCS_SITE_MISSING', 'HFS_DOCS_SITE_STACK', 'HFS_DOCS_SITE_FILE_MISSING', 'HFS_DOCS_SITE_LOCALE_PARITY', 'HFS_DOCS_SITE_FORBIDDEN',
  'HFS_SIDE_FOLDER_MISSING', 'HFS_SIDE_UNDECLARED', 'STACKS_SIDES_UNDECLARED', 'STACKS_SIDES_DRIFT', 'STACKS_COMPONENT_SIDE',
  'BE_REST_OPERATION_ID', 'BE_REST_UNTYPED', 'BE_REST_ERROR_SHAPE', 'BE_REST_SECURITY', 'BE_REST_APP_GRAPHQL',
  'HFS_APP_GALLERY_MISSING', 
  'HFS_APP_GALLERY_EXPLAIN_MISSING', 'HFS_APP_GALLERY_FRONT_MATTER', 'HFS_APP_GALLERY_SCREEN_FILE', 'HFS_APP_GALLERY_LINKS', 'HFS_APP_GALLERY_ROUTE_MISSING', 'HFS_APP_GALLERY_ROUTE_AMBIGUOUS',
  'HFS_APP_GALLERY_DESIGN_MANIFEST', 'HFS_APP_GALLERY_DESIGN_PAGE_MISSING', 'HFS_APP_GALLERY_DESIGN_SHOT_MISSING', 'HFS_APP_GALLERY_DESIGN_SHOT_STALE', 'HFS_APP_GALLERY_DESIGN_CRITIQUE_MISSING', 'HFS_APP_GALLERY_DESIGN_PENDING',
  'HFS_MASTER_PLAN_MISSING', 'HFS_MASTER_PLAN_INVALID',
  'HFS_SOPS_RECIPIENTS', 'HFS_SOPS_RECIPIENT_UNDECLARED', 'HFS_SOPS_CATCH_ALL', 'HFS_SOPS_MEMBER_RECIPIENTS', 'HFS_SOPS_IDENTITY_MISMATCH',
  'HFS_APP_GALLERY_SHAPE_INVALID', 'HFS_APP_GALLERY_SHAPE_MISSING',
  'HFS_BRAND_INVALID', 'FE_FONT_LOAD',
  'HFS_TEXT_CORRUPT',
  'FE_PUBLIC_BUILD_ARG_MISSING',
  'HFS_WORKFLOW_CONTEXT',
  'CI_STANDARD',
  'CI_SECRET_SEALED', 'APP_SECRET_IN_CI', 'CI_DECLARATION_DRIFT',
  'STACKS_LOCAL_CONFIG_INVALID', 'STACKS_BASE_PORT_UNDECLARED',
  'BACKUP_PROOF_MISSING', 'BACKUP_UNDECLARED', 'BE_APP_BOOT_PROOF_MISSING', 'BOOT_PROOF_TIMEOUT', 'BE_APP_ENV_REQUIRED', 'BE_APP_MODULE_LIST_INLINE', 'BE_FLOW_FAILURE_SWALLOWED', 'BE_PROOF_LANE_MISSING', 'DB_EXTENSION_ALLOWED', 'DB_PGMQ_DECLARED', 'DB_VAULT_WRITE', 'ENV_DUPLICATE', 'ENV_EXAMPLE_DRIFT', 'ENV_PUBLIC_SEALED', 'ENV_REQUIRED_UNSET', 'ENV_SEALED_UNREAD', 'ENV_VALUE_SHAPE', 'FE_STACK_CORE_MISSING', 'FE_STACK_UNLISTED', 'HFS_AGE_KEY_CUSTODY', 'HFS_APP_WORKFLOW_TRIGGER', 'HFS_ASSET_KIND', 'HFS_ASSET_OVERSIZE', 'HFS_AUDIT_STEP_MISSING', 'HFS_CANON_COPY_DRIFT', 'HFS_CI_TOOL_INSTALL', 'HFS_COVERAGE_BELOW', 'HFS_DB_DEPLOY_UNGUARDED', 'HFS_DEPENDABOT_MISSING', 'HFS_DEPLOY_COMPOSE_ON_VPS', 'HFS_DEPLOY_NO_LOGIC', 'HFS_DEPLOY_SCHEDULER', 'HFS_DEPLOY_WORKFLOW', 'HFS_DOC_COMMAND_UNKNOWN', 'HFS_DOC_PATH_MISSING', 'HFS_DOC_RULE_UNKNOWN', 'HFS_FEATURE_FILE_BUDGET', 'HFS_HOST_CRON', 'HFS_PACKAGE_SECRET_NOT_SEALED', 'HFS_PACKAGE_SECRET_RECIPIENT', 'HFS_RELEASE_TAG_MISMATCH', 'HFS_SBOM_MISSING', 'HFS_SCHEDULE_UNDECLARED', 'HFS_SCRIPT_PLAINTEXT_LOAD', 'HFS_SCRIPT_XTRACE', 'HFS_SECRET_PLAINTEXT_FILE', 'HFS_SEED_PII', 'HFS_UNUSED_SYMBOL', 'HFS_WORKFLOW_PIN', 'STACKS_DEPLOY_CONFIG_INVALID', 'STACKS_BACKING_UNDECLARED_STORE', 'STACKS_MODEL_UNAVAILABLE', 'STACKS_PORT_PUBLISHED', 'STACKS_RELEASE_UNDECLARED', 'STACKS_SEALED_MEMBER_MISSING', 'STACKS_SECRET_ENV_LITERAL', 'STACKS_SECRET_NOT_EXTERNAL', 'STACKS_SECRET_UNVERSIONED', 'STACK_TOOLING_REIMPLEMENTED',
  'HFS_EXT_INVALID', 'HFS_EXT_API_MISMATCH', 'HFS_PACKAGE_SLOTS_INVALID', 'HFS_PACKAGE_SLOT_MISSING', 'HFS_PACKAGE_SLOT_DISALLOWED', 'HFS_PACKAGE_SLOT_UNPLACED',
  'STACKS_INGRESS_INVALID', 'STACKS_SERVICE_POLICY_MISSING',
  'HFS_DATA_COPY_INVALID', 'DATA_STORE_INVALID', 'DATA_SET_INVALID', 'HFS_BRAND_PROMPT_INVALID',
  'HFS_TECH_DEBT',
  // codes-end
];

export const FINDERS = [
  // finders-begin
  dataBoundaryFindings,
  dataStoresFindings,
  dataSetsFindings,
  storagePublicRuleFindings,
  staticsShapeFindings,
  staticsOutsideFindings,
  stackStorageRuleFindings,
  secretTargetFindings,
  projectSidesFindings,
  restContractFindings,
  appGalleryFindings,
  brandFindings,
  masterPlanFindings,
  techDebtFindings,
  appSopsRecipientFindings,
  feBuildArgsFindings,
  workflowContextsFindings,
  ciStandardAppFindings,
  featureFileFindings,
  textIntegrityFindings,
  assetsFindings,
  statePageFindings,
  globalsOneFindings,
  fontLoadFindings,
  brandOneFindings,
  canvasBrandFindings,
  unusedSymbolFindings,
  databaseQueuesFindings,
  databaseConfigFindings,
  docFreshFindings,
  releaseProvenanceFindings,
  feStackAllowlistFindings,
  appEnvRequiredFindings,
  ageKeyCustodyFindings,
  canonCopyDriftFindings,
  secretCustodyOnlyFindings,
  bootProofFindings,
  flowFailureFindings,
  coverageBelowFindings,
  deployScanFindings,
  deployWorkflowFindings,
  scriptHygieneFindings,
  supplyChainFindings,
  envParityFindings,
  envValueShapeFindings,
  proofLaneFindings,
  stacksSwarmFindings,
  stacksReleaseFindings,
  stacksIngressFindings,
  stacksBackingFindings,
  stackToolingFindings,
  stacksDeployFindings,
  stacksLocalFindings,
  stacksServiceImageFindings,
  ciCustodyFindings,
  projectExtCheckFindings,
  packageSlotFindings,
  // finders-end
];

/**
 * The finders the result cache keeps by the files they read: each reads the tracked tree only through `readText` / `readJson` (rules/read.mts) and the tracked
 * path lists it is given, so its findings are a function of those. `check-cache-structure-rules.spec.mts` proves every member under a file-system recorder
 * and fails on a read it does not go through the gateway. A finder that stats, lists or walks the work tree (stacks-release, the stacks gate) is not a member.
 */
export const KEYED_FINDERS: ReadonlySet<(context: Parsed) => Parsed> = new Set([docFreshFindings, scriptHygieneFindings, databaseConfigFindings, feBuildArgsFindings, flowFailureFindings]);

/** Findings of every alpha.15 content rule over one repository. */
export function a15Findings(context: Parsed) {
  // `starci app check` always passes the full context; a partial one (a finder spec driving the registry with only the fields its rule reads) must not crash the finders of other rules.
  const full = Boolean(context.repoRoot && context.repo && context.resolver && context.manifest);
  return FINDERS.flatMap((finder) => {
    const run = () => finder(context);
    const once = KEYED_FINDERS.has(finder) && full ? () => memoKeyed(context.repoRoot, finder.name, run as () => CheckFinding[]) as ReturnType<typeof run> : run;
    if (full) return once();
    try { return once(); } catch { return []; }
  });
}

// A02: include every deployment and supply-chain finding in the bundled app-check catalog.
