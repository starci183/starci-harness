import { checkLintVerb } from "./core/check/lint.js"
import { checkRunVerb } from "./core/check/run.js"
import { doctorVerb } from "./core/doctor.js"
import { explainVerb } from "./core/explain.js"
import { releaseAffectedVerb } from "./core/release/affected.js"
import { releaseCutVerb } from "./core/release/cut.js"
import { releasePublishVerb } from "./core/release/publish.js"
import { releasePushVerb } from "./core/release/push.js"
import { checkVerb, releaseGateVerb } from "./core/release/gate.js"
import { releaseBackMergeVerb } from "./core/release/back-merge.js"
import { releasePromoteVerb } from "./core/release/promote.js"
import { versionVerb } from "./core/version.js"
import { appInfoVerb } from "./core/app/info.js"
import { appMasterPlanVerb } from "./core/app/master-plan.js"
import { appAddVerb } from "./core/app/add.js"
import { appCheckVerb } from "./core/app/check.js"
import { appArtifactVerb } from "./core/app/artifact.js"
import { appCiVerb } from "./core/app/ci.js"
import { appStacksVerb } from "./core/app/stacks.js"
import { appAuditVerb } from "./core/app/audit.js"
import { auditCycleVerb, auditRunVerb, auditStatusVerb } from "./core/app/ui-audit.js"
import { shapeMigrateVerb, shapeReviewVerb, shapeStatusVerb } from "./core/app/shape.js"
import { appCoverageVerb } from "./core/app/coverage.js"
import { appDataVerb } from "./core/app/data.js"
import { dataStandardVerb } from "./core/data/standard.js"
import { appDbVerb } from "./core/app/db.js"
import { appDesktopVerb } from "./core/app/desktop.js"
import { appEmitVerb } from "./core/app/emit.js"
import { appPushVerb } from "./core/app/push.js"
import { appReleaseVerb } from "./core/app/release.js"
import { appAutoReleaseVerb } from "./core/app/release-auto.js"
import { appScaffoldVerb } from "./core/app/scaffold.js"
import { appAlertsVerb } from "./core/app/alerts.js"
import { appSecretVerb } from "./core/app/secret.js"
import { appStackVerb } from "./core/app/stack.js"
import { appSyncVerb } from "./core/app/sync.js"
import { appSlotVerb } from "./core/app/slot.js"
import { appWorldVerb } from "./core/app/world.js"
import { checkLooseningVerb } from "./core/check/loosening.js"
import { checkSecretsVerb } from "./core/check/secrets.js"
import { checkShapeVerb } from "./core/check/shape.js"
import { checkPinsVerb } from "./core/check/pins.js"
import { checkPublishShapeVerb } from "./core/check/publish-shape.js"
import { checkEsmDistVerb } from "./core/check/esm-dist.js"
import { checkHeavySitesVerb } from "./core/check/heavy-sites.js"
import { checkCiVerb } from "./core/check/ci.js"
import { worktreeGcVerb } from "./core/worktree/gc.js"
import { uatRunVerb } from "./core/uat/run.js"
import { testLiveVerb } from "./core/test/live.js"
import { testContractVerb, testE2eVerb, testIntegrationVerb } from "./core/test/world.js"
import { contextsAnatomyVerb } from "./core/contexts/anatomy.js"
import { contextsAnchorVerb } from "./core/contexts/anchors-verb.js"
import { contextsSearchVerb } from "./core/contexts/search.js"
import { connectTelegramVerb } from "./core/connect/telegram.js"
import { hostBackupVerb } from "./core/host/backup.js"
import { hostStatusVerb } from "./core/host/status.js"
import { hostApplyVerb, hostPlanVerb } from "./core/host/config.js"
import { hostCatalogVerb } from "./core/host/catalog.js"
import { hostGuardVerb } from "./core/host/guard.js"
import { hostLoadVerb } from "./core/host/load.js"
import { hostUpVerb } from "./core/host/up.js"
import { hostDownVerb } from "./core/host/down.js"
import { hostInstallVerb } from "./core/host/install.js"
import { hostDoctorVerb } from "./core/host/doctor.js"
import { hostUninstallVerb } from "./core/host/uninstall.js"
import { osExecVerb } from "./core/os/exec.js"
import { vpsDoctorVerb, vpsListVerb } from "./core/vps/read.js"
import { vpsInstallVerb, vpsScanVerb, vpsVerifyVerb } from "./core/vps/install.js"
import { vpsImportVerb, vpsPlanVerb, vpsSchemaVerb } from "./core/vps/placement.js"
import { vpsExecVerb } from "./core/vps/exec.js"
import { vpsBootstrapVerb, vpsSwarmVerb, vpsUiVerb } from "./core/vps/act.js"
import { vpsAddVerb, vpsGrantVerb, vpsRevokeVerb } from "./core/vps/access.js"
import { vpsRemoveVerb, vpsSetVerb, vpsShowVerb } from "./core/vps/machines.js"
import { vpsCloudflareVerb, vpsDomainVerb, vpsEdgeVerb } from "./core/vps/domain.js"
import { vpsCiVerb } from "./core/vps/ci.js"
import { vpsMonitorVerb } from "./core/vps/monitor.js"
import { vpsServiceVerb } from "./core/vps/service.js"
import { vpsBuildKeyVerb } from "./core/vps/build-key.js"
import { vpsDeployKeyVerb, vpsSealVerb } from "./core/vps/seal.js"
import { configListVerb } from "./core/config/list.js"
import { configGetVerb } from "./core/config/get.js"
import { configSetVerb } from "./core/config/set.js"
import { configInitVerb } from "./core/config/init.js"
import { dnaCheckVerb } from "./core/dna/check.js"
import { depsCheckVerb } from "./core/deps/check.js"
import { dockerBuildVerb } from "./command/docker/build.js"
import { dockerDownVerb } from "./command/docker/down.js"
import { dockerUpVerb } from "./command/docker/up.js"
import { npmCiVerb } from "./command/npm/ci.js"
import { npmInstallVerb } from "./command/npm/install.js"
import { npmExecVerb } from "./command/npm/exec.js"
import { npmRunVerb } from "./command/npm/run.js"
import { npmPublishLocalVerb } from "./command/npm/publish-local.js"
import { npmPublishDevVerb } from "./command/npm/publish-dev.js"
import { npmInstallLocalVerb } from "./command/npm/install-local.js"
import { pkgBranchVerb } from "./core/pkg/branch.js"
import { pkgHandoffVerb } from "./core/pkg/handoff.js"
import { pkgTestVerb } from "./core/pkg/test.js"
import { devSyncVerb } from "./core/dev/sync.js"
import { devSyncRunnerVerb } from "./core/dev/sync-runner.js"
import { devPromoteVerb } from "./core/dev/promote.js"
import { laneHooksVerb } from "./core/lane/hooks.js"
import { laneIntoVerb } from "./core/lane/into.js"
import { laneRemoveVerb } from "./core/lane/remove.js"
import { lanePruneInstallsVerb } from "./core/lane/prune-installs.js"
import { opsReapVerb } from "./core/ops/reap.js"
import { laneStatusVerb } from "./core/lane/status.js"
import { laneCiWatchVerb } from "./core/lane/ci-watch.js"
import { laneGateVerb } from "./core/lane/gate.js"
import { laneBatchVerb } from "./core/lane/batch.js"
import { hotfixAbortVerb, hotfixLandVerb, hotfixStatusVerb } from "./core/hotfix/hotfix.js"
import { slotPruneVerb } from "./core/slot/prune.js"
import { slotListVerb } from "./core/slot/list.js"
import { slotReleaseVerb } from "./core/slot/release.js"
import { slotKillVerb } from "./core/slot/kill.js"
import { slotRunVerb } from "./core/slot/run.js"
import { slotTakeVerb } from "./core/slot/take.js"
import { appLookVerb } from "./core/gallery/look.js"
import { galleryShootVerb } from "./core/gallery/shoot.js"
import type { AnyVerb, TreeKind } from "./shared/verb.js"

