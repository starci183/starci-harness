# @starci/kubernetes

Kubernetes for a StarCi back end over the official client (`@kubernetes/client-node` 1.4.0): one package, two entries. A component runs one-off Jobs, writes keys of a Secret and restarts a workload in its own namespace, with secure pod defaults and the narrowest RBAC, and nothing more.

| entry | holds |
|---|---|
| `@starci/kubernetes` | `KubernetesModule` (`register` / `registerAsync`), the services `KubernetesJobs`, `KubernetesSecrets`, `KubernetesWorkloads` under `KUBERNETES_JOBS`, `KUBERNETES_SECRETS`, `KUBERNETES_WORKLOADS` with their injectors, the namespace under `KUBERNETES_NAMESPACE`, the coded `KubernetesError`, the pure `jobManifest` and `jobStatusOf` |
| `@starci/kubernetes/rbac` | `rbacFor` and `rulesFor`: the ServiceAccount, Role and RoleBinding of a component as typed objects |

The package owns `@kubernetes/client-node`: an app reaches Kubernetes through the package instead of importing the client (no lint rule enforces this yet).

## Install and register

```sh
npm install @starci/kubernetes
```

```ts
KubernetesModule.registerAsync({
    isGlobal: true,
    useFactory: () => parsedOptions, // parsed in the app (BE-CONFIG-2)
})

// in a pod: the service account's token, CA and namespace
KubernetesModule.register({ connection: { kind: "in-cluster" } })
// on a machine: a kubeconfig file and context
KubernetesModule.register({ connection: { kind: "kubeconfig", path: "/home/me/.kube/config", context: "staging" }, namespace: "jobs" })
// docker compose dev: no cluster; the module registers and every call refuses with KUBERNETES_OFF
KubernetesModule.register({ connection: { kind: "off" } })
```

Every call works in one namespace: `namespace` when the options name it, else the pod's own (the service-account namespace file) in-cluster, else the context's namespace or `default` with a kubeconfig. In-cluster with no namespace file the module refuses to start (`KUBERNETES_CONFIG_INVALID`). `requestTimeoutMs` (default 30000) bounds every API request, `pollIntervalMs` (default 2000) is the interval of `wait`, and `clock` replaces the time source in a spec. The package reads no environment of its own (the client library reads `KUBECONFIG` for the default kubeconfig lookup, and its in-cluster loader reads `KUBERNETES_SERVICE_HOST` and `KUBERNETES_SERVICE_PORT`).

```ts
constructor(
    @InjectKubernetesJobs() private readonly jobs: KubernetesJobs,
    @InjectKubernetesSecrets() private readonly secrets: KubernetesSecrets,
    @InjectKubernetesWorkloads() private readonly workloads: KubernetesWorkloads,
) {}
```

## Jobs

```ts
const { name } = await jobs.run({
    namePrefix: "import",
    image: "ghcr.io/acme/importer@sha256:4f1c...", // a digest; a tag only with allowTag: true, never latest
    args: ["--tenant", tenantId],
    env: { MODE: "full" },
    secretEnv: { DATABASE_URL: { secret: "importer-db", key: "url" } },
    resources: { requests: { cpu: "250m", memory: "256Mi" }, limits: { cpu: "1", memory: "1Gi" } },
    activeDeadlineSeconds: 900,
    serviceAccountName: "importer-job",
    labels: { "app.kubernetes.io/name": "importer", tenant: tenantId },
    volumes: [{ name: "tmp", mountPath: "/tmp", sizeLimit: "64Mi" }],
    network: { labels: { "network.acme.dev/egress": "database" } },
})

const status = await jobs.status(name) // { phase: "pending" | "running" | "succeeded" | "failed", createdAt, startedAt, finishedAt, failure, ... }
const end = await jobs.wait(name, { timeoutMs: 600_000 }) // a failed Job resolves (read end.failure); past the timeout: KUBERNETES_WAIT_TIMEOUT
const { pod, text } = await jobs.logs(name, { tailLines: 200, limitBytes: 65_536 })
await jobs.cancel(name) // foreground deletion; false when the Job was already gone
const page = await jobs.list({ labelSelector: `tenant=${tenantId}` }) // only Jobs this package created; page.next for the next page
```

`run` names the Job `<namePrefix>-<8 random characters>` and checks the whole spec before it calls the API: the names (RFC 1123), the label and annotation keys and values (no key under `kubernetes.io` or `k8s.io` but `app.kubernetes.io`), the environment names, the quantities, the mount paths and the image. `status` reads the Job's conditions: `Complete` or `SuccessCriteriaMet` is succeeded, `Failed` or `FailureTarget` is failed with the condition's reason and message, a ready pod is running (an active one on a cluster that does not count ready pods), anything else pending. `logs` reads the newest pod of the Job (`job-name=<name>`), container `job`, at most 1000 lines and 1 MiB by default (10000 and 10 MiB at most) and cuts the text to the byte limit.

## Security defaults

Every Job runs with:

