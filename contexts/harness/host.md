# The host environment

What a shell on the harness host does differently from the textbook, and the one way to work with it. Every role and host
(Claude Code, Codex, Devin) reads it before spawning a tool on Windows or from a Devin Desktop shell.

## Spawning a process

- **Devin's backend variable.** `ACP_BACKEND=windsurf` leaks into shells spawned from Devin Desktop and makes the `devin`
  CLI take the Windsurf auth branch, which rejects valid Devin credentials. Before spawning `devin`, drop it:
  `Remove-Item Env:ACP_BACKEND` (PowerShell) or `env -u ACP_BACKEND` (POSIX).
- **No `.cmd` shim without a shell.** On Windows a `.cmd` or `.bat` shim (`npm.cmd`, `npx.cmd`) cannot run without a
  shell. Run `node.exe` with the tool's script instead; the CLI does this for npm and refuses a `.cmd` with that hint
  (`cli/src/shared/exec.ts`).

- **A long-lived dev process is started outside the desktop app.** A process started from an agent's shell inside a
  desktop agent app (a dev stack, a dev server, a watcher, a tunnel) is a child of that app and dies when the app
  updates or restarts, mid-session and without a message. Start anything that must outlive the session through a launcher
  of the operating system, such as a scheduled task that runs once and at once (`schtasks /Create /SC ONCE ... /F`, then
  `schtasks /Run /TN <name>`, on Windows; `systemd-run --user` or `nohup setsid` elsewhere), with its output sent to a
  log file, and read its state from the stack's own status verb and that log, never from the shell that started it.
  A short command, a check or a build stays in the agent's shell. Why: a stack that vanishes with the app looks like a
  crash of the stack, and the session that follows debugs a failure that never happened. Held by review.

## The host stack

- **Optional native monitor.** Install the monitor separately in the main checkout's git-ignored `app/` directory. The
  `whenInstalled` entry in [infra/host/services.yaml](../../infra/host/services.yaml) points to its launcher beside the shared state directory.
  `starci host up --stack starci` includes it when present. Use `starci host status monitor`, `starci host up monitor`
  and `starci host down monitor` to manage the dashboard independently of the containers. Stop it before removing the app.
- **One compose stack, defined in the harness.** The containers the harness itself needs on a host (the shared SonarQube, its
  database, its admin bootstrap, its public tunnel, and the local npm registry on 127.0.0.1:4873) are one Compose project,
  `starci`, whose files are [infra/host/stack/](../../infra/host/stack/) and nowhere else; [infra/host/services.yaml](../../infra/host/services.yaml)
  declares each as a service with `stack: starci`. Bring it up with `starci host up --stack starci`, read it with
  `starci host status --stack starci`: both are idempotent and neither recreates a running container. Never start one of these
  containers by hand with `docker run` or from a compose file of another folder: a container compose did not create blocks the
  stack's own, and one loaded from another path keeps running a definition nobody maintains.
- **Data lives in named volumes.** The stack's volumes (`starci-sonarqube-*`, `starci-local-registry-storage`) outlive their
  containers. `host down` stops containers and removes nothing; never run `docker compose down -v` or `docker volume rm` on them
  without the owner's yes ([rules.md](rules.md) rule 2). Anonymous volumes are another matter: "Docker's disk" below.
- **A full disk makes Docker read-only.** When the drive that holds Docker Desktop's data is full, every write to the Docker
  store fails with `read-only file system` (a build, a container removal) and stays so after space is freed, until Docker
  Desktop restarts. Free space first, then ask the owner to restart it: a restart stops every stack on the host.
- **Fixed-IP edge network.** The embeddings gate and its tunnel share the named network `<project>-edge`
  ([embeddings.yaml](../../infra/host/stack/embeddings.yaml): subnet `10.77.84.0/29`, the gate at `10.77.84.2` with the alias
  `embeddings-gate`, the tunnel at `10.77.84.3`). The tunnel's ingress calls the gate **by address**
  ([embeddings-tunnel.yml](../../infra/host/stack/embeddings-tunnel.yml)), so traffic never depends on Docker's embedded DNS
  lookup; the alias stays for other callers. The gate probes Caddy's health port, the distroless tunnel image runs
  `cloudflared tunnel ready`, and both carry `restart: unless-stopped`.

