import { doctorVerb } from "./core/doctor.js"
import { explainVerb } from "./core/explain.js"
import { releaseAffectedVerb } from "./core/release/affected.js"
import { releasePublishVerb } from "./core/release/publish.js"
import { releasePushVerb } from "./core/release/push.js"
import { checkVerb } from "./core/release/gate.js"
import { releaseBackMergeVerb } from "./core/release/back-merge.js"
import { releasePromoteVerb } from "./core/release/promote.js"
import { versionVerb } from "./core/version.js"
import { appAddVerb } from "./core/app/add.js"
import { appCheckVerb } from "./core/app/check.js"
import { appArtifactVerb } from "./core/app/artifact.js"
import { appCiVerb } from "./core/app/ci.js"
import { appAuditVerb } from "./core/app/audit.js"
import { testUiAuditCloseVerb, testUiAuditVerb } from "./core/app/ui-audit.js"
import { testUiReviewVerb } from "./core/app/shape.js"
import { appDrawVerb } from "./command/app/draw.js"
import { appCoverageVerb } from "./core/app/coverage.js"
import { appDataVerb } from "./core/app/data.js"
import { appDataStandardVerb } from "./core/data/standard.js"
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
import { appSlotVerb } from "./core/app/slot.js"
import { testWorldVerb } from "./core/app/world.js"
import { checkLooseningVerb } from "./core/check/loosening.js"
import { checkSecretsVerb } from "./core/check/secrets.js"
import { checkShapeVerb } from "./core/check/shape.js"
import { checkPinsVerb } from "./core/check/pins.js"
import { checkPublishShapeVerb } from "./core/check/publish-shape.js"
import { checkEsmDistVerb } from "./core/check/esm-dist.js"
import { checkHeavySitesVerb } from "./core/check/heavy-sites.js"
import { laneGcVerb } from "./core/worktree/gc.js"
import { testUatVerb } from "./core/uat/run.js"
import { testLiveVerb } from "./core/test/live.js"
import { testContractVerb, testE2eVerb, testIntegrationVerb } from "./core/test/world.js"
import { contextsAnatomyVerb } from "./core/contexts/anatomy.js"
import { contextsAnchorVerb } from "./core/contexts/anchors-verb.js"
import { hostTelegramVerb } from "./core/connect/telegram.js"
import { hostBackupVerb } from "./core/host/backup.js"
import { hostGuardVerb } from "./core/host/guard.js"
import { hostUpVerb } from "./core/host/up.js"
import { hostDownVerb } from "./core/host/down.js"
import { hostInstallVerb } from "./core/host/install.js"
import { hostDoctorVerb } from "./core/host/doctor.js"
import { hostUninstallVerb } from "./core/host/uninstall.js"
import { hostExecVerb } from "./core/os/exec.js"
import { vpsDoctorVerb } from "./core/vps/read.js"
import { vpsScanVerb } from "./core/vps/install.js"
import { vpsImportVerb, vpsPlanVerb } from "./core/vps/placement.js"
import { vpsExecVerb } from "./core/vps/exec.js"
import { vpsBootstrapVerb } from "./core/vps/act.js"
import { vpsAddVerb, vpsGrantVerb, vpsRevokeVerb } from "./core/vps/access.js"
import { vpsCloudflareVerb, vpsDomainVerb } from "./core/vps/domain.js"
import { vpsUpVerb } from "./command/vps/up.js"
import { vpsDownVerb } from "./command/vps/down.js"
import { vpsRestartVerb } from "./command/vps/restart.js"
import { vpsBuildKeyVerb } from "./core/vps/build-key.js"
import { vpsDeployKeyVerb, vpsSealVerb } from "./core/vps/seal.js"
import { hostConfigSetVerb } from "./core/config/set.js"
import { configInitVerb } from "./core/config/init.js"
import { checkDnaVerb } from "./core/dna/check.js"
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
import { lanePullVerb } from "./core/dev/sync.js"
import { lanePullRunnerVerb } from "./core/dev/sync-runner.js"
import { lanePromoteVerb } from "./core/dev/promote.js"
import { laneHooksVerb } from "./core/lane/hooks.js"
import { laneIntoVerb } from "./core/lane/into.js"
import { laneRemoveVerb } from "./core/lane/remove.js"
import { lanePruneInstallsVerb } from "./core/lane/prune-installs.js"
import { laneReapVerb } from "./core/ops/reap.js"
import { laneCiWatchVerb } from "./core/lane/ci-watch.js"
import { laneGateVerb } from "./core/lane/gate.js"
import { laneBatchVerb } from "./core/lane/batch.js"
import { laneHotfixVerb } from "./core/hotfix/hotfix.js"
import { laneKillVerb } from "./command/lane/kill.js"
import { laneLockVerb } from "./command/lane/lock.js"
import { testLookVerb } from "./core/gallery/look.js"
import { testShootVerb } from "./core/gallery/shoot.js"
import type { AnyVerb, TreeKind } from "./shared/verb.js"

