<!--- app-name: Rancher -->

# StarCi Helm chart for Rancher

Rancher 2.16 from the upstream [`rancher/rancher`](https://hub.docker.com/r/rancher/rancher) image, pinned by digest, as one replica in `cattle-system` with TLS terminated in front of it.
The chart is written the Bitnami way (layout, `## @param` values, the [Bitnami `common` library chart](https://github.com/bitnami/charts/tree/main/bitnami/common)) and reproduces what [Rancher's own chart](https://ranchermanager.docs.rancher.com/getting-started/installation-and-upgrade/install-upgrade-on-a-kubernetes-cluster) 2.16.0 renders that Rancher needs.

## TL;DR

```console
kubectl create namespace cattle-system
kubectl -n cattle-system create secret generic bootstrap-secret --from-literal=bootstrapPassword='<choose-one>'
helm install rancher oci://ghcr.io/starci183/charts/rancher --namespace cattle-system \
  --set auth.existingSecret=bootstrap-secret --set hostname=rancher.example.com
```

## Introduction

This chart bootstraps one [Rancher](https://www.rancher.com) server on [Kubernetes](https://kubernetes.io) using [Helm](https://helm.sh).

- **Namespace: `cattle-system` only.** Rancher reads its bootstrap Secret, the `rancher-config` ConfigMap and its peer Service in `cattle-system`, and the components it installs expect it there. Rendering fails in any other namespace. Name the release `rancher`, so the Deployment, Services and ServiceAccount are called `rancher` as with Rancher's chart.
- **Image.** `docker.io/rancher/rancher:v2.16.0`, used as is, pinned by its index digest. Rancher's chart 2.16.0 defaults to `rancher/rancher-server`, the same server without the embedded k3s that `rancher/rancher` only starts outside Kubernetes (its entrypoint runs `rancher` directly when a ServiceAccount token is mounted). The chart catalog comes from `rancher/rancher-assets` (`assets.*`), as in Rancher's chart.
- **TLS external.** With `tls: external` (default) Rancher listens on HTTP 80 and HTTPS 443 behind a load balancer or proxy that terminates TLS, and runs with `--no-cacerts`. `tls: rancher` keeps Rancher's self-signed CA; `privateCA` mounts the existing Secret `tls-ca`.
- **Bootstrap password: existingSecret only.** `CATTLE_BOOTSTRAP_PASSWORD` is read from `auth.existingSecret` (key `auth.existingSecretPasswordKey`, default `bootstrapPassword`). Rancher's own convention is a Secret called `bootstrap-secret` in `cattle-system`: create it and set `auth.existingSecret=bootstrap-secret`. The chart never generates or stores the password, and rendering fails when `auth.existingSecret` is empty.
- **Server URL.** `hostname` sets `CATTLE_SERVER_URL=https://<hostname>` (and the ingress host when `ingress.enabled`).

## What was kept from Rancher's chart, and what was dropped

| Rancher chart 2.16.0 | Here | Why |
| --- | --- | --- |
| `deployment.yaml`: container ports 80/443/444/6666, `/healthz` startup, liveness and readiness probes, args `--no-cacerts`, `--http-listen-port=80`, `--https-listen-port=443`, `--add-local` | Kept (`templates/deployment.yaml`) | This is how Rancher runs. Probe timings are values (`startupProbe.*`, `livenessProbe.*`, `readinessProbe.*`). |
| env `CATTLE_NAMESPACE`, `CATTLE_PEER_SERVICE`, `IMPERATIVE_API_DIRECT`, `IMPERATIVE_API_APP_SELECTOR`, `CATTLE_CHARTS_IMAGE`, `CATTLE_FEATURES`, `CATTLE_NO_DEFAULT_ADMIN`, `CATTLE_AGENT_TLS_MODE`, `CATTLE_SYSTEM_DEFAULT_REGISTRY`, `CATTLE_SYSTEM_CATALOG`, proxy and audit variables | Kept | Rancher reads them. The pods also carry `app: <fullname>`, which the imperative API Service Rancher creates selects. |
| `CATTLE_BOOTSTRAP_PASSWORD` from `bootstrap-secret` | Kept, from `auth.existingSecret` | The password comes only from an existing Secret. |
| `secret.yaml` (creates `bootstrap-secret` from `bootstrapPassword`, a pre-install hook with `lookup`) | Dropped | The chart never creates a password Secret. |
| `CATTLE_SERVER_URL` | Added, from `hostname` | Rancher's chart leaves the server URL to the first login; here it is set when `hostname` is known. |
| init container `rancher-charts-copy` (`rancher/rancher-assets`) and the `rancher-charts` emptyDir | Kept (`assets.*`, pinned by digest) | Rancher 2.16 loads its chart catalog from `/var/lib/rancher-data/local-catalogs/v2`. `assets.enabled=false` makes Rancher fetch it from Git. |
| `serviceAccount.yaml`, `clusterRoleBinding.yaml` (cluster-admin) | Kept (`serviceAccount.*`, `rbac.create`) | Rancher manages the cluster it runs in. |
| `service.yaml`: `rancher` (80, 443) and `rancher-internal` (443 to 444) | Kept | Peers, the ingress and the imperative API use them. |
| `configMap.yaml` (`rancher-config`: `priorityClassName`, `rancher-webhook`, `fleet` values) | Kept | Rancher reads it by name when it installs rancher-webhook and fleet. |
| `priorityClass.yaml` (`rancher-critical`) | Kept (`priorityClass.*`) | Rancher and the charts it installs use it. |
| `podDisruptionBudget.yaml` | Kept, Bitnami `pdb.*` (off) | Off by default, as in Rancher's chart. |
| audit log (env, `/var/log/auditlog` volume, `rancher/mirrored-bci-micro` sidecar or hostPath) | Kept (`auditLog.*`, sidecar image pinned by digest) | Off by default; `auditLog.level` 0. |
| `additionalTrustedCAs`, `privateCA` (Secrets `tls-ca-additional`, `tls-ca`) | Kept | They mount existing Secrets only. |
| `ingress.yaml`, `issuer-rancher.yaml`, `issuer-letsEncrypt.yaml`, Gateway API (`ingate/`) | Ingress rewritten the Bitnami way, off by default; Issuers and Gateway dropped | With TLS external the proxy in front ends TLS. Issuers need cert-manager CRDs and would be chart-made certificates. |
| `pre-upgrade-hook-*` (a `rancher/shell` Job listing deprecated resources before an upgrade) | Dropped | It only prints a report; it changes nothing. |
| `post-delete-hook-*` (a `rancher/shell` Job that uninstalls the charts Rancher installed and deletes `bootstrap-secret`) | Dropped | It would delete a Secret this chart does not own and needs its own cluster-admin Job. Use [rancher-cleanup](https://github.com/rancher/rancher-cleanup) after uninstalling. |
| `customLogos` PVC, `extraObjects`, `rancherNamespaces` | Dropped / `extraDeploy` | Rarely used; `extraDeploy` covers extra objects. |
| `replicas` (3 by default, negative for scale-available) | `replicaCount` 0 or 1 | One replica (the harness installs one). |
| `cattle.io/os=linux` toleration and the "not Windows" node affinity | Kept | Default `tolerations`; the node affinity is always added when `affinity` is not set. |
| rancher-webhook, fleet, system charts | Not in either chart | Rancher installs them itself at start; nothing to wrap. |

A faithful rewrite was sane: the only pieces that need Rancher's chart machinery are the hooks, and neither is required to run Rancher.

## Prerequisites

- Kubernetes 1.30+ (Rancher 2.16 support matrix)
- Helm 3.8.0+ (OCI) or Helm 4
- About 1 GiB of memory to start and 3 GiB of headroom (default `resources`: requests 250m / 1Gi, limits 2 / 3Gi)
- Internet access from the pod for the charts Rancher installs (fleet, rancher-webhook)

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                                                                                                                                                         | Value   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                                                                                                                                                        | `""`    |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                                                                                                                                                     | `[]`    |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                                                                                                                                                                | `""`    |
| `global.security.allowInsecureImages`                 | Allows skipping image verification                                                                                                                                                                                                                                                                                                                                  | `false` |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections of the deployment to make them compatible with Openshift restricted-v2 SCC: remove runAsUser, runAsGroup and fsGroup and let the platform use their allowed default IDs. Possible values: auto (apply if the detected running cluster is Openshift), force (perform the adaptation always), disabled (do not perform adaptation) | `auto`  |

### Common parameters

| Name                     | Description                                                                             | Value           |
| ------------------------ | --------------------------------------------------------------------------------------- | --------------- |
| `kubeVersion`            | Force target Kubernetes version (using Helm capabilities if not set)                    | `""`            |
| `apiVersions`            | Override Kubernetes API versions reported by .Capabilities                              | `[]`            |
| `nameOverride`           | String to partially override common.names.fullname                                      | `""`            |
| `fullnameOverride`       | String to fully override common.names.fullname                                          | `""`            |
| `namespaceOverride`      | String to fully override common.names.namespace                                         | `""`            |
| `commonLabels`           | Labels to add to all deployed objects                                                   | `{}`            |
| `commonAnnotations`      | Annotations to add to all deployed objects                                              | `{}`            |
| `clusterDomain`          | Default Kubernetes cluster domain                                                       | `cluster.local` |
| `extraDeploy`            | Array of extra objects to deploy with the release                                       | `[]`            |
| `diagnosticMode.enabled` | Enable diagnostic mode (all probes will be disabled and the command will be overridden) | `false`         |
| `diagnosticMode.command` | Command to override all containers in the deployment                                    | `["sleep"]`     |
| `diagnosticMode.args`    | Args to override all containers in the deployment                                       | `["infinity"]`  |

### Rancher Image parameters

| Name                       | Description                                                                                                                                                                  | Value                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `image.registry`           | Rancher image registry                                                                                                                                                       | `docker.io`                                                               |
| `image.repository`         | Rancher image repository                                                                                                                                                     | `rancher/rancher`                                                         |
| `image.tag`                | Rancher image tag (immutable tags are recommended)                                                                                                                           | `v2.16.0`                                                                 |
| `image.digest`             | Rancher image digest in the way sha256:aa.... Please note this parameter, if set, will override the tag                                                                      | `sha256:d47e1121e97c14b2b5fdada72e53d0b5384faed2d19f370b2e20685b899b0627` |
| `image.pullPolicy`         | Rancher image pull policy                                                                                                                                                    | `IfNotPresent`                                                            |
| `image.pullSecrets`        | Rancher image pull secrets                                                                                                                                                   | `[]`                                                                      |
| `assets.enabled`           | Run the `rancher-charts-copy` init container and set CATTLE_CHARTS_IMAGE                                                                                                     | `true`                                                                    |
| `assets.image.registry`    | Rancher assets image registry                                                                                                                                                | `docker.io`                                                               |
| `assets.image.repository`  | Rancher assets image repository                                                                                                                                              | `rancher/rancher-assets`                                                  |
| `assets.image.tag`         | Rancher assets image tag (the one Rancher's 2.16.0 chart pins)                                                                                                               | `v2.16-20261126T1714Z`                                                    |
| `assets.image.digest`      | Rancher assets image digest in the way sha256:aa....                                                                                                                         | `sha256:f9921347734bbd46cd118a80f545b2438486767f941d9661d4a6fd49ca4ea750` |
| `assets.image.pullPolicy`  | Rancher assets image pull policy                                                                                                                                             | `IfNotPresent`                                                            |
| `assets.image.pullSecrets` | Rancher assets image pull secrets                                                                                                                                            | `[]`                                                                      |
| `assets.resourcesPreset`   | Set init container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if resources is set. | `none`                                                                    |
| `assets.resources`         | Set init container requests and limits for different resources like CPU or memory                                                                                            | `{}`                                                                      |

### Rancher parameters

| Name                             | Description                                                                                                                                     | Value                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `auth.existingSecret`            | Existing Secret with the bootstrap password (REQUIRED, the chart never generates one; Rancher's convention is `bootstrap-secret`)               | `""`                                                                      |
| `auth.existingSecretPasswordKey` | Key in `auth.existingSecret` with the bootstrap password                                                                                        | `bootstrapPassword`                                                       |
| `hostname`                       | Public host name of Rancher; sets CATTLE_SERVER_URL to `https://<hostname>` and the ingress host                                                | `""`                                                                      |
| `tls`                            | Where TLS ends: `external` (a load balancer or proxy in front; `--no-cacerts`) or `rancher` (Rancher's self-signed certificates, CA certs kept) | `external`                                                                |
| `privateCA`                      | Rancher is served with a certificate from a private CA: mount the existing Secret `tls-ca` (key `cacerts.pem`) and keep CA certs                | `false`                                                                   |
| `additionalTrustedCAs`           | Mount the existing Secret `tls-ca-additional` (key `ca-additional.pem`) as extra trusted CAs                                                    | `false`                                                                   |
| `addLocal`                       | Manage the local cluster (`--add-local`)                                                                                                        | `true`                                                                    |
| `debug`                          | Rancher debug logs (`--debug`)                                                                                                                  | `false`                                                                   |
| `features`                       | Feature flags (CATTLE_FEATURES), e.g. `fleet=false`                                                                                             | `""`                                                                      |
| `noDefaultAdmin`                 | Do not create the default admin user (CATTLE_NO_DEFAULT_ADMIN)                                                                                  | `false`                                                                   |
| `agentTLSMode`                   | Agent TLS mode (CATTLE_AGENT_TLS_MODE): `strict` or `system-store`, empty for the Rancher default                                               | `""`                                                                      |
| `systemDefaultRegistry`          | Private registry for every Rancher system image (CATTLE_SYSTEM_DEFAULT_REGISTRY)                                                                | `""`                                                                      |
| `useBundledSystemChart`          | Use the charts packaged with Rancher instead of the Git catalog (CATTLE_SYSTEM_CATALOG=bundled)                                                 | `false`                                                                   |
| `proxy`                          | HTTP(S) proxy for Rancher (HTTP_PROXY, HTTPS_PROXY)                                                                                             | `""`                                                                      |
| `noProxy`                        | Comma-separated hosts and CIDRs that bypass the proxy (NO_PROXY)                                                                                | `127.0.0.0/8,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,.svc,.cluster.local` |
| `webhook`                        | Values Rancher passes to the rancher-webhook chart it installs itself (YAML string, rendered into the `rancher-config` ConfigMap)               | `""`                                                                      |
| `fleet`                          | Values Rancher passes to the fleet chart it installs itself (YAML string, rendered into the `rancher-config` ConfigMap)                         | `""`                                                                      |
| `auditLog.enabled`               | Write the API audit log to /var/log/auditlog                                                                                                    | `false`                                                                   |
| `auditLog.level`                 | Audit level (AUDIT_LEVEL): 0 off, 1 metadata, 2 request, 3 request and response                                                                 | `0`                                                                       |
| `auditLog.destination`           | `sidecar` (tail the log in a container, for log collectors) or `hostPath`                                                                       | `sidecar`                                                                 |
| `auditLog.hostPath`              | Host directory with `auditLog.destination=hostPath`                                                                                             | `/var/log/rancher/audit/`                                                 |
| `auditLog.maxAge`                | Days to keep old audit log files (AUDIT_LOG_MAXAGE)                                                                                             | `1`                                                                       |
| `auditLog.maxBackup`             | Number of old audit log files to keep (AUDIT_LOG_MAXBACKUP)                                                                                     | `1`                                                                       |
| `auditLog.maxSize`               | Audit log file size in megabytes before rotation (AUDIT_LOG_MAXSIZE)                                                                            | `100`                                                                     |
| `auditLog.image.registry`        | Audit log sidecar image registry                                                                                                                | `docker.io`                                                               |
| `auditLog.image.repository`      | Audit log sidecar image repository                                                                                                              | `rancher/mirrored-bci-micro`                                              |
| `auditLog.image.tag`             | Audit log sidecar image tag                                                                                                                     | `16.0-23.2`                                                               |
| `auditLog.image.digest`          | Audit log sidecar image digest                                                                                                                  | `sha256:9d3a6aae794a1dd50feb1a315dfe3054ce43ce12ea154d1fc098930af84128ae` |
| `auditLog.image.pullPolicy`      | Audit log sidecar image pull policy                                                                                                             | `IfNotPresent`                                                            |
| `auditLog.image.pullSecrets`     | Audit log sidecar image pull secrets                                                                                                            | `[]`                                                                      |
| `auditLog.resourcesPreset`       | Audit log sidecar resources preset                                                                                                              | `nano`                                                                    |
| `auditLog.resources`             | Audit log sidecar requests and limits                                                                                                           | `{}`                                                                      |
| `command`                        | Override default container command (useful when using custom images)                                                                            | `[]`                                                                      |
| `args`                           | Override default container args                                                                                                                 | `[]`                                                                      |
| `extraArgs`                      | Extra args appended to the Rancher container args                                                                                               | `[]`                                                                      |
| `extraEnvVars`                   | Array with extra environment variables to add to the Rancher container                                                                          | `[]`                                                                      |
| `extraEnvVarsCM`                 | Name of existing ConfigMap containing extra env vars                                                                                            | `""`                                                                      |
| `extraEnvVarsSecret`             | Name of existing Secret containing extra env vars                                                                                               | `""`                                                                      |

### Rancher deployment parameters

| Name                                                | Description                                                                                                                                                             | Value              |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `replicaCount`                                      | Number of Rancher replicas (0 or 1)                                                                                                                                     | `1`                |
| `containerPorts.http`                               | Rancher HTTP port (`--http-listen-port`)                                                                                                                                | `80`               |
| `containerPorts.https`                              | Rancher HTTPS port (`--https-listen-port`)                                                                                                                              | `443`              |
| `containerPorts.httpsInternal`                      | Rancher internal HTTPS port (imperative API, the `-internal` Service)                                                                                                   | `444`              |
| `containerPorts.peer`                               | Rancher peer port                                                                                                                                                       | `6666`             |
| `extraContainerPorts`                               | Array of additional container ports                                                                                                                                     | `[]`               |
| `startupProbe.enabled`                              | Enable startupProbe (GET /healthz)                                                                                                                                      | `true`             |
| `startupProbe.initialDelaySeconds`                  | Initial delay seconds for startupProbe                                                                                                                                  | `0`                |
| `startupProbe.periodSeconds`                        | Period seconds for startupProbe                                                                                                                                         | `10`               |
| `startupProbe.timeoutSeconds`                       | Timeout seconds for startupProbe                                                                                                                                        | `5`                |
| `startupProbe.failureThreshold`                     | Failure threshold for startupProbe                                                                                                                                      | `30`               |
| `startupProbe.successThreshold`                     | Success threshold for startupProbe                                                                                                                                      | `1`                |
| `livenessProbe.enabled`                             | Enable livenessProbe (GET /healthz)                                                                                                                                     | `true`             |
| `livenessProbe.initialDelaySeconds`                 | Initial delay seconds for livenessProbe                                                                                                                                 | `0`                |
| `livenessProbe.periodSeconds`                       | Period seconds for livenessProbe                                                                                                                                        | `30`               |
| `livenessProbe.timeoutSeconds`                      | Timeout seconds for livenessProbe                                                                                                                                       | `5`                |
| `livenessProbe.failureThreshold`                    | Failure threshold for livenessProbe                                                                                                                                     | `5`                |
| `livenessProbe.successThreshold`                    | Success threshold for livenessProbe                                                                                                                                     | `1`                |
| `readinessProbe.enabled`                            | Enable readinessProbe (GET /healthz)                                                                                                                                    | `true`             |
| `readinessProbe.initialDelaySeconds`                | Initial delay seconds for readinessProbe                                                                                                                                | `0`                |
| `readinessProbe.periodSeconds`                      | Period seconds for readinessProbe                                                                                                                                       | `30`               |
| `readinessProbe.timeoutSeconds`                     | Timeout seconds for readinessProbe                                                                                                                                      | `5`                |
| `readinessProbe.failureThreshold`                   | Failure threshold for readinessProbe                                                                                                                                    | `5`                |
| `readinessProbe.successThreshold`                   | Success threshold for readinessProbe                                                                                                                                    | `1`                |
| `customStartupProbe`                                | Custom startupProbe that overrides the default one                                                                                                                      | `{}`               |
| `customLivenessProbe`                               | Custom livenessProbe that overrides the default one                                                                                                                     | `{}`               |
| `customReadinessProbe`                              | Custom readinessProbe that overrides the default one                                                                                                                    | `{}`               |
| `resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if resources is set. | `none`             |
| `resources`                                         | Rancher requests and limits (the harness host catalog values)                                                                                                           | `{}`               |
| `podSecurityContext.enabled`                        | Enabled Rancher pods' Security Context                                                                                                                                  | `false`            |
| `podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                                      | `Always`           |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                          | `[]`               |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                             | `[]`               |
| `containerSecurityContext.enabled`                  | Enabled containers' Security Context                                                                                                                                    | `true`             |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                        | `{}`               |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                             | `false`            |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                               | `false`            |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                        | `RuntimeDefault`   |
| `hostNetwork`                                       | Run Rancher on the host network                                                                                                                                         | `false`            |
| `hostAliases`                                       | Deployment pod host aliases                                                                                                                                             | `[]`               |
| `podLabels`                                         | Extra labels for Rancher pods (the pods always carry `app: <fullname>`, which Rancher's imperative API Service selects)                                                 | `{}`               |
| `podAnnotations`                                    | Annotations for Rancher pods                                                                                                                                            | `{}`               |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                     | `""`               |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                | `soft`             |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                               | `""`               |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set.                                                                                                                  | `""`               |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set.                                                                                                               | `[]`               |
| `affinity`                                          | Affinity for pod assignment                                                                                                                                             | `{}`               |
| `nodeSelector`                                      | Node labels for pod assignment                                                                                                                                          | `{}`               |
| `tolerations`                                       | Tolerations for pod assignment (default: Rancher's `cattle.io/os=linux` toleration)                                                                                     | `[]`               |
| `topologySpreadConstraints`                         | Topology Spread Constraints for pod assignment                                                                                                                          | `[]`               |
| `schedulerName`                                     | Name of the k8s scheduler (other than default)                                                                                                                          | `""`               |
| `terminationGracePeriodSeconds`                     | Seconds Rancher pod needs to terminate gracefully                                                                                                                       | `""`               |
| `updateStrategy.type`                               | Rancher deployment strategy type                                                                                                                                        | `RollingUpdate`    |
| `updateStrategy.rollingUpdate`                      | Rancher deployment rolling update parameters (Rancher's chart: maxSurge 1, maxUnavailable 0 with one replica)                                                           | `{}`               |
| `extraVolumes`                                      | Optionally specify extra list of additional volumes                                                                                                                     | `[]`               |
| `extraVolumeMounts`                                 | Optionally specify extra list of additional volumeMounts                                                                                                                | `[]`               |
| `initContainers`                                    | Add additional init containers                                                                                                                                          | `[]`               |
| `sidecars`                                          | Add additional sidecar containers                                                                                                                                       | `[]`               |
| `lifecycleHooks`                                    | Lifecycle hooks for the Rancher container                                                                                                                               | `{}`               |
| `dnsConfig`                                         | DNS Configuration pod                                                                                                                                                   | `{}`               |
| `priorityClass.create`                              | Create the `rancher-critical` PriorityClass, as Rancher's chart does                                                                                                    | `true`             |
| `priorityClass.name`                                | PriorityClass of the Rancher pod (also written to the `rancher-config` ConfigMap for the components Rancher installs)                                                   | `rancher-critical` |
| `priorityClass.value`                               | PriorityClass value                                                                                                                                                     | `1000000000`       |
| `pdb.create`                                        | Enable a Pod Disruption Budget creation                                                                                                                                 | `false`            |
| `pdb.minAvailable`                                  | Minimum number/percentage of pods that should remain scheduled                                                                                                          | `""`               |
| `pdb.maxUnavailable`                                | Maximum number/percentage of pods that may be made unavailable. Defaults to `1` if both `pdb.minAvailable` and `pdb.maxUnavailable` are empty.                          | `""`               |

### Traffic Exposure Parameters

| Name                                | Description                                                                                                                   | Value                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `service.type`                      | Rancher service type                                                                                                          | `ClusterIP`              |
| `service.ports.http`                | Rancher service HTTP port                                                                                                     | `80`                     |
| `service.ports.https`               | Rancher service HTTPS port                                                                                                    | `443`                    |
| `service.disableHTTP`               | Do not expose the HTTP port                                                                                                   | `false`                  |
| `service.annotations`               | Additional custom annotations for the Rancher service                                                                         | `{}`                     |
| `service.loadBalancerIP`            | Load balancer IP when `service.type` is LoadBalancer                                                                          | `""`                     |
| `service.loadBalancerSourceRanges`  | Addresses allowed when `service.type` is LoadBalancer                                                                         | `[]`                     |
| `service.externalTrafficPolicy`     | External traffic policy                                                                                                       | `Cluster`                |
| `ingress.enabled`                   | Enable the ingress record for Rancher (host `hostname`)                                                                       | `false`                  |
| `ingress.ingressClassName`          | IngressClass that will be be used to implement the Ingress                                                                    | `""`                     |
| `ingress.pathType`                  | Ingress path type                                                                                                             | `ImplementationSpecific` |
| `ingress.path`                      | Ingress path                                                                                                                  | `/`                      |
| `ingress.annotations`               | Additional annotations for the Ingress resource (cert-manager, proxy timeouts)                                                | `{}`                     |
| `ingress.labels`                    | Additional labels for the Ingress resource                                                                                    | `{}`                     |
| `ingress.tls`                       | Add a TLS block for `hostname` with the Secret `ingress.secretName` (from cert-manager or created by you; never by the chart) | `false`                  |
| `ingress.secretName`                | TLS Secret name (Rancher's chart default)                                                                                     | `tls-rancher-ingress`    |
| `ingress.extraTls`                  | Extra TLS entries                                                                                                             | `[]`                     |
| `ingress.extraRules`                | Additional rules                                                                                                              | `[]`                     |
| `networkPolicy.enabled`             | Create a NetworkPolicy (off by default: Rancher talks to every cluster it manages)                                            | `false`                  |
| `networkPolicy.allowExternal`       | Don't require client label for connections                                                                                    | `true`                   |
| `networkPolicy.allowExternalEgress` | Allow the pod to access any destination                                                                                       | `true`                   |
| `networkPolicy.extraIngress`        | Add extra ingress rules to the NetworkPolicy                                                                                  | `[]`                     |
| `networkPolicy.extraEgress`         | Add extra egress rules to the NetworkPolicy                                                                                   | `[]`                     |

### RBAC parameters

| Name                         | Description                                                            | Value  |
| ---------------------------- | ---------------------------------------------------------------------- | ------ |
| `serviceAccount.create`      | Create the Rancher ServiceAccount                                      | `true` |
| `serviceAccount.name`        | ServiceAccount name (empty: the fullname)                              | `""`   |
| `serviceAccount.annotations` | Annotations for the ServiceAccount                                     | `{}`   |
| `rbac.create`                | Create the ClusterRoleBinding of the ServiceAccount to `cluster-admin` | `true` |

## License

Copyright StarCi. Licensed under the Apache License, Version 2.0. Built on the Bitnami `common` library chart (Copyright Broadcom, Inc., Apache-2.0) and rewritten from Rancher's chart (Copyright SUSE, Apache-2.0).