- `restartPolicy: Never`, `backoffLimit: 0`, `ttlSecondsAfterFinished: 600`, `activeDeadlineSeconds: 3600` unless the spec names its own;
- pod: `runAsNonRoot: true`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`, `hostNetwork`, `hostPID` and `hostIPC` false, `enableServiceLinks: false`, emptyDir volumes only, each with a `sizeLimit`;
- container: `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, `privileged: false`, `capabilities.drop: [ALL]`;
- an image pinned by digest unless `allowTag` is set.

A default is switched off only through `unsafe`, one field each, with a reason: `runAsRoot`, `writableRootFilesystem`, `allowPrivilegeEscalation`, `automountServiceAccountToken`, `seccompUnconfined`, `addCapabilities` (never `ALL` or `SYS_ADMIN`). The Job carries the annotation `starci.dev/unsafe` naming what was switched off and why. Host networking, host namespaces, host paths, privileged containers and any restart policy but `Never` have no switch at all.

```ts
await jobs.run({ ...spec, unsafe: { reason: "the vendor image writes to /etc at start", writableRootFilesystem: true } })
```

## Secrets and workloads

```ts
await secrets.upsertKeys("app-runtime", { API_TOKEN: token }) // a string or a holder with reveal()
await secrets.removeKeys("app-runtime", ["OLD_TOKEN"])
await workloads.restart("deployment", "api") // or "statefulset"
```

`upsertKeys` and `removeKeys` send a JSON merge patch of the Secret's `data` (a base64 value writes a key, null removes it), so other keys stay as they are; the Secret must exist (a chart object: RBAC cannot narrow `create` to a name). They answer nothing, log nothing, and a failure carries the code, the HTTP status, the Secret's name and the number of keys, never the API's words or the cause, which may echo a value. `restart` sends the merge patch `kubectl rollout restart` sends: the pod template annotation `kubectl.kubernetes.io/restartedAt` set to now.

## Errors

Every failure rejects with a `KubernetesError` (a `DomainError` of `@starci/common`) whose `code` is stable, whose `kind` is the harness `ErrorKind`, with `status` (the HTTP status, or null), `detail` (the API's Status message or the broken rule) and non-secret `context`: `KUBERNETES_OFF`, `KUBERNETES_CONFIG_INVALID`, `KUBERNETES_SPEC_INVALID`, `KUBERNETES_REJECTED` (400, 422), `KUBERNETES_FORBIDDEN` (401, 403), `KUBERNETES_NOT_FOUND` (404, 410), `KUBERNETES_CONFLICT` (409), `KUBERNETES_RATE_LIMITED` (429), `KUBERNETES_TIMEOUT` (`requestTimeoutMs`, 408, 504), `KUBERNETES_WAIT_TIMEOUT`, `KUBERNETES_UNAVAILABLE` (5xx, a refused or dropped connection), `KUBERNETES_UNKNOWN`.

## RBAC

```ts
import { rbacFor } from "@starci/kubernetes/rbac"

const { manifests } = rbacFor({
    component: "builder",
    namespace: "apps",
    capabilities: ["jobs:run", "jobs:read", "jobs:cancel", "secrets:write:app-runtime", "workloads:restart:deployment/api"],
})
```

One ServiceAccount per component, and a namespaced Role and RoleBinding of the same name; never a ClusterRole, never `*`.

| capability | rule |
|---|---|
| `jobs:run` | `batch` `jobs`: `create` |
| `jobs:read` | `batch` `jobs`: `get`, `list`, `watch`; `pods`: `get`, `list`, `watch`; `pods/log`: `get` |
| `jobs:cancel` | `batch` `jobs`: `delete` (the garbage collector removes the pods) |
| `secrets:write:<name>` | `secrets`: `patch`, `resourceNames: [<name>]` |
| `workloads:restart:deployment/<name>` | `apps` `deployments`: `patch`, `resourceNames: [<name>]` |
| `workloads:restart:statefulset/<name>` | `apps` `statefulsets`: `patch`, `resourceNames: [<name>]` |

The package's calls need no `get` on a Secret or a workload, so none is granted. A Job's own service account (`serviceAccountName`) is a component with no capability: `rbacFor({ component: "importer-job", namespace, capabilities: [] })` returns the ServiceAccount alone.

With Helm, the chart owns these objects: generate them at build time (`JSON.stringify(manifests)` written as `templates/<component>-rbac.json`, or each manifest converted to YAML) and commit the file with the chart, so the chart review sees the exact rules; the component's Deployment sets `serviceAccountName: <component>`. NetworkPolicies are chart objects too: `network.labels` only labels the Job's pod so they select it.

## What it does not do

No cluster-wide operation (no ClusterRole, Namespace, Node or CRD), no object other than Jobs it creates, Secret keys and the restart patch, no exec, attach, port-forward or copy into a pod, no Secret read, and no NetworkPolicy. A component that needs more is not using this package.

## Tests

`npm test` typechecks, lints and runs the `node:test` specs (the API clients replaced at the provider boundary, no cluster and no network) under 90% line coverage.
