import { explainVerb } from "./command/explain.js"
import { releaseAffectedVerb } from "./command/release/affected.js"
import { releasePublishVerb } from "./command/release/publish.js"
import { checkVerb } from "./command/check/check.js"
import { releaseBackMergeVerb } from "./command/release/back-merge.js"
import { releasePromoteVerb } from "./command/release/promote.js"
import { versionVerb } from "./command/version.js"
import { appAddVerb } from "./command/app/add.js"
import { appDaemonVerb } from "./command/app/daemon.js"
import { appCheckVerb } from "./command/app/check.js"
import { appArtifactVerb } from "./command/app/artifact.js"
import { appCiVerb } from "./command/app/ci.js"
import { appAuditVerb } from "./command/app/audit.js"
import { testUiAuditCloseVerb, testUiAuditVerb } from "./command/test/ui-audit.js"
import { testUiReviewVerb } from "./command/test/ui-review.js"
import { appDrawVerb } from "./command/app/draw.js"
import { appCoverageVerb } from "./command/app/coverage.js"
import { appDataVerb } from "./command/app/data.js"
import { appDataStandardVerb } from "./command/app/data-standard.js"
import { appDbVerb } from "./command/app/db.js"
import { appDesktopVerb } from "./command/app/desktop.js"
import { appEmitVerb } from "./command/app/emit.js"
import { appPushVerb } from "./command/app/push.js"
import { appReleaseVerb } from "./command/app/release.js"
import { appAutoReleaseVerb } from "./command/app/auto-release.js"
import { appScaffoldVerb } from "./command/app/scaffold.js"
import { appAlertsVerb } from "./command/app/alerts.js"
import { appImagesVerifyVerb } from "./command/app/images.js"
import { appSecretVerb } from "./command/app/secret.js"
import { appStackVerb } from "./command/app/stack.js"
import { appSlotVerb } from "./command/app/slot.js"
import { testWorldVerb } from "./command/test/world.js"
import { checkLooseningVerb } from "./command/check/loosening.js"
import { checkSecretsVerb } from "./command/check/secrets.js"
import { checkShapeVerb } from "./command/check/shape.js"
import { checkPinsVerb } from "./command/check/pins.js"
import { checkShapePickVerb } from "./command/check/shape-pick.js"
import { checkPublishShapeVerb } from "./command/check/publish-shape.js"
import { checkEsmDistVerb } from "./command/check/esm-dist.js"
import { checkJobVerb } from "./command/check/job.js"
import { checkHeavySitesVerb } from "./command/check/heavy-sites.js"
import { laneGcVerb } from "./command/lane/gc.js"
import { testUatVerb } from "./command/test/uat.js"
import { testLiveVerb } from "./command/test/live.js"
import { testContractVerb, testE2eVerb, testIntegrationVerb } from "./command/test/suites.js"
import { contextsAnatomyVerb } from "./command/contexts/anatomy.js"
import { contextsAnchorVerb } from "./command/contexts/anchor.js"
import { contextsComponentsVerb } from "./command/contexts/components.js"
import { hostTelegramVerb } from "./command/host/telegram.js"
import { hostBackupVerb } from "./command/host/backup.js"
import { hostGuardVerb } from "./command/host/guard.js"
import { hostUpVerb } from "./command/host/up.js"
import { hostDownVerb } from "./command/host/down.js"
import { hostInstallVerb } from "./command/host/install.js"
import { hostDoctorVerb } from "./command/host/doctor.js"
import { hostUninstallVerb } from "./command/host/uninstall.js"
import { hostExecVerb } from "./command/host/exec.js"
import { vpsDoctorVerb } from "./command/vps/doctor.js"
import { vpsPlanVerb } from "./command/vps/placement.js"
import { vpsExecVerb } from "./command/vps/exec.js"
import { vpsBootstrapVerb } from "./command/vps/bootstrap.js"
import { vpsAddVerb, vpsGrantVerb, vpsRevokeVerb } from "./command/vps/access.js"
import { vpsCloudflareVerb, vpsDomainVerb } from "./command/vps/domain.js"
import { vpsUpVerb } from "./command/vps/up.js"
import { vpsDownVerb } from "./command/vps/down.js"
import { vpsRestartVerb } from "./command/vps/restart.js"
import { vpsBuildKeyVerb } from "./command/vps/build-key.js"
import { vpsDeployKeyVerb, vpsSealVerb } from "./command/vps/seal.js"
import { hostConfigSetVerb } from "./command/host/config-set.js"
import { checkDnaVerb } from "./command/check/dna.js"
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
import { lanePullVerb } from "./command/lane/pull.js"
import { lanePullRunnerVerb } from "./command/lane/pull-runner.js"
import { lanePromoteVerb } from "./command/lane/promote.js"
import { laneHooksVerb } from "./command/lane/hooks.js"
import { laneRemoveVerb } from "./command/lane/remove.js"
import { lanePruneInstallsVerb } from "./command/lane/prune-installs.js"
import { laneReapVerb } from "./command/lane/reap.js"
import { laneCiWatchVerb } from "./command/lane/ci-watch.js"
import { laneGateVerb } from "./command/lane/gate.js"
import { laneBatchVerb } from "./command/lane/batch.js"
import { laneHotfixVerb } from "./command/lane/hotfix.js"
import { laneKillVerb } from "./command/lane/kill.js"
import { laneLockVerb } from "./command/lane/lock.js"
import { testGalleryVerb } from "./command/test/gallery.js"
import { testLookVerb } from "./command/test/look.js"
import { testShootVerb } from "./command/test/shoot.js"
import type { AnyVerb, TreeKind } from "./shared/verb.js"

// Each definition is widened once here; the registry is the only place that erases verb types.
const widen = (verb: object): AnyVerb => verb as AnyVerb

/** Every verb this build knows. */
export const ALL_VERBS: readonly AnyVerb[] = [
    versionVerb,
    explainVerb,
    releasePublishVerb,
    releaseAffectedVerb,
    checkVerb,
    checkJobVerb,
    releaseBackMergeVerb,
    releasePromoteVerb,
    appAddVerb,
    appCheckVerb,
    appDaemonVerb,
    appImagesVerifyVerb,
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
    checkShapePickVerb,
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
    contextsComponentsVerb,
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
    vpsPlanVerb,
    vpsExecVerb,
    vpsGrantVerb,
    vpsRevokeVerb,
    vpsBuildKeyVerb,
    vpsSealVerb,
    vpsDeployKeyVerb,
    vpsDomainVerb,
    vpsCloudflareVerb,
    hostConfigSetVerb,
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
    laneCiWatchVerb,
    lanePullVerb,
    lanePullRunnerVerb,
    lanePromoteVerb,
    laneGateVerb,
    laneBatchVerb,
    laneHotfixVerb,
    laneLockVerb,
    laneKillVerb,
    testGalleryVerb,
    testLookVerb,
    testShootVerb,
    laneRemoveVerb,
    lanePruneInstallsVerb,
    laneReapVerb,
].map(widen)

/** The verbs a tree offers: an app sees every verb but the runtime's own; the runtime and a bare directory see everything. */
export const verbsFor = (tree: TreeKind): readonly AnyVerb[] => (tree === "app" ? ALL_VERBS.filter((verb) => verb.runtimeOnly !== true) : ALL_VERBS)
