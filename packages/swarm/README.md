# @starci/swarm

Docker Swarm for a StarCi back end over the Docker Engine API: one package, two entries. A component runs one-off jobs, creates and removes secrets, moves a service to a new secret and restarts a service, with secure job defaults, and nothing more. It has the service shape of `@starci/kubernetes` (`SwarmJobs` beside `KubernetesJobs`, `SwarmSecrets` beside `KubernetesSecrets`, `SwarmServices` beside `KubernetesWorkloads`), so an app that moves between the two changes its glue, not its domain code.

| entry | holds |
|---|---|
| `@starci/swarm` | `SwarmModule` (`register` / `registerAsync`), `SwarmJobs`, `SwarmSecrets`, `SwarmServices` with `InjectSwarmJobs`, `InjectSwarmSecrets`, `InjectSwarmServices`, `createSwarm` for plain Node, `buildJobService` (the create body, for review), the coded `SwarmError` |
| `@starci/swarm/testing` | `FakeSwarmEngine` (an in-memory Engine API v1.44 behind the transport port), `createTestSwarm`, `swarmTestingModule`, `FakeSwarmClock` |

## Install

```sh
npm install @starci/swarm
```

`@nestjs/common`, `@nestjs/core` and `reflect-metadata` are optional peers (`createSwarm` needs none of them). The one runtime dependency is `@starci/common`.

## Register

```ts
SwarmModule.registerAsync({
    isGlobal: true,
    useFactory: () => ({
        // parsed in the app (BE-CONFIG-2); the package reads no environment
        connection: { kind: "socket", path: "/run/launcher/engine.sock" },
        // or { kind: "tcp", host: "swarm-manager.internal", port: 2376, tls: { ca, cert, key } }
        // or { kind: "off" } in an environment without Swarm: every call refuses with SWARM_OFF
    }),
})
```

| option | default | meaning |
|---|---|---|
| `connection` | (required) | `socket` (a unix socket, or a Windows named pipe; default `/var/run/docker.sock`, `//./pipe/docker_engine` on Windows), `tcp` (mutual TLS only, the certificate verified), or `off` |
| `apiVersion` | `1.44` | the `/v1.NN` prefix of every path; 1.44 or newer |
| `requestTimeoutMs` | 30000 | one Engine call |
| `pollIntervalMs` | 2000 | how often `wait` reads a status |
| `updateAttempts` | 3 | tries of a service update when the version index moved |
| `clock`, `nameSuffix` | system clock, 8 random hex | for specs |

## Jobs

```ts
constructor(@InjectSwarmJobs() private readonly jobs: SwarmJobs) {}

const job = await this.jobs.run({
    namePrefix: "report",
    image: "registry.example/report@sha256:…",          // by digest; a tag only with allowTag: true
    command: ["/app/report"],
    args: ["--month", "2026-11"],
    env: { LOG_LEVEL: "info" },                          // not for secrets: inspect shows the environment
    secretRefs: [{ secret: dbUrl, target: "db_url" }],   // /run/secrets/db_url, owned by the job's user, mode 0400
    resources: { limits: { cpus: 0.5, memoryBytes: 256 * 1024 ** 2, pids: 128 }, reservations: { memoryBytes: 128 * 1024 ** 2 } },
    deadlineSeconds: 900,
    networks: ["reports-jobs"],                          // a dedicated overlay network
    labels: { team: "finance" },
    tmpfs: [{ target: "/tmp", sizeBytes: 64 * 1024 ** 2 }],
    placement: ["node.labels.pool==jobs"],
})
const done = await this.jobs.wait(job.name, { timeoutMs: 20 * 60_000 }) // phase succeeded | failed
const { text, truncated } = await this.jobs.logs(job.name, { tailLines: 200, limitBytes: 64 * 1024 })
await this.jobs.cancel(job.name)                                       // removes the service; false when absent
const { items } = await this.jobs.list({ labels: { team: "finance" } })
await this.jobs.reap({ olderThanMs: 24 * 3_600_000 })                  // on a schedule
```

