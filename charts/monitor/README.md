<!--- app-name: StarCi monitor -->

# StarCi Helm chart for the monitoring centre

One release with the whole centre: Prometheus, Alertmanager, Loki, Grafana, Tempo, blackbox, GlitchTip (web, worker, PostgreSQL, Redis), the
ingest door and the monitor bot, each with its own switch. Built on the Bitnami `common` library chart; PostgreSQL and Redis are this
repository's charts.

## TL;DR

```console
kubectl create namespace monitor
kubectl label namespace monitor pod-security.kubernetes.io/enforce=restricted
# create the Secrets below, then
helm upgrade --install monitor oci://ghcr.io/starci183/charts/monitor -n monitor -f values.k3s-ops.yaml --atomic --timeout 10m
```

The way back is `helm history monitor -n monitor` and `helm rollback monitor <revision> -n monitor`.

## Secrets

The chart generates no credential. On a cluster the install stops with one sentence while a Secret or a key is missing.

| values name | keys | needed when |
|---|---|---|
| `grafana.existingSecret` | `admin-password`, `secret-key` | Grafana |
| `glitchtip.existingSecret` | `secret-key` | GlitchTip |
| `postgresql.auth.existingSecret` | `postgres-password`, `password` | GlitchTip |
| `redis.auth.existingSecret` | `redis-password` (letters and digits: it stands in a URL) | GlitchTip |
| `door.existingSecret` | one `<app>.<instance>` per fixed instance | an app with `fixed` |
| `bot.existingSecret` | each `bot.bots[].tokenKey` | the bot with bots |
| `backup.s3.existingSecret` | `access-key`, `secret-key` | backup |

## The bot

The bot reads an app by the `stack` label of its series and log streams (`bot.bots[].stack`, as `probe-prod`), which the app's collector
puts on what it sends; its log streams also carry `service`. An alert reaches the bot of its stack, in Vietnamese, with a button to the
Grafana board (when Grafana has a public name) and one to the related command. Its image is `images/monitor-bot`, published by CI.

## An app's own alert rules
The chart holds the shared rules only. An app keeps its rules, and their promtool cases, in its own repository as a plain Prometheus rule file
(`groups:`), and hands it over at install and at every upgrade, under the stack it alerts (an `alertStack` of `door.apps` or a `stack` of
`bot.bots`):

```sh
helm upgrade --install monitor charts/monitor -n monitor -f charts/monitor/values.k3s-ops.yaml --set-file prometheus.appRules.<stack>=<rule file>
```

A values file that holds `prometheus.appRules.<stack>.groups` and is given with `-f` does the same. The chart writes `stack: <stack>` on every
rule. `door.apps.<app>.twins` names shared rules not messaged twice for that app's own instances. An upgrade without the file drops the rules.

## What reaches nobody
Without a bot for its stack an alert goes to the receiver `no-receiver`: nothing is sent. Until an owner has sent `/start`, and whenever
Telegram refuses a message, the bot answers Alertmanager with 500: the alert stays firing, is sent again, and nothing is kept in the bot's
memory, so a restart loses none. The learned chats are a file on the bot's volume. A bot that cannot reach Telegram or knows no chat stays
alive (a restart mends neither); `/healthz` says so in words and `/metrics` as `monitor_bot_listening` and `monitor_bot_chat_known`. The
home board's first panel counts all three: no bot, failed sends, bots that do not listen.

## The door

One name for every signal. Who sends is the `Authorization: Bearer` token: a fixed token of `door.existingSecret`, or the answer of the one
app that sets `verify`. The door writes the app's label itself; a value the client sent for it is replaced.

