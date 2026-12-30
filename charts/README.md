# StarCi shared Helm charts

Every chart more than one project uses lives here and only here: the backing components, the generic chart every coding service and
job of an app is a release of, and the addons a host runs on Kubernetes. An app repository keeps only its own charts (an umbrella of a
product), which depend on these by OCI ([contexts/release/image/upstream-or-own.yaml](../contexts/release/image/upstream-or-own.yaml)).

| chart | what it runs | image |
|---|---|---|
| `postgresql` | PostgreSQL 17, one StatefulSet | `ghcr.io/starci183/postgresql` (wrap: pgvector, pgmq) |
| `redis` | Redis 7.4, append-only file on, no eviction | `docker.io/library/redis` as is |
| `nats` | NATS 2.11 with JetStream, single StatefulSet (`1Gi` PVC, `nats-client: "true"` NetworkPolicy) | `docker.io/library/nats` as is |
| `minio` | MinIO object storage; an optional provisioning job makes buckets, prefix-scoped anonymous access and policies, and uploads static files from an app image path | `ghcr.io/starci183/minio`, `ghcr.io/starci183/mc` (source) |
| `qdrant` | Qdrant vector database | `ghcr.io/starci183/qdrant` (StarCi image, `images/qdrant`) |
| `service` | one coding service of an app (api, web, mcp, admin, ...): Deployment, Service, Ingress or Traefik IngressRoute, HPA or KEDA, PDB, NetworkPolicy, ServiceMonitor, ExternalSecret, a migrate Job (hook phases configurable) | the app's own, set per release |
| `job` | a Job or CronJob (seed, backup, nightly runs), optionally a Helm hook | the app's own, set per release |
| `keycloak` | Keycloak on an external PostgreSQL | `quay.io/keycloak/keycloak` as is |
| `oauth2-proxy` | OAuth2 Proxy, cookie sessions | `quay.io/oauth2-proxy/oauth2-proxy` as is |
| `rancher` | Rancher in `cattle-system`, one replica | `rancher/rancher` as is |
| `monitor` | the monitoring centre (Prometheus, Alertmanager, Loki, Grafana, Tempo, blackbox, GlitchTip, the ingest door, the monitor bot) | upstream images; `ghcr.io/starci183/monitor-bot` (source) |
| `debezium-server` | Debezium Server: Postgres logical replication to Redis streams, used when an app picks the cdc wake option | `quay.io/debezium/server` as is |

Images follow the order of [images/README.md](../images/README.md): upstream as is, a wrap when something must be added, a source
build only as a last resort.

## The rules every chart holds