## Host Operations: Facts to Primitives

Act on the local host through CLI primitives first; fall back to `starci os exec` only when no primitive covers the operation.

| Host condition | Primitive |
| --- | --- |
| Drive below `host.diskFloorMb` or `host.diskWarnMb` | `starci lane prune-installs [--idle-hours <n>] [--execute]` (landed/idle worktrees and Docker sweep), `starci ops reap --temp [--temp-minutes <n>] [--execute]` (safe OS temp sweep), `starci lane remove <worktree> --execute` |
| Orphan harness runs holding RAM or locks | `starci ops reap [--execute]` (stops recorded runs whose launcher is gone past `reap.graceMinutes`, logged in `<lanes>/_reap.log`) |
| Down host stack services (SonarQube, registry, embeddings) | `starci host status [--stack starci]`, `starci host up [--stack starci]`, or `starci host up --host local --execute` |
| Service health or embedding parity check | `starci host doctor [--host <name>]` (pure read-only probe, default `local`) |
| Dead or stuck lane or heavy slots | `starci slot list`, `starci slot release <kind\|all> --stale`, `starci slot kill <kind> <n> --execute` (last resort) |
| High host memory or heavy-command queue | `starci host load` (slots, disk/commit floors, queue, top memory holders) |
| Unhandled local OS operation (no primitive fits) | `starci os exec --script <file> [--cwd <dir>] [--stdin-env A,B] [--timeout <s>]` (dry run first, then `--execute` with owner OK; repeated scripts are promoted to a CLI primitive in a lane) |

- **`starci os exec`** (`--script <file> [--cwd <dir>] [--stdin-env A,B] [--timeout <s>] [--execute]`, `roles: ["owner"]`) is the
  local-host counterpart to `starci vps exec`. A dry run prints the detected runtime, the script's sha256, and the script body
  without running anything. `--execute` enforces `install-guard` (`cli/src/core/dependencies/install-guard.ts`), passes `--stdin-env A,B`
  values from stdin into the process environment without printing them, streams redacted output, and appends an audit record to
  `.runtime/os-exec.log`. When a custom script repeats, promote it to a dedicated CLI primitive in a lane.
- **`starci ops reap --temp [--temp-minutes <n>] [--execute]`** safely sweeps stale OS temporary files older than `--temp-minutes`
  (dry run first; `--execute` deletes).

## Roles and machines

One command brings a host up, with no question asked; the machines live in a local settings.yaml, because the repository is pushed and
shared; a machine hosts one or more roles, at least one.

### Roles

[infra/roles.yaml](../../infra/roles.yaml) is the generic catalog, pushed, with no address, user, port or account id. The roles are
the options of a VPS, each chosen per machine; every stack is its own, so a machine takes monitoring without CI, CI without monitoring,
or both:

| Role | Services (`<role>.<service>`, on by default unless marked off) |
| --- | --- |
| `app-host` | runs the app stacks; `engine: swarm` (built), `k3s` declared for a later train |
| `starci` | `embed` (the embedding model behind its gate), `buildkit` (off; rootless, lane t190-buildkit), `sonar` (off), `registry` (off) |
| `monitor` | the monitoring stack `starci-monitor` and the Swarm UI: `prometheus`, `grafana`, `loki`, `alertmanager`, `exporters`, `portainer`, `bot` (off) |
| `ci` | the CI stack `starci-ci`: `jenkins` (the shared Jenkins of [managed-vps.md](managed-vps.md) "The CI stack"); `gh-runners`, the GitHub Actions runners of the machine's repositories, rootless beside any other role ([managed-vps.md](managed-vps.md) "GitHub Actions runners") |
| `edge` | `traefik` |
| `dev` | `docker` (the machine `local` only) |
| `backup` | `pull`: a weekly copy of each app's newest encrypted database dump (the machine `local` only; [managed-vps.md](managed-vps.md) "Backup copies") |