// Each definition is widened once here; the registry is the only place that erases verb types.
const widen = (verb: object): AnyVerb => verb as AnyVerb

/** Every verb this build knows. */
export const ALL_VERBS: readonly AnyVerb[] = [
    versionVerb,
    explainVerb,
    doctorVerb,
    releasePushVerb,
    releasePublishVerb,
    releaseAffectedVerb,
    checkVerb,
    releaseBackMergeVerb,
    releasePromoteVerb,
    appAddVerb,
    appCheckVerb,
    appArtifactVerb,
    appCiVerb,
    appCoverageVerb,
    appAuditVerb,
    testUiAuditVerb,
    testUiAuditCloseVerb,
    testUiReviewVerb,
    appDrawVerb,
    appDataVerb,
    appDataStandardVerb,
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
    testWorldVerb,
    checkLooseningVerb,
    checkSecretsVerb,
    checkShapeVerb,
    checkPinsVerb,
    checkPublishShapeVerb,
    checkEsmDistVerb,
    checkHeavySitesVerb,
    laneGcVerb,
    testUatVerb,
    testLiveVerb,
    testIntegrationVerb,
    testE2eVerb,
    testContractVerb,
    contextsAnatomyVerb,
    contextsAnchorVerb,
    hostTelegramVerb,
    hostGuardVerb,
    hostUpVerb,
    hostDownVerb,
    hostInstallVerb,
    hostDoctorVerb,
    hostUninstallVerb,
    hostBackupVerb,
    hostExecVerb,
    vpsDoctorVerb,
    vpsAddVerb,
    vpsBootstrapVerb,
    vpsUpVerb,
    vpsDownVerb,
    vpsRestartVerb,
    vpsImportVerb,
    vpsPlanVerb,
    vpsScanVerb,
    vpsExecVerb,
    vpsGrantVerb,
    vpsRevokeVerb,
    vpsBuildKeyVerb,
    vpsSealVerb,
    vpsDeployKeyVerb,
    vpsDomainVerb,
    vpsCloudflareVerb,
    hostConfigSetVerb,
    configInitVerb,
    checkDnaVerb,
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
    laneHooksVerb,
    laneIntoVerb,
    laneCiWatchVerb,
    lanePullVerb,
    lanePullRunnerVerb,
    lanePromoteVerb,
    laneGateVerb,
    laneBatchVerb,
    laneHotfixVerb,
    laneLockVerb,
    laneKillVerb,
    testLookVerb,
    testShootVerb,
    laneRemoveVerb,
    lanePruneInstallsVerb,
    laneReapVerb,
].map(widen)

/** The verbs a tree offers: an app sees every verb but the runtime's own; the runtime and a bare directory see everything. */
export const verbsFor = (tree: TreeKind): readonly AnyVerb[] => (tree === "app" ? ALL_VERBS.filter((verb) => verb.runtimeOnly !== true) : ALL_VERBS)
