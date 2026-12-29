# @starci/kubernetes

Kubernetes for a StarCi back end over the official client (`@kubernetes/client-node` 2.0.3, Node 22.19 or newer): one package, two entries. A component runs one-off Jobs, works on the workloads, objects and pods of one namespace at a time, of its own cluster or of one it opens, with secure pod defaults and the narrowest RBAC, and nothing more.

| entry | holds |
|---|---|
| `@starci/kubernetes` | `KubernetesModule` (`register` / `registerAsync`), the services `KubernetesJobs`, `KubernetesSecrets`, `KubernetesWorkloads`, `KubernetesObjects`, `KubernetesPods` and the opener `KubernetesClusters` under `KUBERNETES_JOBS`, `KUBERNETES_SECRETS`, `KUBERNETES_WORKLOADS` with their injectors, the namespace under `KUBERNETES_NAMESPACE`, the coded `KubernetesError`, the pure `jobManifest` and `jobStatusOf`, the watch types (`KubernetesJobWatch`, `JobWatchEvent`) |
| `@starci/kubernetes/rbac` | `rbacFor` and `rulesFor`: the ServiceAccount, Role and RoleBinding of a component as typed objects |

The package owns `@kubernetes/client-node`: an app reaches Kubernetes through the package instead of importing the client (no lint rule enforces this yet). The client and the HTTP library it needs (`undici` 8) travel inside the tarball (`bundleDependencies`), because their ranges exclude the versions an app pins for itself. An app adds neither and overrides neither; a security fix of one of them comes as a new version of this package.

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

Every call works in one namespace: `namespace` when the options name it, else the pod's own (the service-account namespace file) in-cluster, else the context's namespace or `default` with a kubeconfig. In-cluster with no namespace file the module refuses to start (`KUBERNETES_CONFIG_INVALID`). `requestTimeoutMs` (default 30000) bounds every API request, `pollIntervalMs` (default 2000) is the interval of `wait` when it polls, and `clock`, `timer` (a `schedule(callback, ms)` that answers its cancel) and `random` replace the time source, the timers of a watch and its backoff jitter in a spec. The package reads no environment of its own (the client library reads `KUBECONFIG` for the default kubeconfig lookup, and its in-cluster loader reads `KUBERNETES_SERVICE_HOST` and `KUBERNETES_SERVICE_PORT`).

```ts
constructor(
    @InjectKubernetesJobs() private readonly jobs: KubernetesJobs,
    @InjectKubernetesSecrets() private readonly secrets: KubernetesSecrets,
    @InjectKubernetesWorkloads() private readonly workloads: KubernetesWorkloads,
) {}
```

## A cluster per use

```ts
const clusters = createKubernetesClusters() // or @InjectKubernetesClusters() of the module
const cluster = await clusters.open(
    { kind: "kubeconfig-text", text: kubeconfig, tunnel: { endpoint: () => ssh.forward(6443) } },
    { namespace: "app" },
)
await cluster.jobs.run(spec)
await cluster.in("monitoring").objects.apply(secret)
await cluster.close()
```