- `run` creates a service in `ReplicatedJob` mode with `MaxConcurrent: 1` and `TotalCompletions: 1` and answers `{ name, id }`. The name is the prefix and a random suffix.
- `status` reads the service and its tasks: `pending` (no task yet, or a task in `new` to `starting`), `running`, `succeeded` (a task in `complete`) or `failed` (no active task, the latest in `failed`, `rejected`, `shutdown`, `remove` or `orphaned`), with `createdAt`, `startedAt` (when Swarm created the task; a task carries no container start time), `finishedAt`, `deadlineAt`, the task counts, the labels and `failure` (`reason`, the Engine's `Err` or `Message`, the exit code).
- `wait` polls until the job finishes. Past `timeoutMs` it rejects with `SWARM_WAIT_TIMEOUT` and the job keeps running. Past the job's deadline it removes the service and answers `failed` with reason `DeadlineExceeded`.
- `logs` reads stdout and stderr of the service (no follow), the last `tailLines` (1 to 10000, default 1000), cut at `limitBytes` (default 1 MiB, at most 10 MiB) with `truncated` set. The Engine reads logs only from the `json-file`, `local` and `journald` drivers, so a job logs to `json-file` (10 MB, 2 files). Read the logs before the job is removed.
- `cancel`, `status` and `logs` act only on services this package created (the `starci.swarm.job` label and job mode); any other service answers `SWARM_NOT_FOUND`.
- `list` answers `{ items, next: null }` (the Engine does not page services) in two Engine calls.
- `reap` removes the finished jobs that finished at least `olderThanMs` ago, and the unfinished ones past their deadline.

### Secure defaults

Every job gets these; the spec cannot turn them off except through the switch named in the last column.

| default | how | switch |
|---|---|---|
| non-root user | `User: "65534:65534"`; a numeric `uid[:gid]` only; uid or gid 0 refused | `unsafe.allowRoot` |
| read-only root filesystem | `ReadOnly: true`; writable space is size-limited tmpfs only | `unsafe.writableRootFilesystem` |
| every capability dropped | `CapabilityDrop: ["ALL"]`, nothing added | `unsafe.addCapabilities` (never `CAP_SYS_ADMIN`) |
| no new privileges, default seccomp and AppArmor | `Privileges.NoNewPrivileges`, `Seccomp` and `AppArmor` mode `default` | none |
| a process limit | `Resources.Limits.Pids: 256` | `resources.limits.pids`; 0 (unlimited) only with `unsafe.unlimitedPids` |
| CPU and memory limits | 1 CPU, 512 MiB unless the spec names its own | none (limits are always set) |
| restart condition none | `RestartPolicy: { Condition: "none" }` | none |
| image by digest | `repo@sha256:<64 hex>` | `allowTag` |
| an init process | `Init: true` reaps zombies and forwards signals | none |
| no privileged mode | the service API has no privileged field; the package sets none of the device or privilege fields | none |
| no host network | `host`, `bridge`, `none`, `ingress` and `docker_gwbridge` refused; overlay networks named by the spec only | none |
| no bind mount, never the Docker socket | the only mounts are tmpfs, never over `/`, `/proc`, `/sys`, `/dev`, `/run/secrets`, `/var/run` or the socket | none |
| package labels | keys under `starci.swarm.` are refused in the spec | none |

## Secrets

```ts
const dbUrl = await this.secrets.put("db-url", parsedSettings.databaseUrl) // { id, name: "db-url-v<time>-<random>" }
await this.secrets.remove("db-url-vm1abc-1a2b3c4d")                          // false when absent; SWARM_CONFLICT while in use
```

A Swarm secret cannot be changed after it is created (only its labels can), so `put` always creates a new version (1 byte to 500 KiB, text, a `{ reveal() }` holder or bytes). The value is sent once, base64 in the create body, and is never returned, logged or put in an error; the Engine's message is dropped from an error of a create.

## Services

```ts
const rotated = await this.services.rotateSecret("app_api", { target: "db_url", newSecret: dbUrl })
// rotated.previous is the old version: remove it once nothing uses it
await this.secrets.remove(rotated.previous.name)

await this.services.restart("app_api") // TaskTemplate.ForceUpdate + 1, as `docker service update --force`
```

Both read the service with its `Version.Index`, change the spec and send it back with `?version=`. When another writer moved the index in between, the Engine refuses ("update out of sequence") and the change is read and applied again, up to `updateAttempts`, then `SWARM_VERSION_CONFLICT`. Fields the package does not know travel back unchanged. A rotation keeps the file name, owner and mode, and updates nothing when the service already uses the new secret.

## Errors

Every failure is a `SwarmError` (a `DomainError` of `@starci/common`) with a stable `code`, a `kind` and a `context` that holds the operation, the status and the Engine's message, never a secret value, an environment value or a request body.

| code | kind | when |
|---|---|---|
| `SWARM_OFF` | unavailable | `connection: { kind: "off" }` |
| `SWARM_UNAVAILABLE` | unavailable | the socket, pipe or TCP address refused or dropped the connection, or TLS failed |
| `SWARM_TIMEOUT` | unavailable | one Engine call ran past `requestTimeoutMs` |
| `SWARM_WAIT_TIMEOUT` | unavailable | `wait` ran past `timeoutMs` |
| `SWARM_NOT_MANAGER` | unavailable | 503: the node is not part of a swarm, or not a manager |
| `SWARM_FORBIDDEN` | forbidden | 403, from the Engine or a proxy in front of it |
| `SWARM_NOT_FOUND` | not-found | 404, a secret target the service does not mount, a service that is not a job of this package |
| `SWARM_CONFLICT` | conflict | 409 (a name taken), a secret in use |
| `SWARM_VERSION_CONFLICT` | conflict | a stale version index after every attempt |
| `SWARM_SPEC_INVALID` | invalid | the package refused a spec, name or option before any call |
| `SWARM_REJECTED` | invalid | another 400 |
| `SWARM_UNKNOWN` | internal | 500 or another status, or a body that is not JSON |

## How it differs from Kubernetes Jobs

- **No TTL.** Swarm has no `ttlSecondsAfterFinished`: a finished job's service stays until it is removed. Run `reap` on a schedule.
- **No active deadline.** Swarm has no `activeDeadlineSeconds`: `deadlineSeconds` is a label the package writes and enforces in `wait` and `reap`. A job nobody waits on and nobody reaps runs on.
- **No backoff.** Restart condition is none and one completion is asked for: one failed task is a failed job.
- **Immutable secrets.** A Kubernetes Secret is patched in place; a Swarm secret is created anew and the service moved to it (`put`, `rotateSecret`, then `remove` the old one), which replaces the service's tasks.
- **No per-pod network policy.** Swarm has no NetworkPolicy. A job's isolation rests on the networks it is attached to: give jobs a dedicated overlay network with nothing else on it (or none), and control egress outside Swarm (the host firewall, an egress proxy).
- **Logs** come from the service (all its tasks), and only while the service exists.

## Security

Access to the Docker Engine API on a manager is root-equivalent on the whole cluster. Whoever can create or update a service can mount the host's root filesystem or the Docker socket into it, run it on any node, attach it to any network and read every secret. The secure defaults above bind what this package sends; they do not bind anything else that holds the same socket.

So an app that uses this package must not be handed the raw Docker socket (or a TCP endpoint with a client certificate) if it also runs untrusted code or faces the internet. Deploy it like this:

1. **A dedicated launcher.** A tiny service of its own on a manager node (`node.role==manager`) holds the Engine socket and runs this package. It exposes only its own narrow API (run the job template `x` with these arguments, rotate the secret of service `y`) on an internal overlay network (`internal: true`), checks the image against an allowlist of digests and the service names it may touch, and is the only holder of the socket. The internet-facing app calls the launcher, never the Engine. This is the only deployment that holds when the app is compromised: the Engine API cannot be narrowed by path, because `POST /services/create` and `POST /services/{id}/update` carry the mounts and privileges in their body.
2. **Under the launcher, a socket proxy** that admits exactly the endpoints below by method and path and refuses everything else (containers, exec, images, volumes, nodes, swarm, plugins, configs). A proxy that switches whole API sections on (services, tasks, secrets) and POST as a whole also admits updating and removing every service; prefer one that matches method and path, and check what yours enforces.

The endpoints this package calls, all under the version prefix (`/v1.44` by default):

| method | path | used by |
|---|---|---|
| `POST` | `/v1.44/services/create` | `SwarmJobs.run` |
| `GET` | `/v1.44/services/{id}` | `SwarmJobs.status`, `wait`, `logs`, `cancel`; `SwarmServices.rotateSecret`, `restart` |
| `GET` | `/v1.44/services` (query `filters`) | `SwarmJobs.list`, `reap` |
| `POST` | `/v1.44/services/{id}/update` (query `version`) | `SwarmServices.rotateSecret`, `restart` |
| `DELETE` | `/v1.44/services/{id}` | `SwarmJobs.cancel`, `wait` (deadline), `reap` |
| `GET` | `/v1.44/services/{id}/logs` (query `stdout`, `stderr`, `follow=false`, `timestamps`, `tail`) | `SwarmJobs.logs` |
| `GET` | `/v1.44/tasks` (query `filters`) | `SwarmJobs.status`, `wait`, `list`, `reap` |
| `POST` | `/v1.44/secrets/create` | `SwarmSecrets.put` |
| `GET` | `/v1.44/secrets` (query `filters`) | `SwarmSecrets.remove` |
| `DELETE` | `/v1.44/secrets/{id}` | `SwarmSecrets.remove` |

An app that only runs jobs needs the first seven rows without `POST …/update`; one that only rotates secrets needs `GET /services/{id}`, `POST …/update` and the three secret rows. No `GET /_ping`, `/info`, `/version`, `/containers`, `/exec`, `/images`, `/configs`, `/nodes` or `/swarm` call is made.

## The client

The package talks to the Engine API itself, with Node's own `http` and `https` clients: `socketPath` for a unix socket or a Windows named pipe, mutual TLS for TCP. It uses ten endpoints, each with a small named request or response type written from the v1.44 reference (`src/engine/types.ts`), behind one transport port (`EngineTransport`) that the specs replace with an in-memory engine. A client library was weighed and not taken: `dockerode` (5.0.1) ships no types of its own (`@types/dockerode` is a separate package, at 4.0.2 when this was written), pulls `docker-modem`, `tar-fs`, `@grpc/grpc-js` and `protobufjs` for features this package never calls, and would put its own request building between the package and the bodies whose security fields are the point of the package.

## Engine API version

The package targets Engine API **v1.44**: the first version with `TaskTemplate.Networks` as the only networks field (the top-level `Networks` is deprecated there) and with `Privileges.Seccomp` and `AppArmor` on services. Job modes (`ReplicatedJob`, `GlobalJob`), `CapabilityDrop`, `Resources.Limits.Pids` and `JobIteration` came in v1.41 (Docker Engine 20.10). Every engine in the documented version table (Docker 28.0 to 29.10) accepts 1.44, the harness pin (`docker-ce` 29.9.3, API 1.56) among them. `apiVersion` raises the prefix.

## Tests

`npm test` typechecks, lints and runs the `node:test` specs under 90% line coverage: the create body with every default, status from task states, wait timeout and deadline cancel, log limits and the multiplexed stream, reap selection, secret rotation with version-index conflicts, error mapping, the module and the HTTP transport against a local socket. Nothing in them reaches a Docker Engine; the package has not been run against a real Swarm (see the CHANGELOG).
