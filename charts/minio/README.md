<!--- app-name: MinIO&reg; -->

# StarCi Helm chart for MinIO(R)

MinIO(R) S3-compatible object storage, deployed as one standalone StatefulSet, with an optional `mc` provisioning Job for buckets, policies, groups and users.
The chart follows the layout and the values of the [Bitnami MinIO(R) chart](https://github.com/bitnami/charts/tree/main/bitnami/minio) and is built on the [Bitnami `common` library chart](https://github.com/bitnami/charts/tree/main/bitnami/common).

## TL;DR

```console
kubectl create secret generic my-minio-auth --from-literal=root-user=admin --from-literal=root-password='<choose-one>'
helm install my-release oci://ghcr.io/starci183/charts/minio --set auth.existingSecret=my-minio-auth
```

## Introduction

This chart bootstraps one [MinIO(R)](https://min.io) server on [Kubernetes](https://kubernetes.io) using [Helm](https://helm.sh).
The server image is [`ghcr.io/starci183/minio`](https://github.com/starci183/minio) (entrypoint `minio`, uid/gid 10001, data in `/data`); the provisioning Job uses [`ghcr.io/starci183/mc`](https://github.com/starci183/mc) (Alpine, busybox `sh`, uid 10001).

Differences from the Bitnami chart:

- **Standalone only.** `mode`, `statefulset.*` (zones, drives), autoscaling, ingress, TLS generation, the separate console Deployment and `defaultBuckets` are gone. `replicaCount` is 0 or 1. The server always runs as a StatefulSet with one PVC template (`data`), even standalone.
- **Image contract.** The container runs `minio server <persistence.mountPath> --address :9000 --console-address :9001` as uid 10001 with a read-only root filesystem. The embedded console is switched with `console.enabled` (`MINIO_BROWSER`) and exposed as `tcp-console` on the same Service.
- **Credentials.** Root user and password are read from `auth.existingSecret` (keys `root-user` / `root-password`) and given to MinIO as `MINIO_ROOT_USER_FILE` / `MINIO_ROOT_PASSWORD_FILE` (default) or `secretKeyRef` env.
- **Provisioning Job.** Same values as Bitnami (`policies`, `groups`, `buckets` with `region`, `versioning`, `withLock`, `lifecycle`, `quota`, `tags`, plus `config` and `extraCommands`), rewritten in POSIX `sh` for the `mc` image. Additions: `buckets[].policy` (`mc anonymous set none|download|upload|public`) and `waitTimeout` (the Job waits with `mc ready` instead of a `wait-for-port` init container). `provisioning.users` (plain passwords in values) is removed: users come only from `provisioning.usersExistingSecrets`. The server is restarted only when `provisioning.config` is set. `versioning` defaults to `Unchanged` (Bitnami: `Suspended`).
- **Prefix-scoped anonymous access.** `buckets[].anonymous` is a list of `{prefix, access}` (`none|download|upload|public`): `mc anonymous set <access> <alias>/<bucket>/<prefix>/`. The prefix is normalised to end in `/`, so the policy covers `<prefix>/*` and never a sibling such as `<prefix>-x`. `buckets[].policy` stays the whole-bucket switch.
- **Statics from an image path.** `provisioning.statics` uploads the static files an app image carries (a built web app, docs): an init container of the app's own image copies `path` into a shared emptyDir (`cp -R <path>/. /statics/<name>`, or the entry's `command` for an image without `cp`), then the Job runs `mc mirror --overwrite` to `<bucket>/<prefix>`. It runs after the buckets and policies on every install and upgrade; `remove: true` also deletes objects under the prefix the image no longer has (a prefix is then required); `cacheControl` sets the `Cache-Control` of every object. The image tag is a template and falls back to `global.image.tag`, so an umbrella passes the app version once (see below). The init container runs as uid 10001 with a read-only root, so the copied files must be readable by it.
- **Metrics** are native: `MINIO_PROMETHEUS_AUTH_TYPE=public` by default and the ServiceMonitor scrapes `/minio/v2/metrics/cluster` and `/minio/v2/metrics/node` on `tcp-api`. No exporter sidecar.
- **volumePermissions** reuses the MinIO image (busybox `chown`) and runs as root; disabled by default.

## Prerequisites

- Kubernetes 1.23+
- Helm 3.8.0+
- PV provisioner support in the underlying infrastructure
- A Secret holding the root user and password

## Credentials: existingSecret only

This chart never generates, stores or prints a password or key. There is no `auth.rootPassword` value, no `provisioning.users[].password` and no chart-made Secret.
With `auth.existingSecret` empty, rendering fails with:

```text
minio: auth.existingSecret is required; this chart never generates passwords.
```

Provisioned users come from existing Secrets too (`provisioning.usersExistingSecrets`): every key of every Secret is one file with `username=`, `password=`, `disabled=`, `policies=` and `setPolicies=` lines.

## Example: a public statics bucket

```yaml
# umbrella values.yaml
global:
  image:
    tag: 1.4.2            # the app version, handed to every image of the app
minio:
  auth: {existingSecret: nivo-minio}
  provisioning:
    enabled: true
    buckets:
      - name: site
        anonymous:
          - {prefix: web/, access: download}   # only site/web/* is public
    statics:
      - name: web
        bucket: site
        prefix: web
        path: /app/out
        remove: true
        cacheControl: public, max-age=31536000, immutable
        image:
          registry: registry.starci.org
          repository: nivo/web
          pullSecrets: [registry-starci-org]   # tag: empty = global.image.tag
```

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                                                                                                                                                         | Value   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                                                                                                                                                        | `""`    |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                                                                                                                                                     | `[]`    |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                                                                                                                                                                | `""`    |
| `global.image.tag`                                    | Tag a `provisioning.statics` image uses when its own `image.tag` is empty (the app version an umbrella chart hands to every image of the app). Never applied to the MinIO(R) or mc images                                                                                                                                                                           | `""`    |
| `global.security.allowInsecureImages`                 | Allows skipping image verification                                                                                                                                                                                                                                                                                                                                  | `false` |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections of the deployment to make them compatible with Openshift restricted-v2 SCC: remove runAsUser, runAsGroup and fsGroup and let the platform use their allowed default IDs. Possible values: auto (apply if the detected running cluster is Openshift), force (perform the adaptation always), disabled (do not perform adaptation) | `auto`  |

### Common parameters

| Name                     | Description                                                                                  | Value           |
| ------------------------ | -------------------------------------------------------------------------------------------- | --------------- |
| `nameOverride`           | String to partially override common.names.fullname template (will maintain the release name) | `""`            |
| `namespaceOverride`      | String to fully override common.names.namespace                                              | `""`            |
| `fullnameOverride`       | String to fully override common.names.fullname template                                      | `""`            |
| `commonLabels`           | Labels to add to all deployed objects                                                        | `{}`            |
| `commonAnnotations`      | Annotations to add to all deployed objects                                                   | `{}`            |
| `kubeVersion`            | Force target Kubernetes version (using Helm capabilities if not set)                         | `""`            |
| `apiVersions`            | Override Kubernetes API versions reported by .Capabilities                                   | `[]`            |
| `clusterDomain`          | Default Kubernetes cluster domain                                                            | `cluster.local` |
| `extraDeploy`            | Array of extra objects to deploy with the release                                            | `[]`            |
| `diagnosticMode.enabled` | Enable diagnostic mode (all probes will be disabled and the command will be overridden)      | `false`         |
| `diagnosticMode.command` | Command to override all containers in the statefulset                                        | `["sleep"]`     |
| `diagnosticMode.args`    | Args to override all containers in the statefulset                                           | `["infinity"]`  |

### MinIO&reg; parameters

| Name                         | Description                                                                                                         | Value                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `image.registry`             | MinIO&reg; image registry                                                                                           | `ghcr.io`                                                                 |
| `image.repository`           | MinIO&reg; image repository                                                                                         | `starci183/minio`                                                         |
| `image.tag`                  | MinIO&reg; image tag (immutable tags are recommended)                                                               | `RELEASE.2025-10-15T17-29-55Z-starci.1`                                   |
| `image.digest`               | MinIO&reg; image digest in the way sha256:aa.... Please note this parameter, if set, will override the tag          | `sha256:ec6dfba54eaa8e0d77bed9e7c6d86df90ad341f914ecfd3d613f0f811155f40f` |
| `image.pullPolicy`           | Image pull policy                                                                                                   | `IfNotPresent`                                                            |
| `image.pullSecrets`          | Specify docker-registry secret names as an array                                                                    | `[]`                                                                      |
| `image.debug`                | Unused by this image (kept for Bitnami values compatibility)                                                        | `false`                                                                   |
| `auth.existingSecret`        | Existing secret with the root credentials (REQUIRED, the chart never generates one)                                 | `""`                                                                      |
| `auth.rootUserSecretKey`     | Key where the MINIO_ROOT_USER username is being stored inside the existing secret `auth.existingSecret`             | `root-user`                                                               |
| `auth.rootPasswordSecretKey` | Key where the MINIO_ROOT_PASSWORD password is being stored inside the existing secret `auth.existingSecret`         | `root-password`                                                           |
| `auth.usePasswordFiles`      | Mount credentials as files (MINIO_ROOT_USER_FILE / MINIO_ROOT_PASSWORD_FILE) instead of using environment variables | `true`                                                                    |
| `console.enabled`            | Enable the embedded MinIO&reg; Console (`MINIO_BROWSER`)                                                            | `true`                                                                    |
| `extraEnvVars`               | Extra environment variables to be set on MinIO&reg; container                                                       | `[]`                                                                      |
| `extraEnvVarsCM`             | ConfigMap with extra environment variables                                                                          | `""`                                                                      |
| `extraEnvVarsSecret`         | Secret with extra environment variables                                                                             | `""`                                                                      |
| `command`                    | Default container command (useful when using custom images). Use array form                                         | `[]`                                                                      |
| `args`                       | Default container args (useful when using custom images). Use array form                                            | `[]`                                                                      |

### MinIO&reg; StatefulSet parameters

| Name                                                | Description                                                                                                                                                                                                       | Value            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `replicaCount`                                      | Number of MinIO&reg; pods. Only 0 or 1 is supported (standalone only)                                                                                                                                             | `1`              |
| `schedulerName`                                     | Specifies the schedulerName, if it's nil uses kube-scheduler                                                                                                                                                      | `""`             |
| `terminationGracePeriodSeconds`                     | In seconds, time the given to the MinIO pod needs to terminate gracefully                                                                                                                                         | `""`             |
| `updateStrategy.type`                               | MinIO&reg; statefulset update strategy type                                                                                                                                                                       | `RollingUpdate`  |
| `automountServiceAccountToken`                      | Mount Service Account token in pod                                                                                                                                                                                | `false`          |
| `hostAliases`                                       | MinIO&reg; pod host aliases                                                                                                                                                                                       | `[]`             |
| `containerPorts.api`                                | MinIO&reg; container port to open for MinIO&reg; API                                                                                                                                                              | `9000`           |
| `containerPorts.console`                            | MinIO&reg; container port to open for MinIO&reg; Console                                                                                                                                                          | `9001`           |
| `podSecurityContext.enabled`                        | Enable pod Security Context                                                                                                                                                                                       | `true`           |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                                                                    | `[]`             |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                                                                       | `[]`             |
| `podSecurityContext.fsGroup`                        | Group ID for the container (minio group of the image is 10001)                                                                                                                                                    | `10001`          |
| `podSecurityContext.fsGroupChangePolicy`            | When K8s should preform chown on attached volumes                                                                                                                                                                 | `OnRootMismatch` |
| `podSecurityContext.seccompProfile.type`            | Set pod's Security Context seccomp profile                                                                                                                                                                        | `RuntimeDefault` |
| `containerSecurityContext.enabled`                  | Enabled containers' Security Context                                                                                                                                                                              | `true`           |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                                                                  | `{}`             |
| `containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser (minio user of the image is 10001)                                                                                                                                     | `10001`          |
| `containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                                                                                       | `10001`          |
| `containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                                                                                     | `true`           |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                                                                       | `false`          |
| `containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem                                                                                                                                                           | `true`           |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                                                                         | `false`          |
| `containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                                                                                | `["ALL"]`        |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                                                                  | `RuntimeDefault` |
| `podLabels`                                         | Extra labels for MinIO&reg; pods                                                                                                                                                                                  | `{}`             |
| `podAnnotations`                                    | Annotations for MinIO&reg; pods                                                                                                                                                                                   | `{}`             |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                               | `""`             |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                          | `soft`           |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                         | `""`             |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set.                                                                                                                                                            | `""`             |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set.                                                                                                                                                         | `[]`             |
| `affinity`                                          | Affinity for pod assignment. Evaluated as a template.                                                                                                                                                             | `{}`             |
| `nodeSelector`                                      | Node labels for pod assignment. Evaluated as a template.                                                                                                                                                          | `{}`             |
| `tolerations`                                       | Tolerations for pod assignment. Evaluated as a template.                                                                                                                                                          | `[]`             |
| `topologySpreadConstraints`                         | Topology Spread Constraints for MinIO&reg; pods assignment spread across your cluster among failure-domains                                                                                                       | `[]`             |
| `priorityClassName`                                 | MinIO&reg; pods' priorityClassName                                                                                                                                                                                | `""`             |
| `runtimeClassName`                                  | Name of the runtime class to be used by MinIO&reg; pods'                                                                                                                                                          | `""`             |
| `resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if resources is set (resources is recommended for production). | `micro`          |
| `resources`                                         | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                                 | `{}`             |
| `livenessProbe.enabled`                             | Enable livenessProbe (GET /minio/health/live)                                                                                                                                                                     | `true`           |
| `livenessProbe.initialDelaySeconds`                 | Initial delay seconds for livenessProbe                                                                                                                                                                           | `5`              |
| `livenessProbe.periodSeconds`                       | Period seconds for livenessProbe                                                                                                                                                                                  | `5`              |
| `livenessProbe.timeoutSeconds`                      | Timeout seconds for livenessProbe                                                                                                                                                                                 | `5`              |
| `livenessProbe.failureThreshold`                    | Failure threshold for livenessProbe                                                                                                                                                                               | `5`              |
| `livenessProbe.successThreshold`                    | Success threshold for livenessProbe                                                                                                                                                                               | `1`              |
| `readinessProbe.enabled`                            | Enable readinessProbe (GET /minio/health/ready)                                                                                                                                                                   | `true`           |
| `readinessProbe.initialDelaySeconds`                | Initial delay seconds for readinessProbe                                                                                                                                                                          | `5`              |
| `readinessProbe.periodSeconds`                      | Period seconds for readinessProbe                                                                                                                                                                                 | `5`              |
| `readinessProbe.timeoutSeconds`                     | Timeout seconds for readinessProbe                                                                                                                                                                                | `1`              |
| `readinessProbe.failureThreshold`                   | Failure threshold for readinessProbe                                                                                                                                                                              | `5`              |
| `readinessProbe.successThreshold`                   | Success threshold for readinessProbe                                                                                                                                                                              | `1`              |
| `startupProbe.enabled`                              | Enable startupProbe                                                                                                                                                                                               | `false`          |
| `startupProbe.initialDelaySeconds`                  | Initial delay seconds for startupProbe                                                                                                                                                                            | `0`              |
| `startupProbe.periodSeconds`                        | Period seconds for startupProbe                                                                                                                                                                                   | `10`             |
| `startupProbe.timeoutSeconds`                       | Timeout seconds for startupProbe                                                                                                                                                                                  | `5`              |
| `startupProbe.failureThreshold`                     | Failure threshold for startupProbe                                                                                                                                                                                | `60`             |
| `startupProbe.successThreshold`                     | Success threshold for startupProbe                                                                                                                                                                                | `1`              |
| `customLivenessProbe`                               | Override default liveness probe                                                                                                                                                                                   | `{}`             |
| `customReadinessProbe`                              | Override default readiness probe                                                                                                                                                                                  | `{}`             |
| `customStartupProbe`                                | Override default startup probe                                                                                                                                                                                    | `{}`             |
| `lifecycleHooks`                                    | for the MinIO&reg container(s) to automate configuration before or after startup                                                                                                                                  | `{}`             |
| `extraVolumes`                                      | Optionally specify extra list of additional volumes for MinIO&reg; pods                                                                                                                                           | `[]`             |
| `extraVolumeMounts`                                 | Optionally specify extra list of additional volumeMounts for MinIO&reg; container(s)                                                                                                                              | `[]`             |
| `initContainers`                                    | Add additional init containers to the MinIO&reg; pods                                                                                                                                                             | `[]`             |
| `sidecars`                                          | Add additional sidecar containers to the MinIO&reg; pods                                                                                                                                                          | `[]`             |
| `pdb.create`                                        | Enable/disable a Pod Disruption Budget creation                                                                                                                                                                   | `true`           |
| `pdb.minAvailable`                                  | Minimum number/percentage of pods that must still be available after the eviction                                                                                                                                 | `""`             |
| `pdb.maxUnavailable`                                | Maximum number/percentage of pods that may be made unavailable after the eviction. Defaults to `1` if both `pdb.minAvailable` and `pdb.maxUnavailable` are empty.                                                 | `""`             |

### Init Container Parameters

| Name                                                        | Description                                                                                                                                                                                                                                           | Value   |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `volumePermissions.enabled`                                 | Enable init container that changes the owner/group of the PV mount point to `runAsUser:fsGroup`                                                                                                                                                       | `false` |
| `volumePermissions.resourcesPreset`                         | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if volumePermissions.resources is set (volumePermissions.resources is recommended for production). | `nano`  |
| `volumePermissions.resources`                               | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                                                                     | `{}`    |
| `volumePermissions.containerSecurityContext.seLinuxOptions` | Set SELinux options in container                                                                                                                                                                                                                      | `{}`    |
| `volumePermissions.containerSecurityContext.runAsUser`      | Set init container's Security Context runAsUser                                                                                                                                                                                                       | `0`     |

### MinIO&reg; Traffic exposure parameters

| Name                                    | Description                                                                                                   | Value       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------- |
| `service.type`                          | MinIO&reg; service type                                                                                       | `ClusterIP` |
| `service.ports.api`                     | MinIO&reg; API service port                                                                                   | `9000`      |
| `service.ports.console`                 | MinIO&reg; Console service port                                                                               | `9001`      |
| `service.nodePorts.api`                 | Specify the MinIO&reg API nodePort value for the LoadBalancer and NodePort service types                      | `""`        |
| `service.nodePorts.console`             | Specify the MinIO&reg Console nodePort value for the LoadBalancer and NodePort service types                  | `""`        |
| `service.clusterIP`                     | Service Cluster IP                                                                                            | `""`        |
| `service.loadBalancerIP`                | loadBalancerIP if service type is `LoadBalancer` (optional, cloud specific)                                   | `""`        |
| `service.loadBalancerClass`             | Load balancer class if service type is `LoadBalancer`                                                         | `""`        |
| `service.loadBalancerSourceRanges`      | Addresses that are allowed when service is LoadBalancer                                                       | `[]`        |
| `service.externalTrafficPolicy`         | Enable client source IP preservation                                                                          | `Cluster`   |
| `service.extraPorts`                    | Extra ports to expose in the service (normally used with the `sidecar` value)                                 | `[]`        |
| `service.annotations`                   | Annotations for MinIO&reg; service                                                                            | `{}`        |
| `service.sessionAffinity`               | Session Affinity for Kubernetes service, can be "None" or "ClientIP"                                          | `None`      |
| `service.sessionAffinityConfig`         | Additional settings for the sessionAffinity                                                                   | `{}`        |
| `service.headless.annotations`          | Annotations for the headless service                                                                          | `{}`        |
| `networkPolicy.enabled`                 | Enable creation of NetworkPolicy resources                                                                    | `true`      |
| `networkPolicy.allowExternal`           | The Policy model to apply                                                                                     | `true`      |
| `networkPolicy.allowExternalEgress`     | Allow the pod to access any range of port and all destinations.                                               | `true`      |
| `networkPolicy.addExternalClientAccess` | Allow access from pods with client label set to "true". Ignored if `networkPolicy.allowExternal` is true.     | `true`      |
| `networkPolicy.extraIngress`            | Add extra ingress rules to the NetworkPolicy                                                                  | `[]`        |
| `networkPolicy.extraEgress`             | Add extra egress rules to the NetworkPolicy                                                                   | `[]`        |
| `networkPolicy.ingressPodMatchLabels`   | Labels to match to allow traffic from other pods. Ignored if `networkPolicy.allowExternal` is true.           | `{}`        |
| `networkPolicy.ingressNSMatchLabels`    | Labels to match to allow traffic from other namespaces. Ignored if `networkPolicy.allowExternal` is true.     | `{}`        |
| `networkPolicy.ingressNSPodMatchLabels` | Pod labels to match to allow traffic from other namespaces. Ignored if `networkPolicy.allowExternal` is true. | `{}`        |

### MinIO&reg; Persistence parameters

| Name                                               | Description                                                                    | Value               |
| -------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------- |
| `persistence.enabled`                              | Enable MinIO&reg; data persistence using PVC. If false, use emptyDir           | `true`              |
| `persistence.storageClass`                         | PVC Storage Class for MinIO&reg; data volume                                   | `""`                |
| `persistence.mountPath`                            | Data volume mount path (served by `minio server <mountPath>`)                  | `/data`             |
| `persistence.subPath`                              | The subdirectory of the volume to mount to                                     | `""`                |
| `persistence.accessModes`                          | PVC Access Modes for MinIO&reg; data volume                                    | `["ReadWriteOnce"]` |
| `persistence.size`                                 | PVC Storage Request for MinIO&reg; data volume                                 | `8Gi`               |
| `persistence.annotations`                          | Annotations for the PVC                                                        | `{}`                |
| `persistence.labels`                               | Labels for the PVC                                                             | `{}`                |
| `persistence.existingClaim`                        | Name of an existing PVC to use                                                 | `""`                |
| `persistence.selector`                             | Selector to match an existing Persistent Volume for MinIO&reg; data PVC        | `{}`                |
| `persistence.dataSource`                           | Custom PVC data source                                                         | `{}`                |
| `persistentVolumeClaimRetentionPolicy.enabled`     | Enable Persistent volume retention policy for the Statefulset                  | `false`             |
| `persistentVolumeClaimRetentionPolicy.whenScaled`  | Volume retention behavior when the replica count of the StatefulSet is reduced | `Retain`            |
| `persistentVolumeClaimRetentionPolicy.whenDeleted` | Volume retention behavior that applies when the StatefulSet is deleted         | `Retain`            |

### RBAC parameters

| Name                                          | Description                                                 | Value   |
| --------------------------------------------- | ----------------------------------------------------------- | ------- |
| `serviceAccount.create`                       | Enable the creation of a ServiceAccount for MinIO&reg; pods | `true`  |
| `serviceAccount.name`                         | Name of the created ServiceAccount                          | `""`    |
| `serviceAccount.automountServiceAccountToken` | Enable/disable auto mounting of the service account token   | `false` |
| `serviceAccount.annotations`                  | Custom annotations for MinIO&reg; ServiceAccount            | `{}`    |

### Metrics parameters

| Name                                       | Description                                                                                                                   | Value                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `metrics.prometheusAuthType`               | Authentication mode for Prometheus (`jwt` or `public`)                                                                        | `public`                                                 |
| `metrics.enabled`                          | Enable the export of Prometheus metrics (adds scrape annotations to the service)                                              | `false`                                                  |
| `metrics.serviceMonitor.enabled`           | If the operator is installed in your cluster, set to true to create a Service Monitor Entry                                   | `false`                                                  |
| `metrics.serviceMonitor.namespace`         | Namespace which Prometheus is running in                                                                                      | `""`                                                     |
| `metrics.serviceMonitor.labels`            | Extra labels for the ServiceMonitor                                                                                           | `{}`                                                     |
| `metrics.serviceMonitor.jobLabel`          | The name of the label on the target service to use as the job name in Prometheus                                              | `""`                                                     |
| `metrics.serviceMonitor.paths`             | HTTP paths to scrape for metrics                                                                                              | `["/minio/v2/metrics/cluster","/minio/v2/metrics/node"]` |
| `metrics.serviceMonitor.interval`          | Interval at which metrics should be scraped                                                                                   | `30s`                                                    |
| `metrics.serviceMonitor.scrapeTimeout`     | Specify the timeout after which the scrape is ended                                                                           | `""`                                                     |
| `metrics.serviceMonitor.metricRelabelings` | MetricRelabelConfigs to apply to samples before ingestion                                                                     | `[]`                                                     |
| `metrics.serviceMonitor.relabelings`       | Metrics relabelings to add to the scrape endpoint, applied before scraping                                                    | `[]`                                                     |
| `metrics.serviceMonitor.honorLabels`       | Specify honorLabels parameter to add the scrape endpoint                                                                      | `false`                                                  |
| `metrics.serviceMonitor.selector`          | Prometheus instance selector labels                                                                                           | `{}`                                                     |
| `metrics.prometheusRule.enabled`           | Create a Prometheus Operator PrometheusRule (also requires `metrics.enabled` to be `true` and `metrics.prometheusRule.rules`) | `false`                                                  |
| `metrics.prometheusRule.namespace`         | Namespace for the PrometheusRule Resource (defaults to the Release Namespace)                                                 | `""`                                                     |
| `metrics.prometheusRule.additionalLabels`  | Additional labels that can be used so PrometheusRule will be discovered by Prometheus                                         | `{}`                                                     |
| `metrics.prometheusRule.rules`             | Prometheus Rule definitions                                                                                                   | `[]`                                                     |

### MinIO&reg; provisioning parameters

| Name                                                             | Description                                                                                                                                                                                                                                 | Value                                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `provisioning.enabled`                                           | Enable MinIO&reg; provisioning Job (helm post-install/post-upgrade hook running `mc`)                                                                                                                                                       | `false`                                                                   |
| `provisioning.image.registry`                                    | MinIO&reg; Client image registry                                                                                                                                                                                                            | `ghcr.io`                                                                 |
| `provisioning.image.repository`                                  | MinIO&reg; Client image repository                                                                                                                                                                                                          | `starci183/mc`                                                            |
| `provisioning.image.tag`                                         | MinIO&reg; Client image tag (immutable tags are recommended)                                                                                                                                                                                | `RELEASE.2025-08-13T08-35-41Z-starci.1`                                   |
| `provisioning.image.digest`                                      | MinIO&reg; Client image digest in the way sha256:aa.... Please note this parameter, if set, will override the tag                                                                                                                           | `sha256:0f52b070a01a1b78554fc58133b9b9f6c25befec0b41c47ebf9d650372011b61` |
| `provisioning.image.pullPolicy`                                  | MinIO&reg; Client image pull policy                                                                                                                                                                                                         | `IfNotPresent`                                                            |
| `provisioning.image.pullSecrets`                                 | MinIO&reg; Client image pull secrets                                                                                                                                                                                                        | `[]`                                                                      |
| `provisioning.waitTimeout`                                       | Seconds to wait for MinIO&reg; to answer before provisioning fails                                                                                                                                                                          | `300`                                                                     |
| `provisioning.schedulerName`                                     | Name of the k8s scheduler (other than default) for MinIO&reg; provisioning                                                                                                                                                                  | `""`                                                                      |
| `provisioning.nodeSelector`                                      | Node labels for pod assignment. Evaluated as a template.                                                                                                                                                                                    | `{}`                                                                      |
| `provisioning.podLabels`                                         | Extra labels for provisioning pods                                                                                                                                                                                                          | `{}`                                                                      |
| `provisioning.podAnnotations`                                    | Provisioning Pod annotations.                                                                                                                                                                                                               | `{}`                                                                      |
| `provisioning.command`                                           | Default provisioning container command (useful when using custom images). Use array form                                                                                                                                                    | `[]`                                                                      |
| `provisioning.args`                                              | Default provisioning container args (useful when using custom images). Use array form                                                                                                                                                       | `[]`                                                                      |
| `provisioning.extraCommands`                                     | Optionally specify extra list of additional shell commands for MinIO&reg; provisioning pod (the `provisioning` mc alias is set)                                                                                                             | `[]`                                                                      |
| `provisioning.extraVolumes`                                      | Optionally specify extra list of additional volumes for MinIO&reg; provisioning pod                                                                                                                                                         | `[]`                                                                      |
| `provisioning.extraVolumeMounts`                                 | Optionally specify extra list of additional volumeMounts for MinIO&reg; provisioning container                                                                                                                                              | `[]`                                                                      |
| `provisioning.resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if provisioning.resources is set (provisioning.resources is recommended for production). | `nano`                                                                    |
| `provisioning.resources`                                         | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                                                           | `{}`                                                                      |
| `provisioning.policies`                                          | MinIO&reg; policies provisioning (policy documents only, no secrets)                                                                                                                                                                        | `[]`                                                                      |
| `provisioning.usersExistingSecrets`                              | Existing secrets holding the MinIO&reg; users to provision (the chart never takes passwords in values)                                                                                                                                      | `[]`                                                                      |
| `provisioning.groups`                                            | MinIO&reg; groups provisioning                                                                                                                                                                                                              | `[]`                                                                      |
| `provisioning.buckets`                                           | MinIO&reg; buckets, region, versioning, object lock, anonymous policy (whole bucket or per prefix), lifecycle, quota and tags provisioning                                                                                                  | `[]`                                                                      |
| `provisioning.statics`                                           | Static files to upload from an image path (init container copies `path` out of the image, then `mc mirror --overwrite` uploads it to `bucket/prefix`). Runs after the buckets exist, on every install and upgrade                           | `[]`                                                                      |
| `provisioning.config`                                            | MinIO&reg; config provisioning (`mc admin config set`, followed by a server restart)                                                                                                                                                        | `[]`                                                                      |
| `provisioning.podSecurityContext.enabled`                        | Enable pod Security Context                                                                                                                                                                                                                 | `true`                                                                    |
| `provisioning.podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                                                                                                          | `Always`                                                                  |
| `provisioning.podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                                                                                              | `[]`                                                                      |
| `provisioning.podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                                                                                                 | `[]`                                                                      |
| `provisioning.podSecurityContext.fsGroup`                        | Group ID for the container                                                                                                                                                                                                                  | `10001`                                                                   |
| `provisioning.podSecurityContext.seccompProfile.type`            | Set pod's Security Context seccomp profile                                                                                                                                                                                                  | `RuntimeDefault`                                                          |
| `provisioning.containerSecurityContext.enabled`                  | Enabled containers' Security Context                                                                                                                                                                                                        | `true`                                                                    |
| `provisioning.containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                                                                                            | `{}`                                                                      |
| `provisioning.containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser (mc user of the image is 10001)                                                                                                                                                                  | `10001`                                                                   |
| `provisioning.containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                                                                                                                 | `10001`                                                                   |
| `provisioning.containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                                                                                                               | `true`                                                                    |
| `provisioning.containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                                                                                                 | `false`                                                                   |
| `provisioning.containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem                                                                                                                                                                                     | `true`                                                                    |
| `provisioning.containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                                                                                                   | `false`                                                                   |
| `provisioning.containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                                                                                                          | `["ALL"]`                                                                 |
| `provisioning.containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                                                                                            | `RuntimeDefault`                                                          |
| `provisioning.cleanupAfterFinished.enabled`                      | Enables Cleanup for Finished Jobs                                                                                                                                                                                                           | `false`                                                                   |
| `provisioning.cleanupAfterFinished.seconds`                      | Sets the value of ttlSecondsAfterFinished                                                                                                                                                                                                   | `600`                                                                     |
| `provisioning.networkPolicy.enabled`                             | Enable creation of NetworkPolicy resources                                                                                                                                                                                                  | `true`                                                                    |
| `provisioning.networkPolicy.allowExternalEgress`                 | Allow the pod to access any range of port and all destinations.                                                                                                                                                                             | `true`                                                                    |
| `provisioning.networkPolicy.extraIngress`                        | Add extra ingress rules to the NetworkPolicy                                                                                                                                                                                                | `[]`                                                                      |
| `provisioning.networkPolicy.extraEgress`                         | Add extra egress rules to the NetworkPolicy                                                                                                                                                                                                 | `[]`                                                                      |

## License

Copyright StarCi. Licensed under the Apache License, Version 2.0.
Portions derived from [bitnami/charts](https://github.com/bitnami/charts), Copyright Broadcom, Inc., licensed under the Apache License, Version 2.0.
MinIO is a registered trademark of MinIO, Inc.