A target is `in-cluster`, `kubeconfig` (file) or `kubeconfig-text`. A text is for one run and comes from a machine the process does not trust: only inline certificates, keys and tokens are admitted; a program to run (`exec`, `auth-provider`), a file to read, a proxy, plain HTTP and a skipped TLS check are refused with `KUBERNETES_CONFIG_INVALID`, and nothing of the text reaches an error. `tunnel.endpoint()` is asked before every call, so the caller reopens a dropped forward there; the certificate is still checked against the server name of the kubeconfig (where that is an IP address, the certificate must hold the tunnel's host; k3s holds `127.0.0.1`). A kubeconfig file that skips TLS verification is refused as well. `jobs.wait`, `jobs.waitRunning`, `jobs.follow` (until the pod starts) and `workloads.waitReady` ride out a lost connection and a throttled answer until their deadline; a watch of `wait` that says nothing for a minute is dropped and the Job polled; every other call answers `KUBERNETES_UNAVAILABLE` and is the caller's to try again.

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
const end = await jobs.wait(name, { timeoutMs: 600_000 }) // watches the one Job; a failed Job resolves (read end.failure); past the timeout: KUBERNETES_WAIT_TIMEOUT
const { pod, text } = await jobs.logs(name, { tailLines: 200, limitBytes: 65_536 })
await jobs.cancel(name) // foreground deletion; false when the Job was already gone
const page = await jobs.list({ labelSelector: `tenant=${tenantId}` }) // only Jobs this package created; page.next for the next page
```

`wait` reads the Job, then watches that one Job (`fieldSelector=metadata.name=<name>`) from the read's resource version and answers the event that finishes it; when the stream cannot be opened, ends or errs before the Job does, or says nothing for a minute, it polls every `pollIntervalMs` until `timeoutMs`. A Job deleted while waiting rejects with `KUBERNETES_NOT_FOUND`. `JobStatus.uid` is the Job object's `metadata.uid`.

With a `namePrefix`, `run` names the Job `<namePrefix>-<8 random characters>` and checks the whole spec before it calls the API: the names (RFC 1123), the label and annotation keys and values (no key under `kubernetes.io` or `k8s.io` but `app.kubernetes.io`), the environment names, the quantities, the mount paths and the image. `status` reads the Job's conditions: `Complete` or `SuccessCriteriaMet` is succeeded, `Failed` or `FailureTarget` is failed with the condition's reason and message, a ready pod is running (an active one on a cluster that does not count ready pods), anything else pending. `logs` reads the newest pod of the Job (`job-name=<name>`), container `job`, at most 1000 lines and 1 MiB by default (10000 and 10 MiB at most) and cuts the text to the byte limit.

### A fixed name

`run` takes `name` instead of `namePrefix`, so a retried caller finds its Job again. The Job carries the hash of what it was created from:

| the Job standing under the name | `run` answers |
|---|---|
| none | creates it, `created: true` |
| same spec, running or succeeded | `created: false` |
| same spec, failed | `KUBERNETES_JOB_FAILED` with the reason; with `{ whenFailed: "replace" }` it is deleted with its pods, waited for and started anew |
| another spec | `KUBERNETES_CONFLICT`, always |

Two callers at once make one Job. A finished Job is deleted after `ttlSecondsAfterFinished` (600 by default), after which the name is free and `run` starts it again: set it past the longest time a caller retries.

`jobs.pod(name)` answers the newest pod (`running`, `exitCode`) and `jobs.waitRunning(name, { timeoutMs })` waits until its container runs, to hand it through `pods.exec` what must not stand in the Job. `jobs.follow(name)` yields the lines of the Job's newest pod once it started. A volume is a scratch directory or an existing claim (`{ name, mountPath, claim, readOnly? }`); `fsGroup` lets a non-root Job write to it.

## Workloads, objects and pods

```ts
await workloads.scale("deployment", "api", 0)
await workloads.waitReady("statefulset", "db", { timeoutMs: 300_000 })
const images = await workloads.images("deployment", "api")

await objects.replace(lease) // only while its resourceVersion stands: the compare of a lock
await objects.apply(manifest) // server side, field manager starci-kubernetes; { force: true } takes a field over
const found = await objects.get({ kind: "secret", name: "app" }) // null when there is none
await objects.remove({ kind: "job", name: "old" }, { foreground: true })

const { exitCode, stdout } = await pods.exec("db-0", ["pg_isready"]) // no shell; a non-zero exit is an answer
await pods.exec("db-0", ["pg_restore", "-d", "app"], { stdin: createReadStream(file), timeoutMs: 3_600_000 })
for await (const line of pods.follow("db-0", { tailLines: 100 })) log(line)
```

The kinds of `objects` are `OBJECT_KINDS`: Namespace, Node (read only), Secret, ConfigMap, Service, ServiceAccount, PersistentVolumeClaim, Pod, Job, CronJob, Deployment, StatefulSet, DaemonSet, Ingress, NetworkPolicy, Role, RoleBinding, ClusterRole, ClusterRoleBinding, Lease, Certificate, ClusterIssuer and HelmChartConfig. Fields the client does not know for a built-in kind are not sent. An error about a Secret carries no cause and none of the API's words.

## Watching jobs

```ts
const watch: KubernetesJobWatch = await jobs.watch(
    { labelSelector: "app.kubernetes.io/name=importer", onError: (error) => logger.warn(error.code) },
    async ({ type, job }) => { /* type: "added" | "changed" | "finished" | "removed"; job: JobStatus */ },
)
watch.state() // { connected, lastEventAt, reconnects, lastError, stopped }
await watch.stop()
```

`watch` follows the Jobs this package created (its `app.kubernetes.io/managed-by` label) in the module's namespace, narrowed by `labelSelector`:

- It lists every page first and delivers each Job it finds (`added`, then `finished` for a Job already finished: the consumer is idempotent), then watches from the list's resource version with `allowWatchBookmarks=true`, so nothing between the list and the stream is lost and a bookmark moves the resume point.
- `added` comes the first time the watch sees a Job, `finished` exactly once per Job per watch when its phase (from `jobStatusOf`) first reads succeeded or failed, `changed` when its status changes otherwise (an object with the same status delivers nothing), `removed` when it is deleted.
- When a stream ends (the server closes it after `timeoutSeconds`, default 300), fails, answers an `ERROR` event, or stays silent past `timeoutSeconds` plus 30 s (a half-open connection), the watch reopens it from the last resource version after a backoff drawn from [half, all] of `min(maxMs, initialMs * 2^attempt)` (defaults 1000 and 30000; the attempts start over once the API answers). The timer and the random source are the module's `timer` and `random`, so a spec drives them.
- On 410 Gone (an `ERROR` event or a refused stream: the resource version was compacted) it lists again and diffs against what it knew: a Job that finished while the watch was away gets its `finished`, one that vanished gets `removed` with the last status the watch saw (a Job that finished and was deleted, by `ttlSecondsAfterFinished`, while the watch was away is known only as removed in its last phase).
- The handler's calls for one Job never overlap and keep their order; different Jobs go on in parallel. A handler that throws or rejects reaches `onError` as `KUBERNETES_HANDLER_FAILED` and the watch goes on; so does every failure it survives (a lost stream, a failed re-list).
- `watch` resolves once the first list has answered and the stream is asked for. A first list refused for good rejects (`KUBERNETES_OFF` when the module is off, `KUBERNETES_FORBIDDEN`, `KUBERNETES_REJECTED`, a bad option as `KUBERNETES_SPEC_INVALID`); a first list that failed for a while (`KUBERNETES_UNAVAILABLE`, `KUBERNETES_TIMEOUT`) resolves and retries with the backoff, so a booting app does not wait on the cluster.
- `stop` ends the stream and the timers, waits for a handler call in progress, drops the events not yet delivered, and answers the same promise every time. The module stops every watch when Nest destroys it (`onModuleDestroy`, on `app.close()`).

A watch delivers at least once, and it misses nothing only together with its re-list: between two lists an event can come twice (after a reconnect or a re-list) and a Job deleted while the watch was away is seen only as gone. Use it as an accelerator: on `finished`, only enqueue a durable job of the application keyed by the Kubernetes Job's `uid` and phase, and keep a periodic reconcile by `list` as the safety net. Several replicas of the API may watch at once, so the queue dedupes on that key:

```ts
@Injectable()
export class ImportFinishedWatcher implements OnApplicationBootstrap, OnApplicationShutdown {
    #watch: KubernetesJobWatch | null = null

    constructor(
        @InjectKubernetesJobs() private readonly jobs: KubernetesJobs,
        private readonly queue: DurableQueue, // the app's own queue, with a unique key per job
        private readonly logger: Logger,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        this.#watch = await this.jobs.watch(
            { labelSelector: "app.kubernetes.io/name=importer", onError: (error) => this.logger.warn(`import watch: ${error.code}`) },
            async ({ type, job }) => {
                if (type !== "finished") return
                // Enqueue only: the queue's unique key makes a repeat (another replica, a reconnect, the reconcile) a no-op.
                await this.queue.enqueue("import.finished", { name: job.name, phase: job.phase }, { key: `${job.uid}:${job.phase}` })
            },
        )
    }

    /** The safety net, every few minutes: the same enqueue for every finished Job a list shows. */
    @Cron("*/5 * * * *")
    async reconcile(): Promise<void> {
        let next: string | null = null
        do {
            const page = await this.jobs.list({ labelSelector: "app.kubernetes.io/name=importer", ...(next === null ? {} : { continueFrom: next }) })
            for (const job of page.items) {
                if (job.phase === "succeeded" || job.phase === "failed") await this.queue.enqueue("import.finished", { name: job.name, phase: job.phase }, { key: `${job.uid}:${job.phase}` })
            }
            next = page.next
        } while (next !== null)
    }

    async onApplicationShutdown(): Promise<void> {
        await this.#watch?.stop()
    }
}
```

`state()` answers the health of a watch for a readiness check: `connected` while a stream is open, `lastEventAt` (a list, an event or a bookmark), `reconnects`, the `lastError` code of the stream or a list, and `stopped`.

Why the client's `Watch` and not `makeInformer`: the package reads the installed `@kubernetes/client-node` 2.0.3 (`dist/watch.d.ts` and `watch.js`, `dist/informer.d.ts` and `informer.js`, `dist/cache.d.ts` and `cache.js`). `makeInformer` returns a `ListWatch` that does list then watch and re-lists on 410, but on any other error it calls its `error` callbacks and stops (no reconnect, no backoff: the caller must `start()` it again), it never asks for bookmarks, it fires `update` whenever the resource version moves rather than when the status changes, and its callbacks are synchronous fire-and-forget (no order or isolation for an async handler). `Watch.watch(path, queryParams, callback, done)` is the streaming request alone: it forwards every query parameter (so `allowWatchBookmarks`, `timeoutSeconds`, `resourceVersion`, the selectors), hands each line to `callback(type, object)` as parsed JSON (dates as strings, which `jobStatusOf` reads), calls `done(error)` once on an end, an abort or a status other than 200 (an `Error` with `statusCode`), and swallows what `callback` throws. In 2.0.3 it also ends a stream that is quiet for 30 s; the package raises that limit past its longest stream, and bounds a stream with `timeoutSeconds` and its own idle check. The list, the diff, the backoff, the 410 handling and the per-Job queues are therefore the package's own, over `Watch` and `listNamespacedJob`.

## Security defaults

Every Job runs with:

- `restartPolicy: Never`, `backoffLimit: 0`, `ttlSecondsAfterFinished: 600`, `activeDeadlineSeconds: 3600` unless the spec names its own;
- pod: `runAsNonRoot: true`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`, `hostNetwork`, `hostPID` and `hostIPC` false, `enableServiceLinks: false`, emptyDir volumes, each with a `sizeLimit`, and existing claims only (never a host path);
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

