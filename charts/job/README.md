# job

One generic Helm chart for the batch work of a StarCi app: seeds, backups and nightly runs.
Each one is its own release of this chart with its own values file.

## TL;DR

```console
helm install nivo-seed oci://ghcr.io/starci183/charts/job -f values-seed.yaml
```

## What it renders

| Object | When |
| --- | --- |
| Job (name gets `-<revision>` so upgrades never hit the immutable pod template) | `mode: job` |
| Job as a helm hook (`hook.events`, weight, delete policy) | `mode: job` + `hook.enabled` |
| CronJob (`schedule`, `timeZone`, `concurrencyPolicy`, history limits, ...) | `mode: cronjob` |
| ConfigMap / Secret of env vars (values-supplied only) | `envVarsCM` / `envVarsSecret` not empty |
| ExternalSecret (`external-secrets.io/v1`), target loaded with `envFrom` | `externalSecret.enabled` |
| ServiceAccount (`automountServiceAccountToken: false`) | `serviceAccount.create` (default on) |
| Role + RoleBinding | `rbac.create` (rules required) |
| PersistentVolumeClaim (kept on uninstall by default) | `persistence.enabled` without `existingClaim` |
| NetworkPolicy (deny inbound, egress open or DNS + `extraEgress`) | `networkPolicy.enabled` (default on) |
| Anything in `extraDeploy` | always |

Rules the chart enforces:

- **No default image**: `image.repository` and one of `image.tag`, `global.image.tag` or `image.digest` are required.
- **No generated secrets**: the chart never creates a password, key or token.
- **Hooks see their config**: with `hook.enabled`, the chart-rendered ConfigMap, Secret,
  ExternalSecret, ServiceAccount, Role and RoleBinding become hooks of the same events at
  `hook.weight - 1`, so a `pre-install` job already has its env and identity.
- A `pre-*` hook cannot use the chart PVC (it does not exist yet): the render fails and asks for
  `persistence.existingClaim`. A CronJob cannot be a hook. `restartPolicy` must be `OnFailure` or `Never`.

## Passing the app version down from an umbrella

A subchart cannot read its parent's `.Chart.AppVersion`: inside `{{ .Chart.AppVersion }}` of a subchart's values the
chart is the subchart itself. The supported way down is `global.image.tag`, which every release of this chart reads when
its own `image.tag` is empty:

```yaml
# umbrella values.yaml: one tag for every release of the app (set it from CI: --set global.image.tag=$APP_VERSION)
global:
  image:
    tag: 1.4.2
api:                       # alias of this chart
  image: {repository: nivo/api}
worker:                    # another alias, same tag
  image: {repository: nivo/worker}
```

`image.tag` is also evaluated as a template, so a release can compose its tag from a global value
(`tag: "v{{ .Values.global.image.tag }}"`) or from any other global (`global.appVersion`). Precedence: `image.digest`
(pins the image, the tag is ignored), then `image.tag`, then `global.image.tag`. With none of them the render fails;
the chart never falls back to its own `appVersion`, which is not the app's.

## Example: a post-install seed

```yaml
# values-seed.yaml
image:
  registry: registry.starci.org
  repository: nivo/api
  tag: 1.4.2
  pullSecrets: [registry-starci-org]
component: seed
partOf: nivo
command: [node, dist/seed.js]
hook:
  enabled: true
  events: post-install
envFromSecrets: [nivo-api-db]
backoffLimit: 1
activeDeadlineSeconds: 600
```

## Example: a nightly database backup