| path | takes | goes to |
|---|---|---|
| `/api/v1/write` | Prometheus remote write | vmagent, then Prometheus |
| `/loki/api/v1/push` | Loki push | the collector, then Loki |
| `/v1/traces` | OTLP over HTTP | the collector, then Tempo |
| `/api/<project>/envelope/` | Sentry envelopes (the DSN's key, checked by GlitchTip) | GlitchTip |

A wrong token is 401, a body over the signal's limit 413, a sender over its rate 429; a verify door that does not answer is 503 with
`Retry-After`, which the senders retry.

## Restricted pods

Every pod runs as a non-root user with a read-only root file system, no capability, no privilege escalation, the runtime's seccomp profile and
no service-account token. The chart makes no ClusterRole. The one cluster-wide object is the StorageClass of `retainClass.create`.

## Cluster rights

With `kubernetes.enabled` the release reads the cluster it runs in, and nothing of it can write. `<namespace>-monitor-prometheus`: list
and watch nodes, get `nodes/metrics` (the kubelet's volume and container figures). `<namespace>-monitor-kube-state-metrics`: list and watch
nodes, namespaces, pods, volume claims, volumes, deployments, statefulsets, daemonsets, replicasets, jobs and cronjobs; no Secret and no
ConfigMap. Only these two pods mount a token. A `local-path` volume reports the whole disk as its size, so there the node's disk rule is the
one that means something.

## Storage

k3s's `local-path` class holds no volume to its size and deletes the data with its claim. Retention bounds Prometheus (time and size), Loki
(time and ingestion rate), Tempo (time), GlitchTip (days) and vmagent's queue (size); the collector reports the fill of the disk, and the
alert `HostDiskFull` watches it. Claims carry `helm.sh/resource-policy: keep`, so `helm uninstall` leaves the data; `retainClass.create`
also keeps the data when a claim is deleted.

## Backup and restore

`backup.enabled` runs a nightly CronJob: `pg_dump` of GlitchTip's database and a consistent copy of Grafana's, to the bucket of `backup.s3`.
Metrics, logs and traces are not backed up; after a lost volume they start empty, by design. A restore **replaces** GlitchTip's schema (one
transaction: a dump that does not load leaves the database as it was) and Grafana's database. To restore one stamp, stop what writes, delete an
earlier `monitor-restore` Job and apply the one the chart renders:

```console
kubectl -n monitor scale deploy/monitor-glitchtip deploy/monitor-glitchtip-worker deploy/monitor-grafana --replicas=0
helm template monitor . -n monitor -f <values> --set restore.enabled=true --set restore.stamp=<stamp> -s templates/restore.yaml | kubectl -n monitor apply -f -
kubectl -n monitor wait --for=condition=complete job/monitor-restore --timeout=10m
helm upgrade monitor . -n monitor -f <values>
```

## Parameters

### Global parameters

| Name                                  | Description                                          | Value   |
| ------------------------------------- | ---------------------------------------------------- | ------- |
| `global.imageRegistry`                | Global Docker image registry                         | `""`    |
| `global.imagePullSecrets`             | Global Docker registry secret names as an array      | `[]`    |
| `global.defaultStorageClass`          | Global default StorageClass for Persistent Volume(s) | `""`    |
| `global.security.allowInsecureImages` | Allows skipping image verification                   | `false` |

### Common parameters

| Name                | Description                                        | Value           |
| ------------------- | -------------------------------------------------- | --------------- |
| `nameOverride`      | String to partially override common.names.fullname | `""`            |
| `fullnameOverride`  | String to fully override common.names.fullname     | `""`            |
| `namespaceOverride` | String to fully override common.names.namespace    | `""`            |
| `commonLabels`      | Labels to add to all deployed objects              | `{}`            |
| `clusterDomain`     | Kubernetes cluster domain                          | `cluster.local` |
| `extraDeploy`       | Array of extra objects to deploy with the release  | `[]`            |
| `nodeSelector`      | Node labels every pod of the chart needs           | `{}`            |

### Storage

| Name                          | Description                                                                                               | Value                   |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------- |
| `retainClass.create`          | Create a StorageClass that keeps the data of a deleted claim (cluster-scoped, made once at the install)   | `false`                 |
| `retainClass.name`            | Its name; set global.defaultStorageClass to it so every volume uses it                                    | `monitor-retain`        |
| `retainClass.provisioner`     | Its provisioner                                                                                           | `rancher.io/local-path` |
| `serverName`                  | The `server` label of every series Prometheus sends out, and the name the bot gives the machine           | `monitor`               |
| `health.memoryAlertPercent`   | Memory use at which a host alert fires                                                                    | `90`                    |
| `health.diskAlertPercent`     | Disk use at which a host alert fires                                                                      | `85`                    |
| `existingSecretCheck.enabled` | Stop the install when a named Secret or key is missing (false only where the release creates them itself) | `true`                  |

### Namespace limits

| Name                            | Description                                                  | Value  |
| ------------------------------- | ------------------------------------------------------------ | ------ |
| `quota.enabled`                 | Create the ResourceQuota and the LimitRange of the namespace | `true` |
| `quota.hard`                    | The ResourceQuota                                            | `{}`   |
| `quota.containerDefault`        | Limits of a container that declares none                     | `{}`   |
| `quota.containerDefaultRequest` | Requests of a container that declares none                   | `{}`   |

### Network policies

| Name                                                | Description                                                                                               | Value           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------- |
| `networkPolicy.enabled`                             | Deny everything in the namespace but what the parts need                                                  | `true`          |
| `networkPolicy.ingressController.namespaceSelector` | The namespace of the ingress controller                                                                   | `{}`            |
| `networkPolicy.ingressController.podSelector`       | The pods of the ingress controller                                                                        | `{}`            |
| `networkPolicy.ingressFrom`                         | Further peers that may reach the door and Grafana (a test sender, another collector)                      | `[]`            |
| `networkPolicy.botEgress`                           | Further egress rules of the bot, beyond HTTPS to the outside                                              | `[]`            |
| `networkPolicy.apiServer`                           | CIDRs of the API server and the nodes (ports 443, 6443 and the kubelet's 10250), for `kubernetes.enabled` | `["0.0.0.0/0"]` |
| `networkPolicy.backupEgress`                        | Further egress rules of the backup and restore pods, beyond HTTPS to the outside                          | `[]`            |

### Ingress

| Name                  | Description                   | Value     |
| --------------------- | ----------------------------- | --------- |
| `ingress.className`   | IngressClass of both names    | `traefik` |
| `ingress.annotations` | Annotations of both Ingresses | `{}`      |

### Prometheus

| Name                                  | Description                                                                                                                     | Value                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `prometheus.enabled`                  | Run Prometheus (the metrics store and the alert rules)                                                                          | `true`                                                                    |
| `prometheus.replicaCount`             | 0 or 1                                                                                                                          | `1`                                                                       |
| `prometheus.image.registry`           | Image registry                                                                                                                  | `docker.io`                                                               |
| `prometheus.image.repository`         | Image repository                                                                                                                | `prom/prometheus`                                                         |
| `prometheus.image.tag`                | Image tag                                                                                                                       | `v3.15.1`                                                                 |
| `prometheus.image.digest`             | Image digest                                                                                                                    | `sha256:fa3302279710be2f21a8301ec17a8b4f2301fd829bd113839b3b6b02b6f191a2` |
| `prometheus.image.pullPolicy`         | Image pull policy                                                                                                               | `IfNotPresent`                                                            |
| `prometheus.resources`                | Requests and limits                                                                                                             | `{}`                                                                      |
| `prometheus.persistence.size`         | Volume of the time series                                                                                                       | `20Gi`                                                                    |
| `prometheus.persistence.storageClass` | StorageClass of the volume                                                                                                      | `""`                                                                      |
| `prometheus.retention.time`           | How long a series is kept                                                                                                       | `30d`                                                                     |
| `prometheus.appRules`                 | An app's own rule files by the stack they alert: `<stack>: {groups: [...]}`, or `--set-file prometheus.appRules.<stack>=<file>` | `{}`                                                                      |
| `prometheus.retention.size`           | The most the blocks may take, the oldest dropped first                                                                          | `16GB`                                                                    |

### Alertmanager

| Name                                    | Description                                 | Value                                                                     |
| --------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `alertmanager.enabled`                  | Run Alertmanager                            | `true`                                                                    |
| `alertmanager.replicaCount`             | 0 or 1                                      | `1`                                                                       |
| `alertmanager.image.registry`           | Image registry                              | `docker.io`                                                               |
| `alertmanager.image.repository`         | Image repository                            | `prom/alertmanager`                                                       |
| `alertmanager.image.tag`                | Image tag                                   | `v0.34.2`                                                                 |
| `alertmanager.image.digest`             | Image digest                                | `sha256:39d8bb3966c694a124428a3a88fbcffd40bd069129ecd47c059f8a3f17c55f3b` |
| `alertmanager.image.pullPolicy`         | Image pull policy                           | `IfNotPresent`                                                            |
| `alertmanager.resources`                | Requests and limits                         | `{}`                                                                      |
| `alertmanager.persistence.size`         | Volume of silences and the notification log | `1Gi`                                                                     |
| `alertmanager.persistence.storageClass` | StorageClass of the volume                  | `""`                                                                      |
| `alertmanager.retention`                | How long its data is kept                   | `120h`                                                                    |

### Loki

| Name                            | Description                                                                                       | Value                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `loki.enabled`                  | Run Loki (the log store)                                                                          | `true`                                                                    |
| `loki.replicaCount`             | 0 or 1                                                                                            | `1`                                                                       |
| `loki.image.registry`           | Image registry                                                                                    | `docker.io`                                                               |
| `loki.image.repository`         | Image repository                                                                                  | `grafana/loki`                                                            |
| `loki.image.tag`                | Image tag                                                                                         | `3.7.9`                                                                   |
| `loki.image.digest`             | Image digest                                                                                      | `sha256:0db216b630ae1f348a1584c67f3cead8b4c1fc839169a39501db664744158e28` |
| `loki.image.pullPolicy`         | Image pull policy                                                                                 | `IfNotPresent`                                                            |
| `loki.resources`                | Requests and limits                                                                               | `{}`                                                                      |
| `loki.persistence.size`         | Volume of chunks and index                                                                        | `15Gi`                                                                    |
| `loki.persistence.storageClass` | StorageClass of the volume                                                                        | `""`                                                                      |
| `loki.retentionHours`           | Retention of every stream that is not an app's install (those keep the registry's logs.retention) | `168`                                                                     |
| `loki.ingestionRateMb`          | The most Loki takes a second, all senders together: it bounds how fast the volume can fill        | `4`                                                                       |
| `loki.ingestionBurstMb`         | The burst above it                                                                                | `8`                                                                       |

### Grafana

| Name                               | Description                                                                   | Value                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `grafana.enabled`                  | Run Grafana                                                                   | `true`                                                                    |
| `grafana.replicaCount`             | 0 or 1                                                                        | `1`                                                                       |
| `grafana.image.registry`           | Image registry                                                                | `docker.io`                                                               |
| `grafana.image.repository`         | Image repository                                                              | `grafana/grafana`                                                         |
| `grafana.image.tag`                | Image tag                                                                     | `13.3.0`                                                                  |
| `grafana.image.digest`             | Image digest                                                                  | `sha256:488984b716c0862639f91a698adbe2862677a5a07bad42da5f03f3030883b205` |
| `grafana.image.pullPolicy`         | Image pull policy                                                             | `IfNotPresent`                                                            |
| `grafana.existingSecret`           | Secret with the keys admin-password and secret-key                            | `""`                                                                      |
| `grafana.rootUrl`                  | The address the browser uses (the public name once it points here)            | `""`                                                                      |
| `grafana.resources`                | Requests and limits                                                           | `{}`                                                                      |
| `grafana.persistence.size`         | Volume of its database (users and preferences; boards are files of the chart) | `1Gi`                                                                     |
| `grafana.persistence.storageClass` | StorageClass of the volume                                                    | `""`                                                                      |
| `grafana.ingress.enabled`          | Publish Grafana                                                               | `false`                                                                   |
| `grafana.ingress.hostname`         | Its public name                                                               | `""`                                                                      |
| `grafana.ingress.tlsSecret`        | TLS Secret of the name; empty uses the controller's default certificate       | `""`                                                                      |

### Tempo

| Name                             | Description                                                       | Value                                                                     |
| -------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `tempo.enabled`                  | Run Tempo (the trace store); with it off the door takes no traces | `true`                                                                    |
| `tempo.replicaCount`             | 0 or 1                                                            | `1`                                                                       |
| `tempo.image.registry`           | Image registry                                                    | `docker.io`                                                               |
| `tempo.image.repository`         | Image repository                                                  | `grafana/tempo`                                                           |
| `tempo.image.tag`                | Image tag                                                         | `2.9.5`                                                                   |
| `tempo.image.digest`             | Image digest                                                      | `sha256:785fd6c81d7f26ff0973208cd7093ac6030e13946c288612ff32f02416941d3a` |
| `tempo.image.pullPolicy`         | Image pull policy                                                 | `IfNotPresent`                                                            |
| `tempo.resources`                | Requests and limits                                               | `{}`                                                                      |
| `tempo.persistence.size`         | Volume of the blocks                                              | `5Gi`                                                                     |
| `tempo.persistence.storageClass` | StorageClass of the volume                                        | `""`                                                                      |
| `tempo.retentionHours`           | How long a trace is kept                                          | `72`                                                                      |

### Blackbox exporter

| Name                        | Description                                                          | Value                                                                     |
| --------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `blackbox.enabled`          | Run the probes                                                       | `true`                                                                    |
| `blackbox.replicaCount`     | 0 or 1                                                               | `1`                                                                       |
| `blackbox.image.registry`   | Image registry                                                       | `docker.io`                                                               |
| `blackbox.image.repository` | Image repository                                                     | `prom/blackbox-exporter`                                                  |
| `blackbox.image.tag`        | Image tag                                                            | `v0.29.1`                                                                 |
| `blackbox.image.digest`     | Image digest                                                         | `sha256:ea1c7aa3ef3f307cd03e85f34abb604478ccb90b567fc690da0cd9776da76b13` |
| `blackbox.image.pullPolicy` | Image pull policy                                                    | `IfNotPresent`                                                            |
| `blackbox.resources`        | Requests and limits                                                  | `{}`                                                                      |
| `blackbox.targets`          | List of {url, stack}: what is probed, and the stack its alerts carry | `[]`                                                                      |

### The cluster the chart runs in

| Name                                           | Description                           | Value                                                                     |
| ---------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `kubernetes.enabled`                           | Watch the cluster the release runs in | `true`                                                                    |
| `kubernetes.kubeStateMetrics.image.registry`   | Image registry                        | `registry.k8s.io`                                                         |
| `kubernetes.kubeStateMetrics.image.repository` | Image repository                      | `kube-state-metrics/kube-state-metrics`                                   |
| `kubernetes.kubeStateMetrics.image.tag`        | Image tag                             | `v2.19.0`                                                                 |
| `kubernetes.kubeStateMetrics.image.digest`     | Image digest                          | `sha256:6b2f0b6f2f86ac5b1aa883a033a8dd55bb96c16d191ec973393bdaadaddac914` |
| `kubernetes.kubeStateMetrics.image.pullPolicy` | Image pull policy                     | `IfNotPresent`                                                            |
| `kubernetes.kubeStateMetrics.resources`        | Requests and limits                   | `{}`                                                                      |

### The ingest door

| Name                                    | Description                                                                                           | Value                                                                     |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `door.enabled`                          | Run the door and its pipelines                                                                        | `true`                                                                    |
| `door.replicaCount`                     | 0 or 1                                                                                                | `1`                                                                       |
| `door.registryFile`                     | Start from the app registry of files/ingest.yaml                                                      | `true`                                                                    |
| `door.apps`                             | Apps added to or changing the registry: {<app>: {label, alertStack, fixed, verify, header, logs}}     | `{}`                                                                      |
| `door.existingSecret`                   | Secret with one key <app>.<instance> per fixed instance, its value the push token                     | `""`                                                                      |
| `door.limits`                           | Per token: request rate, burst and largest body of each signal                                        | `{}`                                                                      |
| `door.addressLimit`                     | Per sender address, only for a token no app holds fixed: request rate and burst; and open connections | `{}`                                                                      |
| `door.ingress.enabled`                  | Publish the door                                                                                      | `false`                                                                   |
| `door.ingress.hostname`                 | Its public name                                                                                       | `ingest.monitor.starci.org`                                               |
| `door.ingress.tlsSecret`                | TLS Secret of the name; empty uses the controller's default certificate                               | `""`                                                                      |
| `door.image.registry`                   | Gateway (nginx) image registry                                                                        | `docker.io`                                                               |
| `door.image.repository`                 | Gateway image repository                                                                              | `library/nginx`                                                           |
| `door.image.tag`                        | Gateway image tag                                                                                     | `1.30.9-alpine`                                                           |
| `door.image.digest`                     | Gateway image digest                                                                                  | `sha256:f4d899d80aace5e118306956588eb256be0a1bcac97058d98e4788cd1c9082d5` |
| `door.image.pullPolicy`                 | Gateway image pull policy                                                                             | `IfNotPresent`                                                            |
| `door.resources`                        | Requests and limits of the gateway                                                                    | `{}`                                                                      |
| `door.metrics.image.registry`           | vmagent image registry                                                                                | `docker.io`                                                               |
| `door.metrics.image.repository`         | vmagent image repository                                                                              | `victoriametrics/vmagent`                                                 |
| `door.metrics.image.tag`                | vmagent image tag                                                                                     | `v1.158.0`                                                                |
| `door.metrics.image.digest`             | vmagent image digest                                                                                  | `sha256:3eeb7e7607687d926a2d70379575e0e087715a61a1d779c5e808ab7ca87c69d3` |
| `door.metrics.image.pullPolicy`         | vmagent image pull policy                                                                             | `IfNotPresent`                                                            |
| `door.metrics.resources`                | Requests and limits of vmagent                                                                        | `{}`                                                                      |
| `door.metrics.persistence.size`         | Volume of vmagent's queue                                                                             | `5Gi`                                                                     |
| `door.metrics.persistence.storageClass` | StorageClass of the volume                                                                            | `""`                                                                      |
| `door.metrics.queueSize`                | The most the queue holds while Prometheus is away, the oldest dropped first                           | `4GB`                                                                     |
| `door.collector.image.registry`         | Alloy image registry                                                                                  | `docker.io`                                                               |
| `door.collector.image.repository`       | Alloy image repository                                                                                | `grafana/alloy`                                                           |
| `door.collector.image.tag`              | Alloy image tag                                                                                       | `v1.21.3`                                                                 |
| `door.collector.image.digest`           | Alloy image digest                                                                                    | `sha256:8ab871206bd2d8f89277f53abffee5f452a293980788d52f85fa183a87a505a4` |
| `door.collector.image.pullPolicy`       | Alloy image pull policy                                                                               | `IfNotPresent`                                                            |
| `door.collector.resources`              | Requests and limits of the collector (logs, traces and the watch of the machine's disk)               | `{}`                                                                      |

### GlitchTip

| Name                            | Description                                                                | Value                                                                     |
| ------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `glitchtip.enabled`             | Run GlitchTip with its database and Redis                                  | `true`                                                                    |
| `glitchtip.image.registry`      | Image registry                                                             | `docker.io`                                                               |
| `glitchtip.image.repository`    | Image repository                                                           | `glitchtip/glitchtip`                                                     |
| `glitchtip.image.tag`           | Image tag                                                                  | `6.2.6`                                                                   |
| `glitchtip.image.digest`        | Image digest                                                               | `sha256:a3d8eb1b36c1e1603d55ab32711ea3dd8115874742a781a57391a62a16e0dff6` |
| `glitchtip.image.pullPolicy`    | Image pull policy                                                          | `IfNotPresent`                                                            |
| `glitchtip.existingSecret`      | Secret with the key secret-key (Django's secret key)                       | `""`                                                                      |
| `glitchtip.domain`              | The address GlitchTip writes into DSNs; empty takes the door's public name | `""`                                                                      |
| `glitchtip.retentionDays`       | How long an event is kept                                                  | `30`                                                                      |
| `glitchtip.web.replicaCount`    | 0 or 1                                                                     | `1`                                                                       |
| `glitchtip.web.resources`       | Requests and limits of the web process                                     | `{}`                                                                      |
| `glitchtip.worker.replicaCount` | 0 or 1                                                                     | `1`                                                                       |
| `glitchtip.worker.resources`    | Requests and limits of the worker                                          | `{}`                                                                      |

### GlitchTip PostgreSQL (charts/postgresql)

| Name                                                   | Description                                         | Value                                                                     |
| ------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------- |
| `postgresql.image.tag`                                 | Image tag (the pin of the repository)               | `17.11-starci.2`                                                          |
| `postgresql.image.digest`                              | Image digest                                        | `sha256:237841989904e76ef9bf6929696d7a08563646ba28ec4948d544ac148e086f1e` |
| `postgresql.auth.existingSecret`                       | Secret with the keys postgres-password and password | `""`                                                                      |
| `postgresql.auth.username`                             | The role GlitchTip uses                             | `glitchtip`                                                               |
| `postgresql.auth.database`                             | Its database                                        | `glitchtip`                                                               |
| `postgresql.primary.persistence.size`                  | Volume of the database                              | `8Gi`                                                                     |
| `postgresql.primary.resources`                         | Requests and limits                                 | `{}`                                                                      |
| `postgresql.primary.networkPolicy.allowExternal`       | Let pods without the client label in                | `false`                                                                   |
| `postgresql.primary.networkPolicy.allowExternalEgress` | Let the database open connections out               | `false`                                                                   |

### GlitchTip Redis (charts/redis)

| Name                                      | Description                                                                 | Value   |
| ----------------------------------------- | --------------------------------------------------------------------------- | ------- |
| `redis.auth.existingSecret`               | Secret with the key redis-password (letters and digits: it stands in a URL) | `""`    |
| `redis.persistence.size`                  | Volume of its append-only file                                              | `1Gi`   |
| `redis.resources`                         | Requests and limits                                                         | `{}`    |
| `redis.networkPolicy.allowExternal`       | Let pods without the client label in                                        | `false` |
| `redis.networkPolicy.allowExternalEgress` | Let Redis open connections out                                              | `false` |

### Monitor bot

| Name                           | Description                                                                                                  | Value                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ | -------------------------- |
| `bot.enabled`                  | Run the Telegram bot of the alerts                                                                           | `false`                    |
| `bot.replicaCount`             | 0 or 1                                                                                                       | `1`                        |
| `bot.image.registry`           | Image registry                                                                                               | `ghcr.io`                  |
| `bot.image.repository`         | Image repository                                                                                             | `starci183/monitor-bot`    |
| `bot.image.tag`                | Image tag                                                                                                    | `22.20.0-starci.1`         |
| `bot.image.digest`             | Image digest, recorded once CI published the image                                                           | `""`                       |
| `bot.image.pullPolicy`         | Image pull policy                                                                                            | `IfNotPresent`             |
| `bot.existingSecret`           | Secret with one key per bot token (bots[].tokenKey)                                                          | `""`                       |
| `bot.telegramApi`              | The Bot API (a stand-in in a test)                                                                           | `https://api.telegram.org` |
| `bot.bots`                     | List of {project, env, stack, owner, tokenKey, admins}: one entry per environment whose alerts a bot carries | `[]`                       |
| `bot.report.hour`              | Hour of the daily report                                                                                     | `8`                        |
| `bot.report.offsetMinutes`     | Minutes east of UTC of that hour                                                                             | `420`                      |
| `bot.resources`                | Requests and limits                                                                                          | `{}`                       |
| `bot.persistence.size`         | Volume of the learned owner chats                                                                            | `1Gi`                      |
| `bot.persistence.storageClass` | StorageClass of the volume                                                                                   | `""`                       |

### Backup and restore

| Name                       | Description                                                                                      | Value                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `backup.enabled`           | Run the nightly backup                                                                           | `false`                                                                                                               |
| `backup.schedule`          | Cron schedule                                                                                    | `17 19 * * *`                                                                                                         |
| `backup.retentionDays`     | Objects older than this are removed from the bucket                                              | `14`                                                                                                                  |
| `backup.postgresImage`     | The image of pg_dump and pg_restore: the one the database runs                                   | `ghcr.io/starci183/postgresql:17.11-starci.2@sha256:237841989904e76ef9bf6929696d7a08563646ba28ec4948d544ac148e086f1e` |
| `backup.s3.endpoint`       | The bucket's S3 endpoint                                                                         | `""`                                                                                                                  |
| `backup.s3.bucket`         | The bucket, with an optional path                                                                | `""`                                                                                                                  |
| `backup.s3.existingSecret` | Secret with the keys access-key and secret-key                                                   | `""`                                                                                                                  |
| `backup.image.registry`    | mc image registry                                                                                | `ghcr.io`                                                                                                             |
| `backup.image.repository`  | mc image repository                                                                              | `starci183/mc`                                                                                                        |
| `backup.image.tag`         | mc image tag                                                                                     | `RELEASE.2025-08-13T08-35-41Z-starci.2`                                                                               |
| `backup.image.digest`      | mc image digest                                                                                  | `sha256:b5973039c37158ff8157fae942f4a5854ca34558c3eed91bac9ca3b66a8d14bd`                                             |
| `backup.image.pullPolicy`  | mc image pull policy                                                                             | `IfNotPresent`                                                                                                        |
| `backup.resources`         | Requests and limits of each step                                                                 | `{}`                                                                                                                  |
| `restore.enabled`          | Render the restore Job (apply it by hand with the parts it restores scaled to 0; see the README) | `false`                                                                                                               |
| `restore.stamp`            | The stamp of the backup to restore, as the bucket names it                                       | `""`                                                                                                                  |

## License

Apache-2.0. Built on the Bitnami `common` library chart, Copyright Broadcom, Inc.
