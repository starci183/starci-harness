// content-findings.mts - the one place where the content rules of an app are wired into `starci app check`.
// Each rule module of a batch exports a synchronous finder `({ repoRoot, files, all, repo, resolver, manifest, isRoot, inScope }) => finding[]`
// and is wired here by appending ONE import line and ONE entry to FINDERS. Nothing else in this file changes; the file is union-merged.
// finders-import-begin
import { assetsFindings } from './app/assets.mjs';
import { databaseQueuesFindings } from './database/database-queues.mjs';
import { databaseConfigFindings } from './database/database-config.mjs';
import { releaseProvenanceFindings } from './ci/release-provenance.mjs';
import { feStackAllowlistFindings } from './fe/fe-stack.mjs';
import { appEnvRequiredFindings } from './be/app-env-required.mjs';
import { ageKeyCustodyFindings } from './secret/secrets.mjs';
import { canonCopyDriftFindings } from './ci/canon-copy-drift.mjs';
import { secretCustodyOnlyFindings } from './secret/secret-custody-only.mjs';
import { bootProofFindings } from './be/boot-proof.mjs';
import { packageSlotFindings, projectExtCheckFindings } from './app/app-extension-findings.mjs';
import { coverageBelowFindings } from './test/coverage-below.mjs';
import { deployScanFindings } from './stack/deploy-scan.mjs';
import { deployWorkflowFindings } from './ci/deploy-workflow.mjs';
import { scriptHygieneFindings } from './secret/script-hygiene.mjs';
import { supplyChainFindings } from './ci/supply-chain.mjs';
import { envParityFindings } from './secret/env-parity.mjs';
import { envValueShapeFindings } from './secret/env-value-shape.mjs';
import { proofLaneFindings } from './test/proof-lane.mjs';
import { stacksSwarmFindings } from './stack/stacks-swarm.mjs';
import { stacksReleaseFindings } from './stack/stacks-release.mjs';
import { stacksIngressFindings } from './stack/stacks-ingress.mjs';
import { stacksBackingFindings } from './stack/stacks-backing.mjs';
import { stackToolingFindings } from './stack/stack-tooling.mjs';
import { stacksDeployFindings } from './stack/stacks-deploy.mjs';
import { stacksLocalFindings } from './stack/stacks-local.mjs';
import { stacksServiceImageFindings } from './stack/stacks-service-images.mjs';
import { ciCustodyFindings } from './ci/ci-custody.mjs';
import { ciStandardAppFindings } from './ci/ci-standard.mjs';
import { feBuildArgsFindings } from './fe/fe-build-args.mjs';
import { appGalleryFindings } from './gallery/gallery.mjs';
import { brandFindings } from './app/brand.mjs';
import { techDebtFindings } from './app/tech-debt.mjs';
import { restContractFindings } from './be/rest-contract.mjs';
import { projectSidesFindings } from './app/project-sides.mjs';
import { dataBoundaryFindings } from './database/data-copies.mjs';
import { brandOneFindings, canvasBrandFindings } from './app/brand-one.mjs';
import { fontLoadFindings } from './fe/font-load.mjs';
import { globalsOneFindings } from './fe/globals-one.mjs';
import { statePageFindings } from './fe/state-pages.mjs';
import { dataStoresFindings } from './database/data-stores.mjs';
import { dataSetsFindings } from './database/data-sets.mjs';
import { storagePublicRuleFindings } from './stack/stacks-storage-public.mjs';
import { staticsShapeFindings } from './app/statics-shape.mjs';
import { staticsOutsideFindings } from './app/statics-outside.mjs';
import { stackStorageRuleFindings } from './stack/stack-storage.mjs';
import { secretTargetFindings } from './secret/secret-targets.mjs';
import { masterPlanFindings } from './gallery/master-plan.mjs';
import { appSopsRecipientFindings } from './secret/sops-recipients.mjs';
import type { Parsed } from './rule-types.mjs';
// finders-import-end