```yaml
# values-backup.yaml
mode: cronjob
image:
  registry: registry.starci.org
  repository: platform/pg-backup
  tag: 16.4-1
  pullSecrets: [registry-starci-org]
component: backup
partOf: nivo
cronjob:
  schedule: "0 2 * * *"
  timeZone: Asia/Ho_Chi_Minh
command: [sh, -c]
args: ['pg_dump "$DATABASE_URL" | gzip > /backup/nivo-$(date +%F).sql.gz']
externalSecret:
  enabled: true
  secretStoreRef: {name: vault}
  data:
    - secretKey: DATABASE_URL
      remoteRef: {key: nivo/api, property: database_url}
persistence:
  enabled: true
  size: 20Gi
networkPolicy:
  allowExternalEgress: false
  extraEgress:
    - to: [{namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: databases}}}]
      ports: [{port: 5432}]
```

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                       | Value  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                      | `""`   |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                   | `[]`   |
| `global.image.tag`                                    | Tag every release of this chart uses when its own `image.tag` is empty. An umbrella sets it once for all its releases (and a subchart cannot read the parent's `.Chart.AppVersion`, so this is the supported way to pass it down) | `""`   |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                              | `""`   |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections to Openshift restricted-v2 SCC (auto, force, disabled)                                                                                                                                         | `auto` |

### Common parameters

| Name                | Description                                                                                               | Value |
| ------------------- | --------------------------------------------------------------------------------------------------------- | ----- |
| `kubeVersion`       | Override Kubernetes version                                                                               | `""`  |
| `nameOverride`      | String to partially override the app.kubernetes.io/name label (defaults to the chart name)                | `""`  |
| `fullnameOverride`  | String to fully override the resource names (defaults to the release name)                                | `""`  |
| `namespaceOverride` | String to fully override common.names.namespace                                                           | `""`  |
| `component`         | Value of the app.kubernetes.io/component label (e.g. seed, backup, nightly)                               | `job` |
| `partOf`            | Value of the app.kubernetes.io/part-of label: the app this job belongs to (e.g. nivo). Omitted when empty | `""`  |
| `commonLabels`      | Labels to add to all deployed objects                                                                     | `{}`  |
| `commonAnnotations` | Annotations to add to all deployed objects                                                                | `{}`  |
| `extraDeploy`       | Array of extra objects to deploy with the release (evaluated as a template)                               | `[]`  |

### Workload parameters

| Name                                                | Description                                                                                                                                              | Value                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `mode`                                              | What to render: `job` (one run per install/upgrade, or a helm hook) or `cronjob` (scheduled)                                                             | `job`                                 |
| `image.registry`                                    | Image registry (e.g. registry.starci.org)                                                                                                                | `""`                                  |
| `image.repository`                                  | Image repository (e.g. nivo/api). Required                                                                                                               | `""`                                  |
| `image.tag`                                         | Image tag, evaluated as a template; empty falls back to `global.image.tag`. One of image.tag, global.image.tag or image.digest is required               | `""`                                  |
| `image.digest`                                      | Image digest in the way sha256:aa.... Overrides the tag                                                                                                  | `""`                                  |
| `image.pullPolicy`                                  | Image pull policy                                                                                                                                        | `IfNotPresent`                        |
| `image.pullSecrets`                                 | Image pull secret names (e.g. registry-starci-org)                                                                                                       | `[]`                                  |
| `command`                                           | Container command                                                                                                                                        | `[]`                                  |
| `args`                                              | Container args                                                                                                                                           | `[]`                                  |
| `restartPolicy`                                     | Pod restart policy: OnFailure or Never                                                                                                                   | `OnFailure`                           |
| `backoffLimit`                                      | Retries before the Job is marked failed                                                                                                                  | `2`                                   |
| `activeDeadlineSeconds`                             | Max seconds a Job may run (empty for no limit)                                                                                                           | `""`                                  |
| `ttlSecondsAfterFinished`                           | Seconds before a finished Job is garbage collected (empty to keep it)                                                                                    | `86400`                               |
| `parallelism`                                       | Pods running in parallel (empty for the Kubernetes default)                                                                                              | `""`                                  |
| `completions`                                       | Successful pods needed (empty for the Kubernetes default)                                                                                                | `""`                                  |
| `appendRevision`                                    | mode=job without a hook: suffix the Job name with the release revision, so an upgrade creates a new Job instead of failing on the immutable pod template | `true`                                |
| `cronjob.schedule`                                  | Cron schedule. Required in cronjob mode (e.g. "0 2 * * *")                                                                                               | `""`                                  |
| `cronjob.timeZone`                                  | IANA time zone of the schedule (e.g. Asia/Ho_Chi_Minh)                                                                                                   | `""`                                  |
| `cronjob.concurrencyPolicy`                         | Allow, Forbid or Replace                                                                                                                                 | `Forbid`                              |
| `cronjob.suspend`                                   | Suspend future runs                                                                                                                                      | `false`                               |
| `cronjob.successfulJobsHistoryLimit`                | Finished Jobs to keep                                                                                                                                    | `3`                                   |
| `cronjob.failedJobsHistoryLimit`                    | Failed Jobs to keep                                                                                                                                      | `1`                                   |
| `cronjob.startingDeadlineSeconds`                   | Seconds a missed run may still start (empty for no deadline)                                                                                             | `""`                                  |
| `hook.enabled`                                      | Render the Job as a helm hook                                                                                                                            | `false`                               |
| `hook.events`                                       | Comma-separated hook events (e.g. post-install, pre-upgrade)                                                                                             | `post-install`                        |
| `hook.weight`                                       | Hook weight of the Job                                                                                                                                   | `0`                                   |
| `hook.deletePolicy`                                 | Hook delete policy                                                                                                                                       | `before-hook-creation,hook-succeeded` |
| `extraEnvVars`                                      | Array of extra environment variables (full EnvVar objects, evaluated as a template)                                                                      | `[]`                                  |
| `podInfoEnvVars`                                    | Inject POD_NAME, POD_NAMESPACE, POD_UID and NODE_NAME from the downward API                                                                              | `true`                                |
| `envVarsCM`                                         | Map of plain environment variables rendered into a ConfigMap and loaded with envFrom                                                                     | `{}`                                  |
| `envVarsSecret`                                     | Map of secret environment variables rendered into a Secret. Prefer existing secrets or externalSecret                                                    | `{}`                                  |
| `extraEnvVarsCM`                                    | Name of an existing ConfigMap with extra environment variables                                                                                           | `""`                                  |
| `extraEnvVarsSecret`                                | Name of an existing Secret with extra environment variables                                                                                              | `""`                                  |
| `envFromConfigMaps`                                 | List of existing ConfigMap names loaded with envFrom                                                                                                     | `[]`                                  |
| `envFromSecrets`                                    | List of existing Secret names loaded with envFrom                                                                                                        | `[]`                                  |
| `extraEnvFrom`                                      | Extra raw envFrom entries (evaluated as a template)                                                                                                      | `[]`                                  |
| `resourcesPreset`                                   | Set container resources according to one common preset (none, nano, micro, small, medium, large, xlarge, 2xlarge). Ignored if resources is set           | `nano`                                |
| `resources`                                         | Set container requests and limits (essential for production workloads)                                                                                   | `{}`                                  |
| `podSecurityContext.enabled`                        | Enable pods' Security Context                                                                                                                            | `true`                                |
| `podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                       | `OnRootMismatch`                      |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                           | `[]`                                  |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                              | `[]`                                  |
| `podSecurityContext.fsGroup`                        | Set pod's Security Context fsGroup                                                                                                                       | `1001`                                |
| `podSecurityContext.seccompProfile.type`            | Set pod's seccomp profile                                                                                                                                | `RuntimeDefault`                      |
| `containerSecurityContext.enabled`                  | Enable containers' Security Context                                                                                                                      | `true`                                |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                         | `{}`                                  |
| `containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser                                                                                                               | `1001`                                |
| `containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                              | `1001`                                |
| `containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                            | `true`                                |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                              | `false`                               |
| `containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem (an emptyDir is mounted at /tmp)                                                                 | `true`                                |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                | `false`                               |
| `containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                       | `["ALL"]`                             |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                         | `RuntimeDefault`                      |
| `tmpDir.sizeLimit`                                  | Size limit of the emptyDir mounted at /tmp (empty for no limit)                                                                                          | `""`                                  |
| `automountServiceAccountToken`                      | Mount the ServiceAccount token in the pod (needed when the job calls the Kubernetes API)                                                                 | `false`                               |
| `hostAliases`                                       | Pod host aliases                                                                                                                                         | `[]`                                  |
| `jobAnnotations`                                    | Annotations for the Job or CronJob                                                                                                                       | `{}`                                  |
| `podLabels`                                         | Extra labels for pods                                                                                                                                    | `{}`                                  |
| `podAnnotations`                                    | Annotations for pods                                                                                                                                     | `{}`                                  |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                      | `""`                                  |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                 | `""`                                  |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                | `""`                                  |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set                                                                                                    | `""`                                  |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set                                                                                                 | `[]`                                  |
| `affinity`                                          | Affinity for pod assignment (overrides the presets)                                                                                                      | `{}`                                  |
| `nodeSelector`                                      | Node labels for pod assignment                                                                                                                           | `{}`                                  |
| `tolerations`                                       | Tolerations for pod assignment                                                                                                                           | `[]`                                  |
| `topologySpreadConstraints`                         | Topology Spread Constraints for pod assignment                                                                                                           | `[]`                                  |
| `priorityClassName`                                 | Pod priority class name                                                                                                                                  | `""`                                  |
| `terminationGracePeriodSeconds`                     | Seconds the pod needs to terminate gracefully                                                                                                            | `""`                                  |
| `initContainers`                                    | Extra init containers (evaluated as a template)                                                                                                          | `[]`                                  |
| `sidecars`                                          | Extra sidecar containers (evaluated as a template). Prefer native sidecars (initContainers with restartPolicy Always) so the Job can complete            | `[]`                                  |
| `extraVolumes`                                      | Extra volumes for the pod                                                                                                                                | `[]`                                  |
| `extraVolumeMounts`                                 | Extra volume mounts for the main container                                                                                                               | `[]`                                  |

### Persistence parameters

| Name                         | Description                                                                           | Value               |
| ---------------------------- | ------------------------------------------------------------------------------------- | ------------------- |
| `persistence.enabled`        | Mount a persistent volume                                                             | `false`             |
| `persistence.existingClaim`  | Use an existing PVC instead of creating one                                           | `""`                |
| `persistence.storageClass`   | PVC storage class (`-` disables dynamic provisioning)                                 | `""`                |
| `persistence.accessModes`    | PVC access modes                                                                      | `["ReadWriteOnce"]` |
| `persistence.size`           | PVC size                                                                              | `8Gi`               |
| `persistence.mountPath`      | Mount path in the container                                                           | `/backup`           |
| `persistence.subPath`        | Sub path of the volume to mount                                                       | `""`                |
| `persistence.annotations`    | PVC annotations                                                                       | `{}`                |
| `persistence.selector`       | Selector to match an existing Persistent Volume                                       | `{}`                |
| `persistence.dataSource`     | Custom PVC data source                                                                | `{}`                |
| `persistence.resourcePolicy` | `keep` leaves the PVC (and your backups) in place on helm uninstall; empty deletes it | `keep`              |

### Secrets parameters

| Name                                   | Description                                                                | Value                |
| -------------------------------------- | -------------------------------------------------------------------------- | -------------------- |
| `externalSecret.enabled`               | Create an ExternalSecret and load its target secret into the container env | `false`              |
| `externalSecret.refreshInterval`       | How often ESO re-reads the provider                                        | `1h`                 |
| `externalSecret.secretStoreRef.name`   | SecretStore or ClusterSecretStore name. Required                           | `""`                 |
| `externalSecret.secretStoreRef.kind`   | `SecretStore` or `ClusterSecretStore`                                      | `ClusterSecretStore` |
| `externalSecret.target.name`           | Target Secret name (defaults to `<fullname>-external`)                     | `""`                 |
| `externalSecret.target.creationPolicy` | Target creation policy                                                     | `Owner`              |
| `externalSecret.target.template`       | Target template                                                            | `{}`                 |
| `externalSecret.data`                  | Explicit key mapping                                                       | `[]`                 |
| `externalSecret.dataFrom`              | Bulk extraction                                                            | `[]`                 |

### RBAC and network parameters

| Name                                          | Description                                                                               | Value   |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- | ------- |
| `serviceAccount.create`                       | Create a ServiceAccount for this job                                                      | `true`  |
| `serviceAccount.name`                         | ServiceAccount name (defaults to the fullname when created, `default` otherwise)          | `""`    |
| `serviceAccount.annotations`                  | Annotations for the ServiceAccount                                                        | `{}`    |
| `serviceAccount.automountServiceAccountToken` | Automount the token on the ServiceAccount                                                 | `false` |
| `rbac.create`                                 | Create a Role and RoleBinding for the ServiceAccount                                      | `false` |
| `rbac.rules`                                  | Role rules                                                                                | `[]`    |
| `networkPolicy.enabled`                       | Create a NetworkPolicy                                                                    | `true`  |
| `networkPolicy.allowExternalEgress`           | Allow the pod to reach any destination. When false only DNS and `extraEgress` are allowed | `true`  |
| `networkPolicy.extraEgress`                   | Extra egress rules (evaluated as a template)                                              | `[]`    |
| `networkPolicy.extraIngress`                  | Extra ingress rules (evaluated as a template); none by default                            | `[]`    |
