<!--- app-name: Debezium Server -->

# StarCi Helm chart for Debezium Server

Debezium Server 3.7 from the upstream [`quay.io/debezium/server`](https://quay.io/repository/debezium/server) image: it reads a PostgreSQL logical replication slot and writes every row change to Redis streams.
Used when an app picks the cdc wake option. There is no Bitnami Debezium chart: this chart follows the layout and the values conventions of the [Bitnami charts](https://github.com/bitnami/charts) and is built on the [Bitnami `common` library chart](https://github.com/bitnami/charts/tree/main/bitnami/common).

## TL;DR

```console
kubectl create secret generic cdc-pg --from-literal=password='<the replication user password>'
kubectl create secret generic cdc-redis --from-literal=redis-password='<the redis password>'
helm install my-release oci://ghcr.io/starci183/charts/debezium-server \
  --set source.postgresql.host=my-postgresql --set source.postgresql.database=app \
  --set source.postgresql.user=app --set source.postgresql.existingSecret=cdc-pg \
  --set sink.redis.address=my-redis:6379 --set sink.redis.existingSecret=cdc-redis
```

## Introduction

This chart bootstraps one [Debezium Server](https://debezium.io/documentation/reference/stable/operations/debezium-server.html) on [Kubernetes](https://kubernetes.io) using [Helm](https://helm.sh).
The image is the upstream `quay.io/debezium/server:3.7.1.Final` (uid 185, group 0), used as is and pinned by its index digest.

How it works:

- **Source.** The PostgreSQL connector (`pgoutput` plugin) reads the slot `source.postgresql.slotName` through the publication `source.postgresql.publicationName`, which Debezium creates for `source.postgresql.tableIncludeList` (`publicationAutocreateMode: filtered`). PostgreSQL must run with `wal_level=logical`: with the starci `postgresql` chart, set `primary.walLevel: logical`. The user needs the REPLICATION attribute (and table ownership or superuser to create the publication).
- **Sink.** Each change event is an `XADD` to a Redis stream named after its topic, `<topicPrefix>.<schema>.<table>` (for example `cdc.public.orders`), with the fields `key` and `value` (`sink.redis.messageFormat: compact`). `sink.redis.streamName` sends every table to one stream instead (a `RegexRouter` transform).
- **Configuration.** The chart renders `application.properties` into a ConfigMap mounted at `/debezium/config/application.properties` (where the image's `run.sh` looks), with a checksum annotation that restarts the pod on change. `extraProperties` adds any other `debezium.*` or `quarkus.*` property; `existingConfigmap` replaces the file.
- **Credentials: existingSecret only.** No Secret is generated. The PostgreSQL password (`source.postgresql.existingSecret`, required) and the optional Redis password (`sink.redis.existingSecret`) are injected as the env variables `DEBEZIUM_SOURCE_DATABASE_PASSWORD` and `DEBEZIUM_SINK_REDIS_PASSWORD`, and the properties file refers to them as `${DEBEZIUM_SOURCE_DATABASE_PASSWORD}` and `${DEBEZIUM_SINK_REDIS_PASSWORD}` (Quarkus property expansion), so no password is ever written to the ConfigMap.
- **Health** is Quarkus SmallRye Health on port 8080: startup `/q/health/started`, liveness `/q/health/live`, readiness `/q/health/ready`.
- **Metrics.** `metrics.enabled` sets `JMX_EXPORTER_PORT`, which makes the image's `run.sh` attach the bundled Prometheus JMX exporter agent (`config/metrics.yml`), and adds a metrics Service and an optional ServiceMonitor.
- **One instance.** `replicaCount` is 0 or 1 (the schema rejects 2): two servers would read the same slot. The Deployment uses the `Recreate` strategy so the old pod releases the slot before the new one starts.

## Offset storage

Debezium records how far it has read (the LSN) in an offset store.

- `offsetStorage.type: redis` (default) uses `io.debezium.storage.redis.offset.RedisOffsetBackingStore`, on the same Redis connection as the sink, in the hash `offsetStorage.redis.key` (`metadata:debezium:offsets`). The offsets live beside the streams they describe, so they are lost or restored together, and the pod keeps no state: the workload is a Deployment.
- `offsetStorage.type: file` uses `org.apache.kafka.connect.storage.FileOffsetBackingStore` with `/debezium/data/offsets.dat` on a PersistentVolumeClaim (`offsetStorage.persistence.*`): the workload becomes a StatefulSet. Use it when the Redis that receives the streams must not hold anything else.

The PostgreSQL connector keeps no schema history, so no schema history store is configured.

The replication slot outlives the release: when the cdc wake option is turned off, drop it (`SELECT pg_drop_replication_slot('debezium');`) or PostgreSQL keeps WAL for it.

## Prerequisites

- Kubernetes 1.23+
- Helm 3.8.0+ (OCI) or Helm 4
- PostgreSQL with `wal_level=logical` and a user with REPLICATION
- Redis 6.2+ reachable from the namespace

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                                                                                                                                                       | Value   |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                                                                                                                                                      | `""`    |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                                                                                                                                                   | `[]`    |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                                                                                                                                                              | `""`    |
| `global.security.allowInsecureImages`                 | Allows skipping image verification                                                                                                                                                                                                                                                                                                                                | `false` |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections of the workload to make them compatible with Openshift restricted-v2 SCC: remove runAsUser, runAsGroup and fsGroup and let the platform use their allowed default IDs. Possible values: auto (apply if the detected running cluster is Openshift), force (perform the adaptation always), disabled (do not perform adaptation) | `auto`  |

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
| `diagnosticMode.command` | Command to override all containers in the workload                                      | `["sleep"]`     |
| `diagnosticMode.args`    | Args to override all containers in the workload                                         | `["infinity"]`  |

### Debezium Server Image parameters

| Name                | Description                                                                                                     | Value                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `image.registry`    | Debezium Server image registry                                                                                  | `quay.io`                                                                 |
| `image.repository`  | Debezium Server image repository                                                                                | `debezium/server`                                                         |
| `image.tag`         | Debezium Server image tag (immutable tags are recommended)                                                      | `3.7.1.Final`                                                             |
| `image.digest`      | Debezium Server image digest in the way sha256:aa.... Please note this parameter, if set, will override the tag | `sha256:58747e64da5f92301fc96dbdc56effea89a375967f23e07d9afdce1980af45fb` |
| `image.pullPolicy`  | Debezium Server image pull policy                                                                               | `IfNotPresent`                                                            |
| `image.pullSecrets` | Debezium Server image pull secrets                                                                              | `[]`                                                                      |

### Source: PostgreSQL connector

| Name                                          | Description                                                                                                                       | Value             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `source.postgresql.host`                      | PostgreSQL host (REQUIRED, `database.hostname`)                                                                                   | `""`              |
| `source.postgresql.port`                      | PostgreSQL port (`database.port`)                                                                                                 | `5432`            |
| `source.postgresql.database`                  | Database to capture (REQUIRED, `database.dbname`)                                                                                 | `""`              |
| `source.postgresql.user`                      | User with the REPLICATION attribute (`database.user`)                                                                             | `postgres`        |
| `source.postgresql.existingSecret`            | Existing Secret with the PostgreSQL password (REQUIRED, the chart never generates one)                                            | `""`              |
| `source.postgresql.existingSecretPasswordKey` | Key in `source.postgresql.existingSecret` with the password                                                                       | `password`        |
| `source.postgresql.tableIncludeList`          | Comma-separated `schema.table` regular expressions to capture (`table.include.list`), empty for all tables                        | `""`              |
| `source.postgresql.slotName`                  | Logical replication slot name (`slot.name`)                                                                                       | `debezium`        |
| `source.postgresql.publicationName`           | Publication name (`publication.name`)                                                                                             | `dbz_publication` |
| `source.postgresql.plugin`                    | Logical decoding plugin (`plugin.name`)                                                                                           | `pgoutput`        |
| `source.postgresql.publicationAutocreateMode` | Publication auto-creation (`publication.autocreate.mode`): `filtered` (the include list), `all_tables`, `no_tables` or `disabled` | `filtered`        |
| `source.postgresql.snapshotMode`              | Snapshot mode (`snapshot.mode`), e.g. `initial`, `no_data`, `when_needed`                                                         | `initial`         |
| `source.postgresql.topicPrefix`               | Topic prefix (`topic.prefix`): change events of a table go to `<topicPrefix>.<schema>.<table>`                                    | `cdc`             |
| `source.postgresql.sslMode`                   | SSL mode (`database.sslmode`)                                                                                                     | `disable`         |

### Sink: Redis streams

| Name                                   | Description                                                                                                                        | Value            |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `sink.redis.address`                   | Redis `host:port` (REQUIRED, `debezium.sink.redis.address`)                                                                        | `""`             |
| `sink.redis.streamName`                | One stream for every table (a RegexRouter transform renames every topic). Empty: one stream per table, named after the topic       | `""`             |
| `sink.redis.user`                      | Redis ACL user (`debezium.sink.redis.user`), empty for the default user                                                            | `""`             |
| `sink.redis.existingSecret`            | Existing Secret with the Redis password (empty: Redis without a password)                                                          | `""`             |
| `sink.redis.existingSecretPasswordKey` | Key in `sink.redis.existingSecret` with the password                                                                               | `redis-password` |
| `sink.redis.ssl`                       | Connect to Redis with TLS (`debezium.sink.redis.ssl.enabled`)                                                                      | `false`          |
| `sink.redis.messageFormat`             | Stream entry format (`debezium.sink.redis.message.format`): `compact` (one `key` and `value` field) or `extended` (adds headers)   | `compact`        |
| `sink.redis.memoryThresholdPercentage` | Stop writing when Redis uses more than this share of `maxmemory` (`debezium.sink.redis.memory.threshold.percentage`), 0 to disable | `85`             |

### Offset storage

| Name                                      | Description                                                                | Value                       |
| ----------------------------------------- | -------------------------------------------------------------------------- | --------------------------- |
| `offsetStorage.type`                      | Offset store: `redis` or `file`                                            | `redis`                     |
| `offsetStorage.flushIntervalMs`           | Offset flush interval in milliseconds (`offset.flush.interval.ms`)         | `5000`                      |
| `offsetStorage.redis.key`                 | Redis hash holding the offsets (`offset.storage.redis.key`)                | `metadata:debezium:offsets` |
| `offsetStorage.persistence.enabled`       | Keep /debezium/data on a PVC (false: an emptyDir, offsets lost on restart) | `true`                      |
| `offsetStorage.persistence.existingClaim` | Use an existing PVC instead of the StatefulSet volume claim template       | `""`                        |
| `offsetStorage.persistence.storageClass`  | PVC Storage Class                                                          | `""`                        |
| `offsetStorage.persistence.accessModes`   | PVC Access Modes                                                           | `["ReadWriteOnce"]`         |
| `offsetStorage.persistence.size`          | PVC Storage Request                                                        | `1Gi`                       |
| `offsetStorage.persistence.annotations`   | Annotations for the PVC                                                    | `{}`                        |

### Debezium Server configuration parameters

| Name                | Description                                                                                                                              | Value   |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `logLevel`          | Root log level (`quarkus.log.level`)                                                                                                     | `INFO`  |
| `logJson`           | Log in JSON (`quarkus.log.console.json`)                                                                                                 | `false` |
| `extraProperties`   | Extra application.properties entries (key: property, value: string, tpl rendered), e.g. `debezium.source.heartbeat.interval.ms: "10000"` | `{}`    |
| `existingConfigmap` | ConfigMap with a complete `application.properties` (replaces the rendered one; passwords still come from the env)                        | `""`    |

### Debezium Server workload parameters

| Name                                                | Description                                                                                                                                                                                                       | Value                       |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `replicaCount`                                      | Number of Debezium Server replicas (0 or 1: two would read the same replication slot)                                                                                                                             | `1`                         |
| `containerPorts.http`                               | Debezium Server HTTP port (Quarkus: health at /q/health)                                                                                                                                                          | `8080`                      |
| `extraContainerPorts`                               | Array of additional container ports                                                                                                                                                                               | `[]`                        |
| `command`                                           | Override default container command (useful when using custom images)                                                                                                                                              | `[]`                        |
| `args`                                              | Override default container args (useful when using custom images)                                                                                                                                                 | `[]`                        |
| `javaOpts`                                          | JVM options (`JAVA_OPTS`)                                                                                                                                                                                         | `-XX:MaxRAMPercentage=75.0` |
| `startupProbe.enabled`                              | Enable startupProbe (GET /q/health/started)                                                                                                                                                                       | `true`                      |
| `startupProbe.initialDelaySeconds`                  | Initial delay seconds for startupProbe                                                                                                                                                                            | `5`                         |
| `startupProbe.periodSeconds`                        | Period seconds for startupProbe                                                                                                                                                                                   | `5`                         |
| `startupProbe.timeoutSeconds`                       | Timeout seconds for startupProbe                                                                                                                                                                                  | `3`                         |
| `startupProbe.failureThreshold`                     | Failure threshold for startupProbe                                                                                                                                                                                | `60`                        |
| `startupProbe.successThreshold`                     | Success threshold for startupProbe                                                                                                                                                                                | `1`                         |
| `livenessProbe.enabled`                             | Enable livenessProbe (GET /q/health/live)                                                                                                                                                                         | `true`                      |
| `livenessProbe.initialDelaySeconds`                 | Initial delay seconds for livenessProbe                                                                                                                                                                           | `0`                         |
| `livenessProbe.periodSeconds`                       | Period seconds for livenessProbe                                                                                                                                                                                  | `10`                        |
| `livenessProbe.timeoutSeconds`                      | Timeout seconds for livenessProbe                                                                                                                                                                                 | `3`                         |
| `livenessProbe.failureThreshold`                    | Failure threshold for livenessProbe                                                                                                                                                                               | `3`                         |
| `livenessProbe.successThreshold`                    | Success threshold for livenessProbe                                                                                                                                                                               | `1`                         |
| `readinessProbe.enabled`                            | Enable readinessProbe (GET /q/health/ready)                                                                                                                                                                       | `true`                      |
| `readinessProbe.initialDelaySeconds`                | Initial delay seconds for readinessProbe                                                                                                                                                                          | `0`                         |
| `readinessProbe.periodSeconds`                      | Period seconds for readinessProbe                                                                                                                                                                                 | `10`                        |
| `readinessProbe.timeoutSeconds`                     | Timeout seconds for readinessProbe                                                                                                                                                                                | `3`                         |
| `readinessProbe.failureThreshold`                   | Failure threshold for readinessProbe                                                                                                                                                                              | `3`                         |
| `readinessProbe.successThreshold`                   | Success threshold for readinessProbe                                                                                                                                                                              | `1`                         |
| `customStartupProbe`                                | Custom startupProbe that overrides the default one                                                                                                                                                                | `{}`                        |
| `customLivenessProbe`                               | Custom livenessProbe that overrides the default one                                                                                                                                                               | `{}`                        |
| `customReadinessProbe`                              | Custom readinessProbe that overrides the default one                                                                                                                                                              | `{}`                        |
| `resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if resources is set (resources is recommended for production). | `small`                     |
| `resources`                                         | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                                 | `{}`                        |
| `podSecurityContext.enabled`                        | Enabled pods' Security Context                                                                                                                                                                                    | `true`                      |
| `podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                                                                                | `Always`                    |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                                                                    | `[]`                        |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                                                                       | `[]`                        |
| `podSecurityContext.fsGroup`                        | Set pod's Security Context fsGroup (the image's files belong to group 0)                                                                                                                                          | `185`                       |
| `containerSecurityContext.enabled`                  | Enabled containers' Security Context                                                                                                                                                                              | `true`                      |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                                                                  | `{}`                        |
| `containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser                                                                                                                                                                        | `185`                       |
| `containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                                                                                       | `0`                         |
| `containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                                                                                     | `true`                      |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                                                                       | `false`                     |
| `containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem                                                                                                                                                           | `true`                      |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                                                                         | `false`                     |
| `containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                                                                                | `["ALL"]`                   |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                                                                  | `RuntimeDefault`            |
| `automountServiceAccountToken`                      | Mount Service Account token in pod                                                                                                                                                                                | `false`                     |
| `hostAliases`                                       | Add deployment host aliases                                                                                                                                                                                       | `[]`                        |
| `podLabels`                                         | Additional pod labels                                                                                                                                                                                             | `{}`                        |
| `podAnnotations`                                    | Additional pod annotations                                                                                                                                                                                        | `{}`                        |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                               | `""`                        |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                          | `soft`                      |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                         | `""`                        |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set.                                                                                                                                                            | `""`                        |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set.                                                                                                                                                         | `[]`                        |
| `affinity`                                          | Affinity for pod assignment                                                                                                                                                                                       | `{}`                        |
| `nodeSelector`                                      | Node labels for pod assignment                                                                                                                                                                                    | `{}`                        |
| `tolerations`                                       | Tolerations for pod assignment                                                                                                                                                                                    | `[]`                        |
| `priorityClassName`                                 | Priority class name                                                                                                                                                                                               | `""`                        |
| `schedulerName`                                     | Name of the k8s scheduler (other than default)                                                                                                                                                                    | `""`                        |
| `topologySpreadConstraints`                         | Topology Spread Constraints for pod assignment                                                                                                                                                                    | `[]`                        |
| `terminationGracePeriodSeconds`                     | Seconds the pod needs to terminate gracefully (Debezium flushes offsets on stop)                                                                                                                                  | `30`                        |
| `updateStrategy.type`                               | Workload update strategy: `Recreate` for the Deployment (the old pod must release the slot first), `RollingUpdate` for the StatefulSet                                                                            | `Recreate`                  |
| `updateStrategy.rollingUpdate`                      | Rolling update parameters                                                                                                                                                                                         | `{}`                        |
| `extraVolumes`                                      | Optionally specify extra list of additional volumes                                                                                                                                                               | `[]`                        |
| `extraVolumeMounts`                                 | Optionally specify extra list of additional volumeMounts                                                                                                                                                          | `[]`                        |
| `initContainers`                                    | Add additional init containers                                                                                                                                                                                    | `[]`                        |
| `sidecars`                                          | Add additional sidecar containers                                                                                                                                                                                 | `[]`                        |
| `lifecycleHooks`                                    | Lifecycle hooks for the container                                                                                                                                                                                 | `{}`                        |
| `extraEnvVars`                                      | Array with extra environment variables                                                                                                                                                                            | `[]`                        |
| `extraEnvVarsCM`                                    | Name of existing ConfigMap containing extra env vars                                                                                                                                                              | `""`                        |
| `extraEnvVarsSecret`                                | Name of existing Secret containing extra env vars                                                                                                                                                                 | `""`                        |
| `dnsPolicy`                                         | DNS Policy for pod                                                                                                                                                                                                | `""`                        |
| `dnsConfig`                                         | DNS Configuration pod                                                                                                                                                                                             | `{}`                        |
| `pdb.create`                                        | Enable a Pod Disruption Budget creation                                                                                                                                                                           | `true`                      |
| `pdb.minAvailable`                                  | Minimum number/percentage of pods that should remain scheduled                                                                                                                                                    | `""`                        |
| `pdb.maxUnavailable`                                | Maximum number/percentage of pods that may be made unavailable. Defaults to `1` if both `pdb.minAvailable` and `pdb.maxUnavailable` are empty.                                                                    | `""`                        |

### Traffic Exposure Parameters

| Name                                    | Description                                                                       | Value       |
| --------------------------------------- | --------------------------------------------------------------------------------- | ----------- |
| `service.type`                          | Service type                                                                      | `ClusterIP` |
| `service.ports.http`                    | Service HTTP port                                                                 | `8080`      |
| `service.clusterIP`                     | Service Cluster IP                                                                | `""`        |
| `service.annotations`                   | Additional custom annotations for the Service                                     | `{}`        |
| `service.extraPorts`                    | Extra ports to expose                                                             | `[]`        |
| `networkPolicy.enabled`                 | Specifies whether a NetworkPolicy should be created                               | `true`      |
| `networkPolicy.allowExternal`           | Don't require client label for connections                                        | `true`      |
| `networkPolicy.allowExternalEgress`     | Allow the pod to access any range of port and all destinations.                   | `true`      |
| `networkPolicy.extraIngress`            | Add extra ingress rules to the NetworkPolicy                                      | `[]`        |
| `networkPolicy.extraEgress`             | Add extra egress rules to the NetworkPolicy (ignored if allowExternalEgress=true) | `[]`        |
| `networkPolicy.ingressNSMatchLabels`    | Labels to match to allow traffic from other namespaces                            | `{}`        |
| `networkPolicy.ingressNSPodMatchLabels` | Pod labels to match to allow traffic from other namespaces                        | `{}`        |

### Metrics parameters

| Name                                       | Description                                                                           | Value   |
| ------------------------------------------ | ------------------------------------------------------------------------------------- | ------- |
| `metrics.enabled`                          | Start the JMX exporter agent and create the metrics Service                           | `false` |
| `metrics.containerPort`                    | JMX exporter port (`JMX_EXPORTER_PORT`)                                               | `9404`  |
| `metrics.service.port`                     | Metrics service port                                                                  | `9404`  |
| `metrics.service.annotations`              | Annotations for the metrics service                                                   | `{}`    |
| `metrics.serviceMonitor.enabled`           | Create ServiceMonitor Resource for scraping metrics using PrometheusOperator          | `false` |
| `metrics.serviceMonitor.namespace`         | Namespace which Prometheus is running in                                              | `""`    |
| `metrics.serviceMonitor.interval`          | Interval at which metrics should be scraped                                           | `30s`   |
| `metrics.serviceMonitor.scrapeTimeout`     | Specify the timeout after which the scrape is ended                                   | `""`    |
| `metrics.serviceMonitor.labels`            | Additional labels that can be used so ServiceMonitor will be discovered by Prometheus | `{}`    |
| `metrics.serviceMonitor.annotations`       | Additional annotations for the ServiceMonitor                                         | `{}`    |
| `metrics.serviceMonitor.selector`          | Prometheus instance selector labels                                                   | `{}`    |
| `metrics.serviceMonitor.relabelings`       | RelabelConfigs to apply to samples before scraping                                    | `[]`    |
| `metrics.serviceMonitor.metricRelabelings` | MetricRelabelConfigs to apply to samples before ingestion                             | `[]`    |
| `metrics.serviceMonitor.honorLabels`       | honorLabels chooses the metric's labels on collisions with target labels              | `false` |
| `metrics.serviceMonitor.jobLabel`          | The name of the label on the target service to use as the job name in prometheus.     | `""`    |

### Other Parameters

| Name                                          | Description                                                                                | Value   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | ------- |
| `serviceAccount.create`                       | Specifies whether a ServiceAccount should be created                                       | `true`  |
| `serviceAccount.name`                         | The name of the ServiceAccount to use.                                                     | `""`    |
| `serviceAccount.automountServiceAccountToken` | Automount service account token for the server service account                             | `false` |
| `serviceAccount.annotations`                  | Annotations for service account. Evaluated as a template. Only used if `create` is `true`. | `{}`    |

## License

Copyright StarCi. Licensed under the Apache License, Version 2.0. Built on the Bitnami `common` library chart (Copyright Broadcom, Inc., Apache-2.0).
