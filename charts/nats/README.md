<!--- app-name: NATS -->

# StarCi Helm chart for NATS JetStream

Lightweight NATS 2.11 with JetStream from the Docker Official Alpine image, deployed as one standalone StatefulSet.
The chart follows StarCi's Bitnami-style layout and is built on the [Bitnami `common` library chart](https://github.com/bitnami/charts/tree/main/bitnami/common).

## TL;DR

```console
helm install my-release oci://ghcr.io/starci183/charts/nats
```

## Introduction

This chart deploys one [NATS](https://nats.io) server with JetStream enabled on Kubernetes using Helm.
The image is the Docker Official [`nats:2.11-alpine`](https://hub.docker.com/_/nats) image, used as is and pinned by digest.

Key properties:

- **Standalone only.** `replicaCount` defaults to `1` and the schema allows only `0` or `1`.
- **JetStream persistence.** Runs `nats-server --jetstream --store_dir /data/jetstream --http_port 8222` backed by a `1Gi` PVC mounted at `/data`.
- **Hardened by default.** Non-root (`1000:1000`), `readOnlyRootFilesystem: true` (with an `emptyDir` at `/tmp`), `allowPrivilegeEscalation: false`, all capabilities dropped, `RuntimeDefault` seccomp profile, and `automountServiceAccountToken: false`.
- **Tight resource defaults.** Requests `20m` CPU / `32Mi` memory; limits `300m` CPU / `128Mi` memory.
- **NetworkPolicy.** Enabled by default with `allowExternal: false`, admitting only pods labeled `nats-client: "true"` (and the NATS pod itself) on ports `4222` (client) and `8222` (monitoring), and restricting egress to DNS (`53/UDP`, `53/TCP`).
- **Optional token auth from existing Secret only.** When `auth.enabled=true`, `auth.existingSecret` is required; this chart never generates credentials.

## Prerequisites

- Kubernetes 1.23+
- Helm 3.8.0+
- PV provisioner support in the underlying infrastructure

## Parameters

### Global parameters

| Name | Description | Value |
| --- | --- | --- |
| `global.imageRegistry` | Global Docker image registry | `""` |
| `global.imagePullSecrets` | Global Docker registry secret names as an array | `[]` |
| `global.defaultStorageClass` | Global default StorageClass for Persistent Volume(s) | `""` |
| `global.security.allowInsecureImages` | Allows skipping image verification | `false` |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt securityContext sections for OpenShift restricted-v2 SCC | `auto` |

### Common parameters

| Name | Description | Value |
| --- | --- | --- |
| `kubeVersion` | Override Kubernetes version | `""` |
| `apiVersions` | Override Kubernetes API versions reported by .Capabilities | `[]` |
| `nameOverride` | String to partially override common.names.fullname | `""` |
| `fullnameOverride` | String to fully override common.names.fullname | `""` |
| `namespaceOverride` | String to fully override common.names.namespace | `""` |
| `commonLabels` | Labels to add to all deployed objects | `{}` |
| `commonAnnotations` | Annotations to add to all deployed objects | `{}` |
| `clusterDomain` | Kubernetes cluster domain | `cluster.local` |
| `extraDeploy` | Array of extra objects to deploy with the release | `[]` |
| `diagnosticMode.enabled` | Enable diagnostic mode (all probes disabled, command overridden) | `false` |

### NATS Image parameters

| Name | Description | Value |
| --- | --- | --- |
| `image.registry` | NATS image registry | `docker.io` |
| `image.repository` | NATS image repository | `library/nats` |
| `image.tag` | NATS image tag | `2.11-alpine` |
| `image.digest` | NATS image digest (overrides `image.tag` when set) | `sha256:e4bf19f15fd3218814a4e3c9e0064e1334bd8aa20d5984b9f1a0afd084f8cc00` |
| `image.pullPolicy` | NATS image pull policy | `IfNotPresent` |
| `image.pullSecrets` | NATS image pull secrets | `[]` |
| `image.debug` | Enable verbose debug logging (`-DV`) | `false` |

### NATS Authentication and JetStream parameters

| Name | Description | Value |
| --- | --- | --- |
| `auth.enabled` | Enable token authentication (`--auth`) | `false` |
| `auth.existingSecret` | Existing Secret name holding the NATS auth token (required when `auth.enabled=true`) | `""` |
| `auth.existingSecretTokenKey` | Key in `auth.existingSecret` holding the auth token | `nats-token` |
| `auth.usePasswordFiles` | Mount credentials as files instead of environment variables | `true` |
| `jetstream.enabled` | Enable JetStream (`--jetstream`) | `true` |
| `jetstream.storeDir` | JetStream store directory (`--store_dir`) | `/data/jetstream` |

### NATS Workload, Persistence, Service, and NetworkPolicy parameters

| Name | Description | Value |
| --- | --- | --- |
| `replicaCount` | Number of NATS instances (`0` or `1`) | `1` |
| `containerPorts.client` | NATS client TCP port | `4222` |
| `containerPorts.monitoring` | NATS HTTP monitoring port | `8222` |
| `resources.requests.cpu` | CPU request | `20m` |
| `resources.requests.memory` | Memory request | `32Mi` |
| `resources.limits.cpu` | CPU limit | `300m` |
| `resources.limits.memory` | Memory limit | `128Mi` |
| `persistence.enabled` | Enable PVC persistence | `true` |
| `persistence.path` | Persistence mount path | `/data` |
| `persistence.size` | PVC storage size | `1Gi` |
| `service.type` | Service type | `ClusterIP` |
| `service.ports.client` | Service client port | `4222` |
| `service.ports.monitoring` | Service monitoring port | `8222` |
| `networkPolicy.enabled` | Create a NetworkPolicy | `true` |
| `networkPolicy.allowExternal` | Allow connections without client label | `false` |
| `networkPolicy.clientLabelKey` | Client pod label key matched with `"true"` | `nats-client` |
| `networkPolicy.allowExternalEgress` | Allow unrestricted egress | `false` |