Every failure rejects with a `KubernetesError` (a `DomainError` of `@starci/common`) whose `code` is stable, whose `kind` is the harness `ErrorKind`, with `status` (the HTTP status, or null), `detail` (the API's Status message or the broken rule) and non-secret `context`: `KUBERNETES_OFF`, `KUBERNETES_CONFIG_INVALID`, `KUBERNETES_SPEC_INVALID`, `KUBERNETES_REJECTED` (400, 422), `KUBERNETES_FORBIDDEN` (401, 403), `KUBERNETES_NOT_FOUND` (404, 410), `KUBERNETES_CONFLICT` (409), `KUBERNETES_RATE_LIMITED` (429), `KUBERNETES_TIMEOUT` (`requestTimeoutMs`, 408, 504), `KUBERNETES_WAIT_TIMEOUT`, `KUBERNETES_UNAVAILABLE` (5xx, a refused or dropped connection), `KUBERNETES_HANDLER_FAILED` (a watch handler threw; only through `onError`), `KUBERNETES_STDIN_FAILED` (the stream given to `exec` broke; a closed connection ends the program's stdin too, so it may have taken the half it got as its whole input), `KUBERNETES_JOB_FAILED`, `KUBERNETES_UNKNOWN`.

## RBAC

```ts
import { rbacFor } from "@starci/kubernetes/rbac"

const { manifests } = rbacFor({
    component: "builder",
    namespace: "apps",
    capabilities: ["jobs:run", "jobs:read", "jobs:cancel", "secrets:write:app-runtime", "workloads:restart:deployment/api"],
})
```