/** The failure codes the finders above emit, so `starci app check` ships their labels (check.mts adds them to CHECK_CODES). Append-only; the coordinator regenerates it at merge time. */
export const CONTENT_CODES = [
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
  
  'HFS_APP_GALLERY_FRONT_MATTER', 'HFS_APP_GALLERY_SCREEN_FILE', 'HFS_APP_GALLERY_LINKS', 'HFS_APP_GALLERY_ROUTE_AMBIGUOUS',
  'HFS_APP_GALLERY_DESIGN_MANIFEST',
  'HFS_MASTER_PLAN_MISSING', 'HFS_MASTER_PLAN_INVALID',
  'HFS_SOPS_RECIPIENTS', 'HFS_SOPS_RECIPIENT_UNDECLARED', 'HFS_SOPS_CATCH_ALL', 'HFS_SOPS_MEMBER_RECIPIENTS', 'HFS_SOPS_IDENTITY_MISMATCH',
  'HFS_APP_GALLERY_SHAPE_INVALID',
  'HFS_BRAND_INVALID', 'FE_FONT_LOAD',
  'FE_PUBLIC_BUILD_ARG_MISSING',
  'CI_STANDARD',
  'CI_SECRET_SEALED', 'APP_SECRET_IN_CI', 'CI_DECLARATION_DRIFT',
  'STACKS_LOCAL_CONFIG_INVALID', 'STACKS_BASE_PORT_UNDECLARED',
  'BACKUP_PROOF_MISSING', 'BACKUP_UNDECLARED', 'BE_APP_BOOT_PROOF_MISSING', 'BOOT_PROOF_TIMEOUT', 'BE_APP_ENV_REQUIRED', 'BE_APP_MODULE_LIST_INLINE', 'BE_PROOF_LANE_MISSING', 'DB_EXTENSION_ALLOWED', 'DB_PGMQ_DECLARED', 'DB_VAULT_WRITE', 'ENV_DUPLICATE', 'ENV_EXAMPLE_DRIFT', 'ENV_PUBLIC_SEALED', 'ENV_REQUIRED_UNSET', 'ENV_SEALED_UNREAD', 'ENV_VALUE_SHAPE', 'FE_STACK_CORE_MISSING', 'FE_STACK_UNLISTED', 'HFS_AGE_KEY_CUSTODY', 'HFS_APP_WORKFLOW_TRIGGER', 'HFS_ASSET_KIND', 'HFS_ASSET_OVERSIZE', 'HFS_AUDIT_STEP_MISSING', 'HFS_CANON_COPY_DRIFT', 'HFS_CI_TOOL_INSTALL', 'HFS_COVERAGE_BELOW', 'HFS_DB_DEPLOY_UNGUARDED', 'HFS_DEPENDABOT_MISSING', 'HFS_DEPLOY_COMPOSE_ON_VPS', 'HFS_DEPLOY_NO_LOGIC', 'HFS_DEPLOY_SCHEDULER', 'HFS_DEPLOY_WORKFLOW', 'HFS_HOST_CRON', 'HFS_PACKAGE_SECRET_NOT_SEALED', 'HFS_PACKAGE_SECRET_RECIPIENT', 'HFS_RELEASE_TAG_MISMATCH', 'HFS_SBOM_MISSING', 'HFS_SCHEDULE_UNDECLARED', 'HFS_SCRIPT_PLAINTEXT_LOAD', 'HFS_SCRIPT_XTRACE', 'HFS_SECRET_PLAINTEXT_FILE', 'HFS_SEED_PII', 'HFS_WORKFLOW_PIN', 'STACKS_DEPLOY_CONFIG_INVALID', 'STACKS_BACKING_UNDECLARED_STORE', 'STACKS_MODEL_UNAVAILABLE', 'STACKS_PORT_PUBLISHED', 'STACKS_RELEASE_UNDECLARED', 'STACKS_SEALED_MEMBER_MISSING', 'STACKS_SECRET_ENV_LITERAL', 'STACKS_SECRET_NOT_EXTERNAL', 'STACKS_SECRET_UNVERSIONED', 'STACK_TOOLING_REIMPLEMENTED',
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
  ciStandardAppFindings,
  assetsFindings,
  statePageFindings,
  globalsOneFindings,
  fontLoadFindings,
  brandOneFindings,
  canvasBrandFindings,
  databaseQueuesFindings,
  databaseConfigFindings,
  releaseProvenanceFindings,
  feStackAllowlistFindings,
  appEnvRequiredFindings,
  ageKeyCustodyFindings,
  canonCopyDriftFindings,
  secretCustodyOnlyFindings,
  bootProofFindings,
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

/** Findings of every alpha.15 content rule over one repository. */
export function contentFindings(context: Parsed) {
  // `starci app check` always passes the full context; a partial one (a finder spec driving the registry with only the fields its rule reads) must not crash the finders of other rules.
  const full = Boolean(context.repoRoot && context.repo && context.resolver && context.manifest);
  return FINDERS.flatMap((finder) => {
    if (full) return finder(context);
    try { return finder(context); } catch { return []; }
  });
}

// A02: include every deployment and supply-chain finding in the bundled app-check catalog.
