# service

One generic Helm chart for every coding service of a StarCi app. `api`, `web`, `mcp`, `admin`,
`landing`, `launch`, `license`, `statics`, ... are each **their own release of this chart** with
their own values file. There are no per-service templates.

## TL;DR

```console
helm install api oci://ghcr.io/starci183/charts/service -f values-api.yaml
```

## What it renders

| Object | When |
| --- | --- |
| Deployment (+ `/tmp` emptyDir, downward-API env, checksum annotations) | always, unless `configOnly` |
| Service (named port `http` -> container port `http`) | always, unless `configOnly` |
| ServiceAccount (`automountServiceAccountToken: false`) | `serviceAccount.create` (default on) |
| Role + RoleBinding | `rbac.create` (rules required) |
| ConfigMap of env vars | `envVarsCM` is not empty |
| Secret of env vars (values-supplied only) | `envVarsSecret` is not empty |
| ExternalSecret (`external-secrets.io/v1`), target loaded with `envFrom` | `externalSecret.enabled` |
| Ingress (`networking.k8s.io/v1`) | `ingress.enabled` |
| Traefik IngressRoute (`traefik.io/v1alpha1`) | `ingressRoute.enabled` |
| HorizontalPodAutoscaler (`autoscaling/v2`) | `autoscaling.hpa.enabled` |
| KEDA ScaledObject | `autoscaling.keda.enabled` (fails if HPA is also on) |
| PodDisruptionBudget | `pdb.create` (default on) |
| NetworkPolicy | `networkPolicy.enabled` (default on) |
| ServiceMonitor | `metrics.serviceMonitor.enabled` |
| Migration Job (helm hook, phases in `migrate.hookEvents`, default `pre-install,pre-upgrade`) and hook copies of the env ConfigMap, Secret and ExternalSecret | `migrate.enabled` |
| Anything in `extraDeploy` | always |

Rules the chart enforces:

- **No default image.** `image.repository` and one of `image.tag`, `global.image.tag` or `image.digest` are
  required; the render fails with a clear message otherwise. StarCi images live at
  `registry.starci.org/<project>/<app>` (private): set `image.pullSecrets` or `global.imagePullSecrets`.
- **No generated secrets.** The chart never creates a password, key or token. Secret values come
  from existing Secrets (`extraEnvVarsSecret`, `envFromSecrets`), from External Secrets, or, last
  resort, from `envVarsSecret` in your values.
- **HPA and KEDA are mutually exclusive**, and `replicas` is omitted from the Deployment when either
  is on, so an upgrade never fights the autoscaler.
- **Selectors never contain custom labels**, so `commonLabels`/`podLabels` can change on upgrade.
- **Pods restart when env changes**: `checksum/env-configmap`, `checksum/env-secret` and
  `checksum/external-secret` hash the rendered data (not the chart version).
- Resource names default to the **release name** (`api`, not `api-service`).
- **`networkPolicy.extraEgress` adds to the default list.** With `allowExternalEgress: false` the egress is the DNS rule
  first, then every rule of `extraEgress`; it never replaces the DNS rule. (With `allowExternalEgress: true`, the default,
  egress is open and `extraEgress` has nothing to add.)
- **`ingress.ingressClassName` and `ingress.tlsSecretName` are templates**, like `ingress.hostname`.

## The migration hook phase

`migrate.hookEvents` lists the Helm hook phases of the migration Job: `pre-install`, `post-install`, `pre-upgrade`,
`post-upgrade` (default `[pre-install, pre-upgrade]`). `migrate.hookWeight` orders it among other hooks (lower runs
first). The ConfigMap, Secret and ExternalSecret the Job reads are rendered as extra hooks in the same phases at
`hookWeight - 1`. Use a `pre-*` phase for a schema the new pods need before they start; use a `post-*` phase for a
backfill or a seed that talks to the service.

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


## Example: an API with an Ingress and migrations

```yaml
# values-api.yaml
image:
  registry: registry.starci.org
  repository: nivo/api
  tag: 1.4.2
  pullSecrets: [registry-starci-org]
component: api
partOf: nivo
containerPorts:
  http: 3000
startupProbe: {path: /health}
livenessProbe: {path: /health}
readinessProbe: {path: /health/ready}
envVarsCM:
  NODE_ENV: production
  PORT: 3000
envFromSecrets:
  - nivo-api-db          # created by the platform, never by this chart
ingress:
  enabled: true
  ingressClassName: traefik
  hostname: api.nivo.vn
  tls: true
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
migrate:
  enabled: true
  command: [node, dist/migrate.js]
resources:
  requests: {cpu: 200m, memory: 256Mi}
  limits: {memory: 512Mi}
autoscaling:
  hpa: {enabled: true, minReplicas: 2, maxReplicas: 6, targetCPU: 70}
```