// Each definition is widened once here; the registry is the only place that erases verb types.
const widen = (verb: object): AnyVerb => verb as AnyVerb

/** Every verb this build knows. */
export const ALL_VERBS: readonly AnyVerb[] = [
    versionVerb,
    explainVerb,
    doctorVerb,
    checkRunVerb,
    checkLintVerb,
    releasePushVerb,
    releaseCutVerb,
    releasePublishVerb,
    releaseAffectedVerb,
    checkVerb,
    releaseGateVerb,
    releaseBackMergeVerb,
    releasePromoteVerb,
    appInfoVerb,
    appMasterPlanVerb,
    appAddVerb,
    appCheckVerb,
    appArtifactVerb,
    appCiVerb,
    appStacksVerb,
    appCoverageVerb,
    appAuditVerb,
    auditRunVerb,
    auditCycleVerb,
    auditStatusVerb,
    shapeReviewVerb,
    shapeStatusVerb,
    shapeMigrateVerb,
    appDataVerb,
    dataStandardVerb,
    appDbVerb,
    appDesktopVerb,
    appEmitVerb,
    appPushVerb,
    appReleaseVerb,
    appAutoReleaseVerb,
    appScaffoldVerb,
    appAlertsVerb,
    appSecretVerb,
    appSlotVerb,
    appStackVerb,
    appSyncVerb,
    appWorldVerb,
    checkLooseningVerb,
    checkSecretsVerb,
    checkShapeVerb,
    checkPinsVerb,
    checkPublishShapeVerb,
    checkEsmDistVerb,
    checkHeavySitesVerb,
    checkCiVerb,
    worktreeGcVerb,
    uatRunVerb,
    testLiveVerb,
    testIntegrationVerb,
    testE2eVerb,
    testContractVerb,
    contextsAnatomyVerb,
    contextsAnchorVerb,
    contextsSearchVerb,
    connectTelegramVerb,
    hostStatusVerb,
    hostPlanVerb,
    hostApplyVerb,
    hostCatalogVerb,
    hostGuardVerb,
    hostLoadVerb,
    hostUpVerb,
    hostDownVerb,
    hostInstallVerb,
    hostDoctorVerb,
    hostUninstallVerb,
    hostBackupVerb,
    osExecVerb,
    vpsListVerb,
    vpsDoctorVerb,
    vpsAddVerb,
    vpsShowVerb,
    vpsSetVerb,
    vpsRemoveVerb,
    vpsBootstrapVerb,
    vpsInstallVerb,
    vpsImportVerb,
    vpsPlanVerb,
    vpsSchemaVerb,
    vpsScanVerb,
    vpsVerifyVerb,
    vpsExecVerb,
    vpsSwarmVerb,
    vpsUiVerb,
    vpsGrantVerb,
    vpsRevokeVerb,
    vpsEdgeVerb,
    vpsMonitorVerb,
    vpsCiVerb,
    vpsServiceVerb,
    vpsBuildKeyVerb,
    vpsSealVerb,
    vpsDeployKeyVerb,
    vpsDomainVerb,
    vpsCloudflareVerb,
    configListVerb,
    configGetVerb,
    configSetVerb,
    configInitVerb,
    dnaCheckVerb,
    depsCheckVerb,
    npmInstallLocalVerb,
    npmPublishLocalVerb,
    npmPublishDevVerb,
    npmCiVerb,
    npmInstallVerb,
    npmRunVerb,
    npmExecVerb,
    dockerBuildVerb,
    dockerUpVerb,
    dockerDownVerb,
    pkgBranchVerb,
    pkgHandoffVerb,
    pkgTestVerb,
    laneStatusVerb,
    laneHooksVerb,
    laneIntoVerb,
    laneCiWatchVerb,
    devSyncVerb,
    devSyncRunnerVerb,
    devPromoteVerb,
    laneGateVerb,
    laneBatchVerb,
    hotfixLandVerb,
    hotfixStatusVerb,
    hotfixAbortVerb,
    slotTakeVerb,
    slotReleaseVerb,
    slotListVerb,
    slotPruneVerb,
    slotKillVerb,
    slotRunVerb,
    appLookVerb,
    galleryShootVerb,
    laneRemoveVerb,
    lanePruneInstallsVerb,
    opsReapVerb,
].map(widen)

/** The verbs a tree offers: an app sees every verb but the runtime's own; the runtime and a bare directory see everything. */
export const verbsFor = (tree: TreeKind): readonly AnyVerb[] => (tree === "app" ? ALL_VERBS.filter((verb) => verb.runtimeOnly !== true) : ALL_VERBS)