`jobs:read` already holds `watch` on Jobs; `jobs:watch` is the narrower choice for a watcher. One ServiceAccount per component, and a namespaced Role and RoleBinding of the same name; never a ClusterRole, never `*`.

What a Role cannot hold, so read it before you grant: `objects:list`, `objects:create`, the `create` half of `objects:apply`, `pods:list` and `pods:exec` reach every object of their kind in the namespace (`objects:list:secret` reads every Secret there). A right to patch answers the whole object, so `secrets:write:<name>` can read that Secret, and `objects:remove` of one object holds `get` on it. Whoever may create Jobs or pods can mount any Secret of the namespace. The arguments of `exec` stand in the API server's audit log: give a secret by `stdin` alone.

| capability | rule |
|---|---|
| `jobs:run` | `batch` `jobs`: `create` |
| `jobs:read` | `batch` `jobs`: `get`, `list`, `watch`; `pods`: `get`, `list`, `watch`; `pods/log`: `get` |
| `jobs:watch` | `batch` `jobs`: `get`, `list`, `watch` (what `status`, `wait`, `list` and `watch` need; nothing on pods, for a component that reads no log) |
| `jobs:cancel` | `batch` `jobs`: `delete` (the garbage collector removes the pods) |
| `workloads:read:<kind>/<name>` | `apps`: `get`, `resourceNames` |
| `workloads:scale:<kind>/<name>` | `apps` `<kind>s/scale`: `patch`, `resourceNames` |
| `objects:get`, `:patch`, `:remove:<kind>/<name>` | that verb (`remove`: `delete`, `get`), `resourceNames` |
| `objects:replace:<kind>/<name>` | `update`, `resourceNames` |
| `objects:apply:<kind>/<name>` | `patch`, `resourceNames`; `create` on the kind (the API cannot narrow it to a name) |
| `objects:list:<kind>`, `objects:create:<kind>` | that verb on the kind |
| `pods:list`, `pods:log` | `pods`: `get`, `list` (and `pods/log`: `get`) |
| `pods:exec`, `pods:exec/<pod>` | `pods`: `list`; `pods/exec`: `create`, `get`; for one pod both narrowed by `resourceNames` |
| `secrets:write:<name>` | `secrets`: `patch`, `resourceNames: [<name>]` |
| `workloads:restart:deployment/<name>` | `apps` `deployments`: `patch`, `resourceNames: [<name>]` |
| `workloads:restart:statefulset/<name>` | `apps` `statefulsets`: `patch`, `resourceNames: [<name>]` |

`secrets` and `restart` need no `get`, so none is granted for them. A Job's own service account (`serviceAccountName`) is a component with no capability: `rbacFor({ component: "importer-job", namespace, capabilities: [] })` returns the ServiceAccount alone.

With Helm, the chart owns these objects: generate them at build time (`JSON.stringify(manifests)` written as `templates/<component>-rbac.json`, or each manifest converted to YAML) and commit the file with the chart, so the chart review sees the exact rules; the component's Deployment sets `serviceAccountName: <component>`. NetworkPolicies are chart objects too: `network.labels` only labels the Job's pod so they select it.

## What it does not do

No object kind outside `OBJECT_KINDS`, no cluster-wide grant from `rbacFor` (a cluster-wide kind is refused: use an admin kubeconfig for those), no attach, port-forward or copy into a pod, no SSH of its own.

## Tests

`npm test` typechecks, lints and runs the `node:test` specs (the API clients replaced at the provider boundary, no cluster and no network) under 90% line coverage.