- **Bitnami, literally.** Each chart depends on the Bitnami `common` library chart 2.x (`oci://registry-1.docker.io/bitnamicharts`) and
  copies Bitnami's layout: the values sections and `## @param` docs (`global.*`, `image.{registry,repository,tag,digest,pullPolicy,pullSecrets}`,
  `auth.existingSecret`, `resourcesPreset`, `podSecurityContext`, `containerSecurityContext`, `persistence`, `networkPolicy`, `serviceAccount`,
  `pdb`, `metrics`, `extraDeploy`), the `_helpers.tpl` conventions and the template file set. A component chart differs from Bitnami's
  only where the image differs (the official images' entrypoints, users and paths, not `/opt/bitnami`) and in the two rules below.
- **One replica.** `replicaCount` defaults to 1 and the schema allows only 0 or 1: no replication, sentinel, cluster or distributed mode.
- **Credentials from an existing Secret only.** No chart generates a password, key, token or certificate; `auth.existingSecret` (and the
  key names beside it) is required, and a render without it fails with `<chart>: auth.existingSecret is required; this chart never
  generates passwords`. This overrides Bitnami's random-password default, so a missing secret is an install-time error, never a
  silent new password on upgrade.
- **Hardened by default.** Non-root, `readOnlyRootFilesystem` where the image allows (emptyDir for the paths it writes), no privilege
  escalation, all capabilities dropped, `RuntimeDefault` seccomp, no service-account token, a NetworkPolicy.

`postgresql` keeps the server's own `wal_level`; `primary.walLevel: logical` turns logical replication on when an app picks the cdc
wake option, and with metrics on, its PrometheusRule warns when a replication slot retains more WAL than
`metrics.prometheusRule.replicationSlotRetainedWalBytes` or stays inactive.

## Layout of a chart

`Chart.yaml` (semver `version`, upstream `appVersion`, the `images` annotation), `Chart.lock`, `values.yaml` with `@param` docs,
`values.schema.json` and the Parameters table of `README.md`, both generated from those docs by Bitnami's readme-generator
(`npx @bitnami/readme-generator-for-helm -v values.yaml -r README.md -s values.schema.json`; a field Kubernetes takes as an int or a
string is then widened by hand in the schema), `templates/`, `ci/default-values.yaml` (the chart-testing values: they create their own
test Secret through `extraDeploy`) and `tests/` (helm-unittest suites). The downloaded `charts/common-*.tgz` is not tracked.

## Test and publish

[`.github/workflows/charts.yml`](../.github/workflows/charts.yml) runs on a pull request that changes a chart and on a push of main that
brings a changed one: `ct lint` ([ct.yaml](ct.yaml), which also refuses a changed chart whose version was not raised), `helm unittest`, then
`ct install` into a kind cluster with the chart's ci values. A push of dev runs nothing. On that push of main it publishes every chart version not yet in the registry to
`oci://ghcr.io/starci183/charts/<name>`, public, and never overwrites a published version. [charts.json](charts.json) records each
published version with its digest and the run that pushed it, the way `images/sources.json` records images; a lane adds the record
after the run. `packages/hfs/runtime/engine/shared-charts.spec.mts` holds the folder, the manifest and the rules above in step.

Install test: `keycloak` needs a PostgreSQL, `oauth2-proxy` a reachable OIDC issuer, `debezium-server` a logical-replication
PostgreSQL and a Redis, and `rancher` more memory than a CI kind node gives; the workflow skips their install and their unit tests
prove them. Each was installed by hand in kind beside the charts it needs when it was written.

```sh
helm install db oci://ghcr.io/starci183/charts/postgresql --version <version> \
  --set auth.existingSecret=db-credentials --set primary.persistence.size=20Gi
```

An umbrella takes them as dependencies:

```yaml
dependencies:
  - {name: postgresql, version: 0.1.0, repository: oci://ghcr.io/starci183/charts}
  - {name: service, alias: api, version: 0.2.0, repository: oci://ghcr.io/starci183/charts}
```

## Passing the app version down from an umbrella

A subchart cannot read its parent's `.Chart.AppVersion` (inside the subchart, `.Chart` is the subchart). The supported way is one
global: `service`, `job` and the statics images of `minio` take `global.image.tag` when their own `image.tag` is empty, and `image.tag`
is itself a template, so `tag: "v{{ .Values.global.image.tag }}"` works too. The order is `image.digest`, then `image.tag`, then
`global.image.tag`; with none of them the render fails (a shared chart never guesses a version from its own `appVersion`). The umbrella
sets it once, from its own appVersion at release time (`--set global.image.tag=$APP_VERSION`), or in its values:

```yaml
global:
  image:
    tag: 1.4.2
api: {image: {repository: nivo/api}}
web: {image: {repository: nivo/web}}
```

`global.image.tag` never reaches an upstream image the chart wraps (`minio`, `mc`, PostgreSQL): those keep their own pinned tags.

## What 0.2.0 changed

| chart | change |
|---|---|
| `service`, `job` | `image.tag` is evaluated as a template and falls back to `global.image.tag` (labels, migration image and CronJob included) |
| `service` | `ingress.ingressClassName` and `ingress.tlsSecretName` are templates; the migration hook phases are `migrate.hookEvents` (`pre-install`, `post-install`, `pre-upgrade`, `post-upgrade`) with `migrate.hookWeight`; `networkPolicy.extraEgress` is pinned by tests as additive to the DNS rule |
| `job` | `networkPolicy.extraEgress` is pinned by tests as additive to the DNS rule |
| `minio` | `provisioning.buckets[].anonymous` (prefix-scoped anonymous access) and `provisioning.statics` (copy static files out of an image path and `mc mirror` them into a bucket prefix) |

## What 0.2.1 changed

| chart | change |
|---|---|
| `minio` | `metrics.prometheusAuthType` defaults to `jwt`: `/minio/v2/metrics/*` answers 403 without a bearer token, so an Ingress on the S3 port (`files.<domain>`) no longer publishes the metrics. The ServiceMonitor sends the token of `metrics.serviceMonitor.bearerTokenSecret` and fails the render when `jwt` has none |