## Example: a web app behind a Traefik IngressRoute

```yaml
# values-web.yaml
image:
  registry: registry.starci.org
  repository: nivo/web
  tag: 1.4.2
  pullSecrets: [registry-starci-org]
component: web
partOf: nivo
containerPorts:
  http: 3000
writablePaths: [/app/.next/cache]
ingressRoute:
  enabled: true
  entryPoints: [websecure]
  hosts: [nivo.vn, www.nivo.vn]
  middlewares:
    - {name: redirect-www, namespace: traefik}
  tls:
    certResolver: letsencrypt
externalSecret:
  enabled: true
  secretStoreRef: {name: vault, kind: ClusterSecretStore}
  dataFrom:
    - extract: {key: nivo/web}
```

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                                                                                                                                                         | Value  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                                                                                                                                                        | `""`   |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                                                                                                                                                     | `[]`   |
| `global.image.tag`                                    | Tag every release of this chart uses when its own `image.tag` is empty. An umbrella sets it once for all its releases (and a subchart cannot read the parent's `.Chart.AppVersion`, so this is the supported way to pass it down)                                                                                                                                   | `""`   |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                                                                                                                                                                | `""`   |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections of the deployment to make them compatible with Openshift restricted-v2 SCC: remove runAsUser, runAsGroup and fsGroup and let the platform use their allowed default IDs. Possible values: auto (apply if the detected running cluster is Openshift), force (perform the adaptation always), disabled (do not perform adaptation) | `auto` |

### Common parameters

| Name                     | Description                                                                                                                 | Value          |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `kubeVersion`            | Override Kubernetes version                                                                                                 | `""`           |
| `nameOverride`           | String to partially override the app.kubernetes.io/name label (defaults to the chart name)                                  | `""`           |
| `fullnameOverride`       | String to fully override the resource names (defaults to the release name: one release is one service)                      | `""`           |
| `namespaceOverride`      | String to fully override common.names.namespace                                                                             | `""`           |
| `component`              | Value of the app.kubernetes.io/component label (e.g. api, web, mcp)                                                         | `service`      |
| `partOf`                 | Value of the app.kubernetes.io/part-of label: the app this service belongs to (e.g. nivo). Omitted when empty               | `""`           |
| `commonLabels`           | Labels to add to all deployed objects (never added to selectors, so they can change on upgrade)                             | `{}`           |
| `commonAnnotations`      | Annotations to add to all deployed objects                                                                                  | `{}`           |
| `extraDeploy`            | Array of extra objects to deploy with the release (evaluated as a template)                                                 | `[]`           |
| `configOnly`             | Render only the env ConfigMap, the env Secret and the ExternalSecret (no workload). Useful to share config between releases | `false`        |
| `diagnosticMode.enabled` | Enable diagnostic mode (all probes will be disabled and the command will be overridden)                                     | `false`        |
| `diagnosticMode.command` | Command to override all containers in the deployment                                                                        | `["sleep"]`    |
| `diagnosticMode.args`    | Args to override all containers in the deployment                                                                           | `["infinity"]` |

### Image parameters

| Name                | Description                                                                                                                                                                 | Value          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `image.registry`    | Image registry (e.g. registry.starci.org)                                                                                                                                   | `""`           |
| `image.repository`  | Image repository (e.g. nivo/api). Required                                                                                                                                  | `""`           |
| `image.tag`         | Image tag (immutable tags are recommended), evaluated as a template; empty falls back to `global.image.tag`. One of image.tag, global.image.tag or image.digest is required | `""`           |
| `image.digest`      | Image digest in the way sha256:aa.... Overrides the tag                                                                                                                     | `""`           |
| `image.pullPolicy`  | Image pull policy                                                                                                                                                           | `IfNotPresent` |
| `image.pullSecrets` | Image pull secret names (e.g. registry-starci-org)                                                                                                                          | `[]`           |

### Deployment parameters

| Name                                                | Description                                                                                                                                                                                              | Value            |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `replicaCount`                                      | Number of replicas (ignored when autoscaling.hpa or autoscaling.keda is enabled)                                                                                                                         | `1`              |
| `revisionHistoryLimit`                              | Number of old ReplicaSets to keep for rollback                                                                                                                                                           | `10`             |
| `updateStrategy.type`                               | Deployment strategy type                                                                                                                                                                                 | `RollingUpdate`  |
| `updateStrategy.rollingUpdate`                      | Rolling update parameters (maxSurge, maxUnavailable)                                                                                                                                                     | `{}`             |
| `command`                                           | Override the container command                                                                                                                                                                           | `[]`             |
| `args`                                              | Override the container args                                                                                                                                                                              | `[]`             |
| `podInfoEnvVars`                                    | Inject POD_NAME, POD_NAMESPACE, POD_UID, POD_IP, HOST_IP, NODE_NAME and SERVICE_ACCOUNT from the downward API                                                                                            | `true`           |
| `extraEnvVars`                                      | Array of extra environment variables (full EnvVar objects, evaluated as a template)                                                                                                                      | `[]`             |
| `envVarsCM`                                         | Map of plain environment variables. The chart renders them into a ConfigMap and loads it with envFrom                                                                                                    | `{}`             |
| `envVarsSecret`                                     | Map of secret environment variables rendered into a Secret. Prefer extraEnvVarsSecret, envFromSecrets or externalSecret: values here sit in plain text in your values file                               | `{}`             |
| `extraEnvVarsCM`                                    | Name of an existing ConfigMap with extra environment variables (evaluated as a template)                                                                                                                 | `""`             |
| `extraEnvVarsSecret`                                | Name of an existing Secret with extra environment variables (evaluated as a template)                                                                                                                    | `""`             |
| `envFromConfigMaps`                                 | List of existing ConfigMap names loaded with envFrom (evaluated as templates)                                                                                                                            | `[]`             |
| `envFromSecrets`                                    | List of existing Secret names loaded with envFrom (evaluated as templates)                                                                                                                               | `[]`             |
| `extraEnvFrom`                                      | Extra raw envFrom entries (evaluated as a template)                                                                                                                                                      | `[]`             |
| `containerPorts.http`                               | Container port named `http` (probes, Service, Ingress and IngressRoute point here)                                                                                                                       | `8080`           |
| `extraContainerPorts`                               | Extra container ports                                                                                                                                                                                    | `[]`             |
| `startupProbe.enabled`                              | Enable startupProbe                                                                                                                                                                                      | `true`           |
| `startupProbe.path`                                 | HTTP path of the startupProbe                                                                                                                                                                            | `/`              |
| `startupProbe.port`                                 | Port (name or number) of the startupProbe                                                                                                                                                                | `http`           |
| `startupProbe.initialDelaySeconds`                  | Initial delay seconds for startupProbe                                                                                                                                                                   | `0`              |
| `startupProbe.periodSeconds`                        | Period seconds for startupProbe                                                                                                                                                                          | `5`              |
| `startupProbe.timeoutSeconds`                       | Timeout seconds for startupProbe                                                                                                                                                                         | `3`              |
| `startupProbe.failureThreshold`                     | Failure threshold for startupProbe (period x threshold = max boot time)                                                                                                                                  | `60`             |
| `startupProbe.successThreshold`                     | Success threshold for startupProbe                                                                                                                                                                       | `1`              |
| `livenessProbe.enabled`                             | Enable livenessProbe                                                                                                                                                                                     | `true`           |
| `livenessProbe.path`                                | HTTP path of the livenessProbe                                                                                                                                                                           | `/`              |
| `livenessProbe.port`                                | Port (name or number) of the livenessProbe                                                                                                                                                               | `http`           |
| `livenessProbe.initialDelaySeconds`                 | Initial delay seconds for livenessProbe                                                                                                                                                                  | `0`              |
| `livenessProbe.periodSeconds`                       | Period seconds for livenessProbe                                                                                                                                                                         | `10`             |
| `livenessProbe.timeoutSeconds`                      | Timeout seconds for livenessProbe                                                                                                                                                                        | `5`              |
| `livenessProbe.failureThreshold`                    | Failure threshold for livenessProbe                                                                                                                                                                      | `6`              |
| `livenessProbe.successThreshold`                    | Success threshold for livenessProbe                                                                                                                                                                      | `1`              |
| `readinessProbe.enabled`                            | Enable readinessProbe                                                                                                                                                                                    | `true`           |
| `readinessProbe.path`                               | HTTP path of the readinessProbe                                                                                                                                                                          | `/`              |
| `readinessProbe.port`                               | Port (name or number) of the readinessProbe                                                                                                                                                              | `http`           |
| `readinessProbe.initialDelaySeconds`                | Initial delay seconds for readinessProbe                                                                                                                                                                 | `0`              |
| `readinessProbe.periodSeconds`                      | Period seconds for readinessProbe                                                                                                                                                                        | `5`              |
| `readinessProbe.timeoutSeconds`                     | Timeout seconds for readinessProbe                                                                                                                                                                       | `3`              |
| `readinessProbe.failureThreshold`                   | Failure threshold for readinessProbe                                                                                                                                                                     | `3`              |
| `readinessProbe.successThreshold`                   | Success threshold for readinessProbe                                                                                                                                                                     | `1`              |
| `customStartupProbe`                                | Custom startupProbe that overrides the default one                                                                                                                                                       | `{}`             |
| `customLivenessProbe`                               | Custom livenessProbe that overrides the default one                                                                                                                                                      | `{}`             |
| `customReadinessProbe`                              | Custom readinessProbe that overrides the default one                                                                                                                                                     | `{}`             |
| `resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). Ignored if resources is set (resources is recommended for production) | `nano`           |
| `resources`                                         | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                        | `{}`             |
| `podSecurityContext.enabled`                        | Enable pods' Security Context                                                                                                                                                                            | `true`           |
| `podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                                                                       | `Always`         |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                                                           | `[]`             |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                                                              | `[]`             |
| `podSecurityContext.fsGroup`                        | Set pod's Security Context fsGroup                                                                                                                                                                       | `1001`           |
| `podSecurityContext.seccompProfile.type`            | Set pod's seccomp profile                                                                                                                                                                                | `RuntimeDefault` |
| `containerSecurityContext.enabled`                  | Enable containers' Security Context                                                                                                                                                                      | `true`           |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                                                         | `{}`             |
| `containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser                                                                                                                                                               | `1001`           |
| `containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                                                                              | `1001`           |
| `containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                                                                            | `true`           |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                                                              | `false`          |
| `containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem (an emptyDir is mounted at /tmp)                                                                                                                 | `true`           |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                                                                | `false`          |
| `containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                                                                       | `["ALL"]`        |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                                                         | `RuntimeDefault` |
| `tmpDir.sizeLimit`                                  | Size limit of the emptyDir mounted at /tmp (empty for no limit)                                                                                                                                          | `""`             |
| `tmpDir.medium`                                     | emptyDir medium ("" or Memory)                                                                                                                                                                           | `""`             |
| `writablePaths`                                     | Extra writable paths backed by the same emptyDir (needed by images that write outside /tmp with a read-only root, e.g. /var/cache/nginx)                                                                 | `[]`             |
| `automountServiceAccountToken`                      | Mount the ServiceAccount token in the pod                                                                                                                                                                | `false`          |
| `hostAliases`                                       | Pod host aliases                                                                                                                                                                                         | `[]`             |
| `deploymentAnnotations`                             | Annotations for the Deployment                                                                                                                                                                           | `{}`             |
| `podLabels`                                         | Extra labels for pods                                                                                                                                                                                    | `{}`             |
| `podAnnotations`                                    | Annotations for pods                                                                                                                                                                                     | `{}`             |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                      | `""`             |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                 | `soft`           |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                | `""`             |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set                                                                                                                                                    | `""`             |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set                                                                                                                                                 | `[]`             |
| `affinity`                                          | Affinity for pod assignment (overrides the presets)                                                                                                                                                      | `{}`             |
| `nodeSelector`                                      | Node labels for pod assignment                                                                                                                                                                           | `{}`             |
| `tolerations`                                       | Tolerations for pod assignment                                                                                                                                                                           | `[]`             |
| `topologySpreadConstraints`                         | Topology Spread Constraints for pod assignment (evaluated as a template)                                                                                                                                 | `[]`             |
| `priorityClassName`                                 | Pod priority class name                                                                                                                                                                                  | `""`             |
| `schedulerName`                                     | Name of the k8s scheduler (other than default)                                                                                                                                                           | `""`             |
| `terminationGracePeriodSeconds`                     | Seconds the pod needs to terminate gracefully                                                                                                                                                            | `""`             |
| `lifecycleHooks`                                    | Lifecycle hooks for the container (e.g. a preStop sleep so the endpoint drains first)                                                                                                                    | `{}`             |
| `initContainers`                                    | Extra init containers (evaluated as a template)                                                                                                                                                          | `[]`             |
| `sidecars`                                          | Extra sidecar containers (evaluated as a template)                                                                                                                                                       | `[]`             |
| `extraVolumes`                                      | Extra volumes for the pod                                                                                                                                                                                | `[]`             |
| `extraVolumeMounts`                                 | Extra volume mounts for the main container                                                                                                                                                               | `[]`             |

### Traffic exposure parameters

| Name                               | Description                                                                                           | Value                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------ |
| `service.type`                     | Service type                                                                                          | `ClusterIP`              |
| `service.ports.http`               | Service HTTP port (targets the container port named `http`)                                           | `80`                     |
| `service.nodePorts.http`           | Node port for HTTP (NodePort or LoadBalancer only)                                                    | `""`                     |
| `service.clusterIP`                | Service Cluster IP                                                                                    | `""`                     |
| `service.loadBalancerIP`           | Service Load Balancer IP                                                                              | `""`                     |
| `service.loadBalancerSourceRanges` | Service Load Balancer sources                                                                         | `[]`                     |
| `service.externalTrafficPolicy`    | Service external traffic policy                                                                       | `Cluster`                |
| `service.annotations`              | Additional custom annotations for the Service                                                         | `{}`                     |
| `service.extraPorts`               | Extra ports to expose in the Service (normally used with `extraContainerPorts`)                       | `[]`                     |
| `service.sessionAffinity`          | Session Affinity for the Service (None or ClientIP)                                                   | `None`                   |
| `service.sessionAffinityConfig`    | Additional settings for the sessionAffinity                                                           | `{}`                     |
| `ingress.enabled`                  | Enable an Ingress for this service                                                                    | `false`                  |
| `ingress.pathType`                 | Ingress path type                                                                                     | `ImplementationSpecific` |
| `ingress.apiVersion`               | Force Ingress API version (automatically detected if not set)                                         | `""`                     |
| `ingress.hostname`                 | Default host for the ingress record (evaluated as a template)                                         | `""`                     |
| `ingress.ingressClassName`         | IngressClass that will be used to implement the Ingress (evaluated as a template)                     | `""`                     |
| `ingress.path`                     | Default path for the ingress record                                                                   | `/`                      |
| `ingress.annotations`              | Additional annotations for the Ingress resource (e.g. cert-manager.io/cluster-issuer)                 | `{}`                     |
| `ingress.tls`                      | Enable TLS for `ingress.hostname` (secret from cert-manager or ingress.tlsSecretName)                 | `false`                  |
| `ingress.tlsSecretName`            | TLS secret name for `ingress.hostname` (defaults to `<hostname>-tls`; evaluated as a template)        | `""`                     |
| `ingress.extraHosts`               | An array with additional hostname(s) to be covered with the ingress record                            | `[]`                     |
| `ingress.extraPaths`               | An array with additional arbitrary paths that may need to be added to the ingress under the main host | `[]`                     |
| `ingress.extraTls`                 | TLS configuration for additional hostname(s) to be covered with this ingress record                   | `[]`                     |
| `ingress.extraRules`               | Additional rules to be covered with this ingress record                                               | `[]`                     |
| `ingressRoute.enabled`             | Enable a Traefik IngressRoute for this service                                                        | `false`                  |
| `ingressRoute.annotations`         | Additional annotations for the IngressRoute                                                           | `{}`                     |
| `ingressRoute.entryPoints`         | Traefik entry points                                                                                  | `["websecure"]`          |
| `ingressRoute.match`               | Raw Traefik rule. When empty the rule is built from `hosts` and `paths`                               | `""`                     |
| `ingressRoute.hosts`               | Hosts for the generated rule (OR-ed, evaluated as templates)                                          | `[]`                     |
| `ingressRoute.paths`               | Path prefixes for the generated rule (OR-ed). Empty matches every path                                | `[]`                     |
| `ingressRoute.priority`            | Route priority (0 lets Traefik compute it)                                                            | `0`                      |
| `ingressRoute.middlewares`         | Middleware references, e.g. `[{name: redirect-https, namespace: traefik}]`                            | `[]`                     |
| `ingressRoute.servicePort`         | Service port (name or number) the route targets                                                       | `http`                   |
| `ingressRoute.tls.enabled`         | Add a tls section to the IngressRoute                                                                 | `false`                  |
| `ingressRoute.tls.certResolver`    | Traefik ACME cert resolver name                                                                       | `""`                     |
| `ingressRoute.tls.secretName`      | Existing TLS secret name                                                                              | `""`                     |
| `ingressRoute.tls.domains`         | ACME domains (`[{main: example.com, sans: [www.example.com]}]`)                                       | `[]`                     |
| `ingressRoute.tls.options`         | TLSOption reference (`{name: default, namespace: traefik}`)                                           | `{}`                     |
| `ingressRoute.extraRoutes`         | Extra raw routes appended to spec.routes (evaluated as a template)                                    | `[]`                     |

### Autoscaling parameters

| Name                                             | Description                                                          | Value                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `autoscaling.hpa.enabled`                        | Enable a HorizontalPodAutoscaler (autoscaling/v2)                    | `false`                                                              |
| `autoscaling.hpa.minReplicas`                    | Minimum number of replicas                                           | `1`                                                                  |
| `autoscaling.hpa.maxReplicas`                    | Maximum number of replicas                                           | `3`                                                                  |
| `autoscaling.hpa.targetCPU`                      | Target CPU utilization percentage                                    | `80`                                                                 |
| `autoscaling.hpa.targetMemory`                   | Target Memory utilization percentage                                 | `""`                                                                 |
| `autoscaling.hpa.behavior`                       | HPA scaling behavior                                                 | `{}`                                                                 |
| `autoscaling.keda.enabled`                       | Enable a KEDA ScaledObject                                           | `false`                                                              |
| `autoscaling.keda.minReplicas`                   | Minimum number of replicas                                           | `1`                                                                  |
| `autoscaling.keda.maxReplicas`                   | Maximum number of replicas                                           | `3`                                                                  |
| `autoscaling.keda.cooldownPeriod`                | Seconds to wait after the last trigger before scaling to minReplicas | `30`                                                                 |
| `autoscaling.keda.pollingInterval`               | Seconds between trigger checks                                       | `5`                                                                  |
| `autoscaling.keda.prometheus.serverAddress.host` | Prometheus host (a Prometheus trigger is added when `query` is set)  | `prometheus-kube-prometheus-prometheus.monitoring.svc.cluster.local` |
| `autoscaling.keda.prometheus.serverAddress.port` | Prometheus port                                                      | `9090`                                                               |
| `autoscaling.keda.prometheus.metricName`         | Metric name (optional label of the trigger)                          | `""`                                                                 |
| `autoscaling.keda.prometheus.query`              | PromQL query                                                         | `""`                                                                 |
| `autoscaling.keda.prometheus.threshold`          | Threshold value for scaling                                          | `0.75`                                                               |
| `autoscaling.keda.triggers`                      | Extra raw KEDA triggers (evaluated as a template)                    | `[]`                                                                 |
| `autoscaling.keda.fallback`                      | KEDA fallback (`{failureThreshold: 3, replicas: 2}`)                 | `{}`                                                                 |
| `autoscaling.keda.advanced`                      | KEDA advanced section (horizontalPodAutoscalerConfig, ...)           | `{}`                                                                 |

### Availability and network policy parameters

| Name                                    | Description                                                                                                                                                           | Value  |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `pdb.create`                            | Create a PodDisruptionBudget                                                                                                                                          | `true` |
| `pdb.minAvailable`                      | Minimum number/percentage of pods that should remain scheduled                                                                                                        | `""`   |
| `pdb.maxUnavailable`                    | Maximum number/percentage of pods that may be made unavailable. Defaults to `1` if both are empty                                                                     | `""`   |
| `networkPolicy.enabled`                 | Create a NetworkPolicy                                                                                                                                                | `true` |
| `networkPolicy.allowExternal`           | Allow connections from anywhere to the service ports. When false only pods matching the selectors below (and pods with label `<fullname>-client: "true"`) may connect | `true` |
| `networkPolicy.allowExternalEgress`     | Allow the pod to reach any destination. When false only DNS and `extraEgress` are allowed                                                                             | `true` |
| `networkPolicy.addExternalClientAccess` | Allow pods with label `<fullname>-client: "true"` when allowExternal is false                                                                                         | `true` |
| `networkPolicy.extraIngress`            | Extra ingress rules (evaluated as a template)                                                                                                                         | `[]`   |
| `networkPolicy.extraEgress`             | Extra egress rules (evaluated as a template)                                                                                                                          | `[]`   |
| `networkPolicy.ingressPodMatchLabels`   | Labels of pods allowed to connect when allowExternal is false                                                                                                         | `{}`   |
| `networkPolicy.ingressNSMatchLabels`    | Labels of namespaces allowed to connect when allowExternal is false                                                                                                   | `{}`   |
| `networkPolicy.ingressNSPodMatchLabels` | Pod labels inside `ingressNSMatchLabels` namespaces                                                                                                                   | `{}`   |

### Metrics parameters

| Name                                       | Description                                                          | Value      |
| ------------------------------------------ | -------------------------------------------------------------------- | ---------- |
| `metrics.serviceMonitor.enabled`           | Create a ServiceMonitor                                              | `false`    |
| `metrics.serviceMonitor.namespace`         | Namespace for the ServiceMonitor (defaults to the release namespace) | `""`       |
| `metrics.serviceMonitor.port`              | Service port name to scrape                                          | `http`     |
| `metrics.serviceMonitor.path`              | Metrics path                                                         | `/metrics` |
| `metrics.serviceMonitor.interval`          | Scrape interval (Prometheus default if empty)                        | `""`       |
| `metrics.serviceMonitor.scrapeTimeout`     | Scrape timeout (Prometheus default if empty)                         | `""`       |
| `metrics.serviceMonitor.labels`            | Extra labels (e.g. `release: kube-prometheus-stack`)                 | `{}`       |
| `metrics.serviceMonitor.annotations`       | Extra annotations                                                    | `{}`       |
| `metrics.serviceMonitor.jobLabel`          | Label on the Service used as the Prometheus job name                 | `""`       |
| `metrics.serviceMonitor.honorLabels`       | Honor labels from the target                                         | `false`    |
| `metrics.serviceMonitor.relabelings`       | RelabelConfigs before scraping                                       | `[]`       |
| `metrics.serviceMonitor.metricRelabelings` | MetricRelabelConfigs before ingestion                                | `[]`       |

### Secrets parameters

| Name                                   | Description                                                                                              | Value                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------- |
| `externalSecret.enabled`               | Create an ExternalSecret and load its target secret into the container env                               | `false`              |
| `externalSecret.refreshInterval`       | How often ESO re-reads the provider                                                                      | `1h`                 |
| `externalSecret.secretStoreRef.name`   | SecretStore or ClusterSecretStore name. Required                                                         | `""`                 |
| `externalSecret.secretStoreRef.kind`   | `SecretStore` or `ClusterSecretStore`                                                                    | `ClusterSecretStore` |
| `externalSecret.target.name`           | Target Secret name (defaults to `<fullname>-external`)                                                   | `""`                 |
| `externalSecret.target.creationPolicy` | Target creation policy                                                                                   | `Owner`              |
| `externalSecret.target.template`       | Target template (type, metadata, data)                                                                   | `{}`                 |
| `externalSecret.data`                  | Explicit key mapping (`[{secretKey: DATABASE_URL, remoteRef: {key: nivo/api, property: database_url}}]`) | `[]`                 |
| `externalSecret.dataFrom`              | Bulk extraction (`[{extract: {key: nivo/api}}]`)                                                         | `[]`                 |

### Migration Job parameters

| Name                                                        | Description                                                                                                                                       | Value                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `migrate.enabled`                                           | Run a migration Job as a Helm hook (phases in `migrate.hookEvents`)                                                                               | `false`                               |
| `migrate.image.registry`                                    | Migration image registry (defaults to the service image when repository is empty)                                                                 | `""`                                  |
| `migrate.image.repository`                                  | Migration image repository (defaults to the service image)                                                                                        | `""`                                  |
| `migrate.image.tag`                                         | Migration image tag (evaluated as a template; empty falls back to `global.image.tag`)                                                             | `""`                                  |
| `migrate.image.digest`                                      | Migration image digest                                                                                                                            | `""`                                  |
| `migrate.image.pullPolicy`                                  | Migration image pull policy (defaults to image.pullPolicy)                                                                                        | `""`                                  |
| `migrate.command`                                           | Migration container command. Required                                                                                                             | `[]`                                  |
| `migrate.args`                                              | Migration container args                                                                                                                          | `[]`                                  |
| `migrate.extraEnvVars`                                      | Extra env vars only for the migration container                                                                                                   | `[]`                                  |
| `migrate.hookEvents`                                        | Helm hook phases the migration Job runs in (pre-install, post-install, pre-upgrade, post-upgrade). The env copies it reads run in the same phases | `["pre-install","pre-upgrade"]`       |
| `migrate.hookWeight`                                        | Helm hook weight of the Job (lower runs first; the env copies run at weight - 1)                                                                  | `-5`                                  |
| `migrate.hookDeletePolicy`                                  | Helm hook delete policy                                                                                                                           | `before-hook-creation,hook-succeeded` |
| `migrate.backoffLimit`                                      | Retries before the Job is marked failed                                                                                                           | `1`                                   |
| `migrate.activeDeadlineSeconds`                             | Max seconds the Job may run                                                                                                                       | `600`                                 |
| `migrate.serviceAccountName`                                | ServiceAccount of the Job. The chart's ServiceAccount does not exist yet on first install, so this defaults to `default`                          | `""`                                  |
| `migrate.resourcesPreset`                                   | Resources preset of the migration container                                                                                                       | `nano`                                |
| `migrate.resources`                                         | Resources of the migration container                                                                                                              | `{}`                                  |
| `migrate.podSecurityContext.enabled`                        | Enable the Job pod Security Context                                                                                                               | `true`                                |
| `migrate.podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                | `Always`                              |
| `migrate.podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                    | `[]`                                  |
| `migrate.podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                       | `[]`                                  |
| `migrate.podSecurityContext.fsGroup`                        | Set the Job pod fsGroup                                                                                                                           | `1001`                                |
| `migrate.podSecurityContext.seccompProfile.type`            | Set the Job pod seccomp profile                                                                                                                   | `RuntimeDefault`                      |
| `migrate.containerSecurityContext.enabled`                  | Enable the migration container Security Context                                                                                                   | `true`                                |
| `migrate.containerSecurityContext.seLinuxOptions`           | SELinux options                                                                                                                                   | `{}`                                  |
| `migrate.containerSecurityContext.runAsUser`                | runAsUser                                                                                                                                         | `1001`                                |
| `migrate.containerSecurityContext.runAsGroup`               | runAsGroup                                                                                                                                        | `1001`                                |
| `migrate.containerSecurityContext.runAsNonRoot`             | runAsNonRoot                                                                                                                                      | `true`                                |
| `migrate.containerSecurityContext.privileged`               | privileged                                                                                                                                        | `false`                               |
| `migrate.containerSecurityContext.readOnlyRootFilesystem`   | readOnlyRootFilesystem (an emptyDir is mounted at /tmp)                                                                                           | `true`                                |
| `migrate.containerSecurityContext.allowPrivilegeEscalation` | allowPrivilegeEscalation                                                                                                                          | `false`                               |
| `migrate.containerSecurityContext.capabilities.drop`        | Capabilities to drop                                                                                                                              | `["ALL"]`                             |
| `migrate.containerSecurityContext.seccompProfile.type`      | Seccomp profile                                                                                                                                   | `RuntimeDefault`                      |
| `migrate.podLabels`                                         | Extra labels for the Job pod                                                                                                                      | `{}`                                  |
| `migrate.podAnnotations`                                    | Extra annotations for the Job pod                                                                                                                 | `{}`                                  |
| `migrate.nodeSelector`                                      | Node labels for the Job pod                                                                                                                       | `{}`                                  |
| `migrate.tolerations`                                       | Tolerations for the Job pod                                                                                                                       | `[]`                                  |
| `migrate.extraVolumes`                                      | Extra volumes for the Job pod                                                                                                                     | `[]`                                  |
| `migrate.extraVolumeMounts`                                 | Extra volume mounts for the migration container                                                                                                   | `[]`                                  |

### RBAC parameters

| Name                                          | Description                                                                      | Value   |
| --------------------------------------------- | -------------------------------------------------------------------------------- | ------- |
| `serviceAccount.create`                       | Create a ServiceAccount for this service                                         | `true`  |
| `serviceAccount.name`                         | ServiceAccount name (defaults to the fullname when created, `default` otherwise) | `""`    |
| `serviceAccount.annotations`                  | Annotations for the ServiceAccount (e.g. workload identity)                      | `{}`    |
| `serviceAccount.automountServiceAccountToken` | Automount the token on the ServiceAccount                                        | `false` |
| `rbac.create`                                 | Create a Role and RoleBinding for the ServiceAccount                             | `false` |
| `rbac.rules`                                  | Role rules                                                                       | `[]`    |