Each service says, per placement (`on.local` for this harness host, `on.remote` for a managed server), its `kind` (`swarm-stack`,
`host-compose`, `host-units` or `host-schedule`, a job of this machine's own scheduler), the deployer it already had (`via`: the infra/host/services.yaml services of this machine, `vps service|monitor|ui|edge up` of a
server, or a host-compose adapter), its images pinned by digest (pins of contexts/stack/pins.yaml where they exist; specs hold them equal
to the deployers' own files), its limits, its health probe, the secret names it needs (the values stay in the sealed stores) and its network
and endpoint. Nothing runs differently because of the catalog: the host stack still runs from infra/host/stack/, the VPS embeddings from
infra/vps/services/embeddings/. BuildKit's entry (`starci.buildkit`, `host-compose`, project `buildkit`) is reserved: lane t190-buildkit
builds its definition (infra/vps/services/buildkit/) and registers its adapter (render, up, down, ping) in `cli/src/core/services/host-compose.ts`;
until then it reads `unbuilt` (`HOST_SERVICE_UNBUILT`) and nothing is deployed for it.

### What `infra/` holds

`infra/` (git-tracked) is what is put on a machine and run there.

| Path | Holds |
|---|---|
| `infra/roles.yaml` | the roles a machine can host and the services each turns on, on this host and on a server |
| `infra/catalog/` | the addon catalog of host files, one file per category ([managed-vps.md](managed-vps.md) "Install from one file") |
| `infra/host/` | this machine: `services.yaml` (each service's check, start, stop and schedule) and `stack/`, the Compose files of the host stack |
| `infra/vps/` | a managed server: `policy.yaml`, the `monitor/` and `ci/` stacks, and `services/` |

### Host settings

The harness keeps its files in three strictly separated directories ([state.md](state.md)): `infra/` holds git-tracked declarations,
`.config.example/` the tracked examples and defaults (`vps/server.example.yaml`, `telegram.yaml`); `.config/` (git-ignored) holds all installation-private configuration and sealed
envelopes; and `.runtime/` (git-ignored) holds disposable runtime state, SQLite ledgers, caches, and logs — never private
configuration or sealed envelopes.

Each installation keeps non-secret settings in one `.config/settings.yaml` (CONTRIB-4). Consumers read validated settings through the harness.
A process may pass a resolved budget to a child. Shared defaults live in `infra/` and `.config.example/`, measurements in `.runtime/`. The schema and tracked
template change together. CI can run with no private file.

The installation reads private overrides in `.config/{heavy,slots,retention,telegram}.yaml`. A missing file or field takes the shipped default, which `.config.example/` shows.
Lists replace their defaults. Invalid settings refuse the first load. A waiting command keeps its last valid rules while a reload fails. Keep a value in one file only.

`.config/heavy.yaml` holds the limits of heavy work ([cli/README.md](../../cli/README.md) "Heavy-command governor"): `ramLimitMb`, the RAM all heavy commands together may book, and
`pageLimitMb`, the page file beyond it, in MiB. Without them the pool is the machine's RAM and no page file. The page file counts only where the host reports its free
commit (Windows), and never beyond what is allocated. `commitFloorMb` is the free commit every start leaves the host. `smoke` sets the first run of a command nothing measured. `testWorkers` bounds
the workers of a test run and `maxHeavyCommands` the number of commands running at once. The pool books memory; Windows chooses which pages it evicts.
The Codex client manages its own threads.

The private `.config/` folder belongs to one harness installation:

- `.config/settings.yaml` (`schema: starci/machines`): the one settings file per installation, holding `host`, `machines`,
  `devSync` (with `devSync.laneBatch`, batch landing, off by default: [../project/cicd.md](../project/cicd.md) "Batch landing"), and `ciWatch`, read fresh at each use by `core/config/host-settings.ts` and `core/services/machines.ts`.
- `.config/vps/<id>.yaml`: install and placement declaration per server.
- `.config/vps/servers/<id>.yaml` and `.config/vps/servers/<id>.enc.yaml`: server inventory and the one sealed envelope per
  server or machine.
- `.config/vps/cloudflare.enc.yaml`: sealed Cloudflare API token.
- `.config/secret.env`: the host secret file, every key contexts/checks/security.yaml `secretKeys` lists (`KEY=VALUE` lines), read by the one
  secret loader `cli/src/core/config/secret-env.ts` after the process environment; never printed. It is the one place: a `secret.env` at
  the harness root is not read, and a refusal names `.config/secret.env`.

The tracked `.config.example/` shows what goes where: `.config.example/secret.env.example` names every key of `.config/secret.env`,
each empty with what it is and where to get it, and `.config.example/settings.example.yaml` is a placeholder settings.yaml (every
field of the schema, values from the documentation ranges). A new installation runs `starci config init --execute`, copies
`.config.example/secret.env.example` to `.config/secret.env` and fills the values there.

Git ignores `.config/` whole, and `checkPrivate` in `core/services/machines.ts` refuses writes to tracked or unignored settings inside a
checkout.

`core/services/machines.ts` resolves the directory in order:

1. `STARCI_LOCAL_ROOT/.config` for a fully isolated state root, including tests.
2. `STARCI_CONFIG_DIR`, an absolute private directory outside `node_modules`. An installed CLI can select the folder this
   way without changing its state root. It uses that directory alone.
3. `.config/` under the main checkout of the harness found through `STARCI_INFRA_DIR`, then the working folder's harness home,
   then the CLI's source checkout. All linked worktrees resolve to the same installation.

`starci config init` previews the paths to create. With `--execute` it creates the missing `.config/settings.yaml` and
`.config/vps/` once. Existing files stay untouched. The settings reader in `core/services/machines.ts` accepts only the
`starci/machines` schema at this installation's `settings.yaml`. The operation reaches no VPS.

```yaml
schema: starci/machines
host:
  diskFloorMb: 15360   # the free space a heavy command's drive keeps; over diskFloorMb of heavy.yaml, the default
  diskWarnMb: 51200    # under this much free, lane gate warns early and lists the landed worktrees that can be removed; over diskWarnMb of heavy.yaml
```

A host with no settings.yaml (a CI runner) reads every default.

### Machines

A machine is an entry of [settings.yaml](#host-settings) written by the CLI. Every CLI write of settings.yaml (a machine, `devSync.local` of a dev
publish) goes through one round-trip writer (`editSettings`, cli/src/core/services/machines.ts): it sets only the key it owns in the file's own YAML
document, so every other key, comment and order stays byte for byte, a key that build's schema does not know (`devSync.laneBatch`) included; it
never re-serialises the file from a parsed object. A published CLI's own package is never
its configuration directory. With no configuration home `vps add` refuses.
A remote machine always has a login user: `--user`, or the `user:` of the inventory file it imports (with its `sshPort`). `local` (this host) is always present, with roles `starci` (sonar, registry, embed with its
tunnel) and `dev`, until the owner changes it.

| Verb | Does |
| --- | --- |
| `starci vps add <name> --host <addr> --user <u> [--port <p>] [--ssh-key <path>] --roles <r1,r2,...>` | registers a machine, no question asked; `--import <.config/vps/servers/<id>.yaml>` (or the inventory file of the same name, when it exists and no `--host` is given) takes its address and keeps its sealed login |
| `starci vps set <name> --roles +starci.sonar,-starci.embed` | `app-host,starci` replaces the roles, `+monitor`/`-edge` adds or removes one, `+role.service`/`-role.service` turns one service on or off against its role's default; `--host`, `--user`, `--port`, `--ssh-key` change the login |
| `starci vps list` · `vps show <name>` · `vps remove <name>` | list the machines (and the fleet's health), show one with the services its roles turn on, forget one (the server is untouched; `local` stays) |

settings.yaml keeps the key's path, never the key. A machine that is no inventory file logs in with that key as its user, its host key pinned
by the user's own `~/.ssh/known_hosts` (StrictHostKeyChecking stays on). The keys a deploy generates (an embeddings gate key, Grafana's admin
password) are sealed to the owner key in `.config/vps/servers/<name>.enc.yaml`. Every vps verb
takes a settings.yaml machine as a managed server.

### `host up|status|doctor --host <name>`

- **`host status --host <name>`** reads every service the machine's roles turn on: `running` (its stack or compose project runs), `adopted`
  (it runs under another name, found by its image), `partial` (a monitoring stack that runs without a component), `missing`, `unsupported`
  (no placement for this kind of machine), `unbuilt` (a host-compose service whose definition is not built yet), each with its drift (a
  running image that is not the pin) and, for an owned running service, its config drift: each file its deployer would write now (the same
  render `vps monitor|ci|service|ui|edge up` or the host-compose adapter compares with `cmp -s` before it redeploys) that differs from the one on
  the server or is not there, read with one sha256 per file and nothing written. Both are listed as findings; neither is a gap. A server is
  read with one read-only probe over its login. `--json` `data.endpoints` lists, per served model, every machine's endpoint in the order a
  router tries them (`starci.embed`: `local` at https://embed.starci.org/v1 first, then each server's `http://embeddings-gate:8080/v1`): the
  list the apps' ai-router profile is made from.
- **`host up --host <name>`** plans the union; **`--execute`** brings it up. Each service gets one state: `keep` (it runs as its deployer
  renders it), `update` (an owned running service with config drift or image drift, e.g. `update (config drift: monitor/stack.yml differs:
  ...)`), `adopt`, `deploy` or `skip`. An `update` runs the deployer's normal up for that service (the monitor services are one stack: one
  `vps monitor up` with the machine's monitor components; the ci services are another: one `vps ci up`), then the same health wait; an update that never turns healthy is rolled back with
  `docker service rollback` of each of its Swarm services (never `docker stack rm`; a host-compose project keeps no previous version and stays
  for inspection). A secret rotated in a sealed file is not seen by the comparison (its value is never opened for a read); a host-stack
  service of `local` has no config drift (compose up --no-recreate). The owner's rule for an ADOPTED service holds: one running under
  another name (traefik and portainer on sv-hk-1) is recorded in settings.yaml (`adopted`) and checked, never redeployed or restarted, its
  config never compared and its image drift reported only. A missing one goes to its deployer (the generated keys sealed from the key
  model), then `host up` waits for its health and, when it never turns healthy, rolls it back (`docker stack rm`, `compose down`, or a stop
  of the infra/host/services.yaml services; volumes stay; `--no-rollback` keeps it for inspection). A monitoring stack that runs without a component is
  kept as it is (adding one is the owner's `vps monitor up --with`). App stacks are never touched. One writer per host: a local lock and a
  lock on the server itself (`/run/starci-host-up.lock`), `HOST_BUSY` naming the holder. An unreachable server is never deployed blind
  (`HOST_UNREACHABLE`).
- **`starci host doctor [--host <name>]`** (default `local`) is a pure read-only service and embedding-parity probe. It makes one
  real call per running service: an embed vector of the pinned dimensions, the Grafana login page, the SonarQube status API, the
  registry ping, the BuildKit ping hook, each Swarm service at its replicas. Then, for every served model, the same fixed text is
  embedded on every machine serving it: equal dimensions and a cosine of at least the catalog's `minCosine` (0.999), else
  `HOST_EMBED_MISMATCH` (mixed vectors would corrupt every app's search). Config and image drift of each service are printed as
  read-only findings; `host doctor` changes nothing.
- `starci host up --stack starci` and `starci host status --stack starci` operate directly on the `infra/host/services.yaml` stack, including installed native services.
  `--host local` is the role-driven view of the same host services.

### What an app needs

An app unit declares the host services it needs in its `.starcistacks/application-stacks.yaml`, beside its shared-service opt-in:

```yaml
environments:
  prod/app:
    hostServices:
      # machine: sv-hk-1          # default: the server its deploy.remote.serverRecipient belongs to (packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml), else local
      needs:
        starci.embed: [local, sv-hk-1]   # the owner's PC first, the VPS as fallback; [] is the landing machine alone
```

`starci app check --env prod` (every unit that declares it) and `starci app stack deploy` (its unit) judge it against this
host's settings.yaml: `HOST_SERVICE_MISSING` when no machine of a need's list hosts the service (an approved deploy refusal), `HOST_ROLE_MISSING`
when the server it lands on lacks `app-host`, `HOST_MACHINE_UNKNOWN` when settings.yaml does not know it. A host with no settings.yaml (a CI
runner) says the judgement was skipped: the machines are the owner host's, never the repository's. The schema is
`$defs.environment.hostServices` of @starci/hfs `application-stacks.schema.yaml`; the render ignores the block.

## Host services

The schedules of the host services are registered once with `starci host install` and removed with `starci host uninstall`. Release alerts on Telegram
are set up and sent with `starci connect telegram`.

A host service is a model or server the host runs once for every app of every environment, published through the host stack
the way the SonarQube is, so an app on a workstation, in CI or in production reaches it by one public URL. Each is a service
of [infra/host/services.yaml](../../infra/host/services.yaml) whose check is its doctor and verify row: `starci host status <id>` reads it,
`starci host up <id>` starts what is down.

### embeddings

The host's GPU embedding model, served at `https://embed.starci.org`: `starci.embed` of the machine `local`. The pinned model is
`qwen3-embedding:4b` at its native 2560 dimensions, with no truncation, manifest `df5bd2e3c74c…` (infra/roles.yaml), the same on every
machine.

- **Where it runs.** The model runs in the host's native Ollama on `127.0.0.1:11434` (service `embeddings`, up when
  `/api/tags` lists the pinned model, at any position), never in a container: the native install reaches the GPU today, Docker Desktop's GPU
  passthrough on Windows and WSL is fragile, and the model is already pulled there. The harness never changes that install or
  its models. In front of it the stack runs two containers from [embeddings.yaml](../../infra/host/stack/embeddings.yaml):
  the gate `embeddings-gate` (Caddy, [embeddings.Caddyfile](../../infra/host/stack/embeddings.Caddyfile)), which reaches Ollama at
  `host.docker.internal:11434` (Docker Desktop forwards it to the host's loopback) and is also served on `127.0.0.1:11435` for a
  process of the host; and `embeddings-tunnel`, the connector of the locally managed tunnel `starci-host-services`, whose ingress
  ([embeddings-tunnel.yml](../../infra/host/stack/embeddings-tunnel.yml)) sends `embed.starci.org` to the gate's fixed address on the stack's
  `edge` network ("Fixed-IP edge network" above). The DNS record is made once with `cloudflared --config infra/host/stack/embeddings-tunnel.yml tunnel route dns
  --overwrite-dns starci-host-services embed.starci.org` (the `--config` keeps the record off the tunnel of the home's default
  config.yml, as [project/stacks.md](../project/stacks.md) says for an app's tunnel); no dashboard step.
- **Auth.** Every call carries `Authorization: Bearer <EMBEDDINGS_API_KEY>`. The token is a host secret: a random value
  appended to the harness `.config/secret.env` once, never printed, read by the secret loader ([rules.md](rules.md) rule 1,
  contexts/checks/security.yaml `secretKeys`) into the one compose process `host up` starts, and by Caddy from its environment when it
  loads the Caddyfile; the tunnel's run token, `HOST_SERVICES_TUNNEL_TOKEN`, is kept the same way. The gate strips the token
  before Ollama. `embeddings-gate` and `embeddings-tunnel` read up only while `GET /v1/models` without the token answers 401,
  so a gate that answered openly reads down.
- **Routes and limits.** Served: `POST /v1/embeddings`, `POST /api/embed`, `GET /v1/models`. Every other method or path is
  404, with or without the token; a served route without the token is 401. A body over 1 MB is 413. At most 4 requests reach
  Ollama at once and the rest wait in Caddy, which with Ollama's own queue bounds the GPU's load. Known gap: there is no per-key
  requests-per-minute limit, since stock Caddy has no rate limiter (it needs the `caddy-ratelimit` plugin and a custom build); a
  leaked token is bounded only by the concurrency cap until it is rotated, and a Cloudflare rate-limiting rule on the host is the
  limit to add when one is needed.
- **The GPU is shared.** The host's GPU has 8 GB and desktop apps hold about 3.6 GB of it, so Ollama keeps about 89% of the
  loaded model on the GPU and the rest on the CPU; the first call after the model unloads waits tens of seconds while it loads.
- **How an app consumes it.** The owner copies the token into the app's own custody, never into a file of the app's tree:
  `starci app secret set --env <env> <member> LOCAL_AI_API_KEY --from-host EMBEDDINGS_API_KEY` seals it without printing it
  ([cli/README.md](../../cli/README.md) "Host secrets"), and a process that needs the value outside the app's runtime reads it
  with `starci app secret get --env <env> <member> LOCAL_AI_API_KEY --to-file` only. The app declares one `@starci/ai-router` embeddings
  profile with the providers `host status --host local --json` lists in `data.endpoints["starci.embed"]`, in that order: the PC
  (`https://embed.starci.org/v1`, a short timeout of about 1.5 s for a query, longer for batch indexing) and the VPS gate
  (`http://embeddings-gate:8080/v1` on the network `starci-embeddings`) as the fallback ("fallback lẫn vps lẫn máy thầy nếu máy thầy k mở thì
  về vps!"), both serving `qwen3-embedding:4b` at 2560 dimensions, no `truncate`. pgvector cannot HNSW-index a `vector` above 2000
  dimensions, so the app's columns become `halfvec(2560)` (the app's own work). The environment declares
  `hostServices.needs: {starci.embed: [local, sv-hk-1]}` ("What an app needs" above).
- **Data note.** A staging or production text sent to the PC travels over the Cloudflare tunnel with the gate key; the owner accepts this
  because the PC is his own machine.

## WSL memory

On a Windows host the WSL VM (vmmem, which Docker Desktop runs in) keeps the Linux page cache as committed memory and gives it back only when
told: it held 32 GB of commit while its distro used 2 GB, and the host ran out of commit ("paging file is too small") with RAM still free.
`starci host up --host local` merges `[experimental] autoMemoryReclaim=dropcache` into `%UserProfile%/.wslconfig`, keeping every other key and
section (`cli/src/core/services/wsl-config.ts`), and says so; WSL reads it at its next start, so it takes effect after the owner's next
`wsl --shutdown` (or reboot), which the harness never runs.

## Docker's disk

A compose file is started with `starci docker up`, which takes its place in the memory pool and never renews a volume, and stopped with
`starci docker down`, which keeps volumes and images.

Docker Desktop on Windows keeps its whole store (images, build cache, containers, volumes) in one WSL data disk, a vhdx under its
`CustomWslDistroDir` (`%APPDATA%/Docker/settings-store.json`; on this host `D:/docker/DockerDesktopWSL/disk/docker_data.vhdx`). The vhdx
only grows: deleting inside Docker frees space in the Linux filesystem, never on the Windows drive. On 2026-12-02 it had reached 121.6 GB,
mostly 2026 unused anonymous volumes (~104 GB), 6752 build cache entries (~14 GB) and ~7.7 GB of unused images.

- **Throwaway containers take their volumes with them.** An image that declares a `VOLUME` (postgres, redis, an object store) gives
  every container an anonymous volume. A throwaway container is started with `docker run --rm` and removed with `docker rm -f -v`
  (`-v` removes its anonymous volumes and never a named one); a plain `rm -f` pre-empts `--rm` and leaves the volume behind. A
  throwaway compose project is taken down with `compose down -v`; a dev stack's `compose down` and the host stack keep their volumes.
- **The janitor sweeps the rest.** `starci lane prune-installs` ends with the Docker sweep of `janitor.docker` in
  [.config.example/slots.yaml](../../.config.example/slots.yaml): build cache unused for `buildCacheHours` (72), dangling images, and unused anonymous volumes (a
  64-hex name, attached to no container), `batch` (50) per docker call, each removal logged in `<lanes>/_docker-janitor.log`; dry run until
  `--execute`. It never removes a named volume (`starci-local-registry-storage`, an app's data), a container or a tagged image. Never
  run one `docker volume prune` over thousands of volumes: a single prune of ~2000 made the Docker Desktop API answer 502 and stopped the engine.
- **Check the size** of the vhdx on the Windows drive (`Get-Item <vhdx> | Select-Object Length`) against what Docker says it holds
  (`docker system df`); a large gap is space only a compaction returns.
- **Compact it** (the owner, as administrator; it stops every container on the host): sweep first, quit Docker Desktop, `wsl --shutdown`,
  then in an admin PowerShell `Optimize-VHD -Path <vhdx> -Mode Full` (Hyper-V module; without it, `diskpart`: `select vdisk file=<vhdx>`,
  `attach vdisk readonly`, `compact vdisk`, `detach vdisk`), then start Docker Desktop.
- **No automatic reclaim here.** This Docker Desktop (engine 29.9.3, WSL 3.0.5) exposes no sparse-disk or auto-reclaim setting: its
  `settings-store.json` keys and the `docker desktop` CLI (`enable` offers only `model-runner`) show none, the backend knows only
  `diskSizeMiB` (the disk's size limit), and `fsutil sparse queryflag <vhdx>` reports the vhdx not sparse. Whether a later version adds one
  is unknown; until then the sweep plus a compaction is the procedure.

## Dependencies through a link

A package manager command that writes `node_modules` never runs through a link. npm, pnpm and yarn rewrite the folder they install into:
through a junction or a symlink that folder is another checkout's install or the harness install cache, and an `npm ci` there empties the
install every checkout linked to it uses. The writing commands are `ci`, `install` (`i`, `add`), `uninstall` (`remove`, `rm`), `update`,
`prune`, `dedupe`, `rebuild`, `link`, `unlink` and their aliases, of npm, pnpm and yarn (a bare `yarn` installs). A command is refused when
its target's `node_modules` is a junction or symlink, or is a real folder another worktree of the same repository links its own
`node_modules` to. It is judged wherever it hides: chained (`&&`, `||`, `;`, `|`), sent to the background (`&`, `start /b`, a host's
background run), wrapped (`cmd /c`, `sh -c`, `powershell -Command`), after a `cd`, or aimed with `--prefix`, `-C`, `--dir` or `--cwd`. To
install a linked checkout, remove only the link (a plain unlink, never a recursive delete through it) and install its own lockfile.

The judge is one: `installRefusals` of `cli/src/core/dependencies/install-guard.ts`. The CLI's own installs ask it before npm runs
(`DEPS_INSTALL_LINKED`, `DEPS_INSTALL_SHARED`, `cli/src/core/deps/packages.ts`), and every agent host asks it before a shell command
through `starci host guard --hook`, its pre-tool hook (Claude Code: a `PreToolUse` hook on the shell tool running
`node <runtime root>/cli/dist/main.js host guard --hook`; the verb answers the deny decision on stdout). `starci host guard <line>` judges a
line by hand. The same hook judges a file edit when the host runs it on its edit tools too (Claude Code: matcher `Edit|MultiEdit|Write`): it denies nothing and
names the page of [contexts/update](../update/README.md) for an edit of `cli/`, `contexts/`, the Grammar or an app's pin. Why: one `npm ci` in a lane whose `node_modules` was a junction emptied the install every other lane ran on.

## Files and folders

- **`robocopy /MIR` follows junctions.** It can delete through a directory junction (a worktree's `node_modules`). Always
  add `/XJ`.
- **PowerShell writes the ANSI code page.** `Set-Content` and `Add-Content` default to it and corrupt UTF-8 text. Edit
  files with the editor tools, or pass `-Encoding utf8`.
