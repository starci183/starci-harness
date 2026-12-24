# Stacks: how an app runs

`.starcistacks/` at the app root is the one place an app says how it runs: which stacks exist in which environments,
what each one starts, how traffic enters, where its secrets are sealed, what its CI and quality services read, and how
an operator brings it up and down. The harness owns the **shape** (what may exist, what every unit must declare, the
operations and their safety rules); the project owns the **values** (its stacks, components, images, ports, hosts,
secret names and runbook commands).

Two axes name everything below. An **environment** is exactly `dev`, `staging` or `prod`: the safety level, which says how
much a mistake costs and which recipients may open the secrets. A **stack** is what runs in it: an app's own name for a
deployable whole (`control`, `self-hosted`, `app`). A deployable **unit** is one pair, written `<env>/<stack>` (`prod/control`,
`dev/self-hosted`); it is the key of `environments` in `application-stacks.yaml`, its folder `.starcistacks/<env>/<stack>/`, and
what every verb's `--env` takes. Where this file says "an environment" of a runbook, a manifest block or a verb, it means
a unit; only a rule that names the level says `dev`, `staging` or `prod`.

The exact tree (required, allowed and forbidden paths) is the slot `app.starcistacks` in
[hfs/slots.yaml](../hfs/slots.yaml); the laws are R10 `HFS_STACKS_SHAPE` and the `STACKS_*` rules in
[hfs/rules.yaml](../hfs/rules.yaml), which name their enforcers. This file gives the reasons and the operating
rules no slot can express, each under its id; every one without a named rule is held by review. Its secrets are
in [secrets.md](secrets.md), its seeds, copies and stores in [data.md](data.md), and what runs in production in
[production.md](production.md).

## PROJECT-STACKS-1 One root per app, laid out as environment then stack

`.starcistacks/` lives only at the app root, the repository that owns the product's Work ([work.md](work.md)), and covers every side the app
declares ([README.md](README.md) PROJECT-1). A side repository or a side folder carries none (`HFS_STACKS_IN_SIDE`), so a front end that ships
from its own repository finds its stack, and its CI credentials, in the app root's custody.

Below it the layout is `.starcistacks/<env>/<stack>/`, `<env>` one of `dev`, `staging`, `prod` and `<stack>` a name the app
declares under `stacks:`:

```
.starcistacks/
  application-stacks.yaml
  dev/{control,self-hosted}/        staging/{control}/        prod/{control}/
  <env>/<stack>/{infra,runtime,secrets,seeds,README.md,environment.json}
```

- `.starcistacks/<env>/` holds stack folders only: `infra`, `runtime`, `secrets`, `seeds` or a file directly under an
  environment is the one-level layout and is refused (`STACKS_LEGACY_LAYOUT`, `HFS_STACKS_SHAPE`). Nothing reads the old layout, and no shim keeps it working.
- A stack may exist in some environments only: a stack `self-hosted` (the edition a customer installs, run in dev to test it) has `dev/self-hosted` and nothing in
  staging or prod, while `control` runs in all three.
- A stack folder holding only `.gitkeep` is a planned placeholder: it needs no declaration and is never a finding; it becomes a
  unit when `environments.<env>/<stack>` declares it.
- The reserved folders stay beside the environments: `cache`, `brand`, `concepts`, `writing` (the Work: [work.md](work.md)), `canvas`, `security`, `images`, `hosts` and the
  shared `seeds` level (PROJECT-STACKS-12). None of them is an environment or a stack.
- The GitHub Environment of a unit is `<env>-<stack>` (`prod-control`); names that cannot hold a slash (a CI job, a
  Docker stack suffix, a variable suffix, a copy-repository label) use that slug. Renaming a GitHub Environment drops
  its secrets: they are set again by name.

**An app still on the one-level layout** is edited by hand ([harness/rules.md](../harness/rules.md) rule 15): each folder `<old>/` moves to `<env>/<stack>/` with
its sealed files byte for byte (nothing is decrypted), `application-stacks.yaml` gets its `stacks:` and the unit keys, and the `.sops.yaml` path rules and
every reference to the old path follow. Each GitHub Environment takes its new name `<env>-<stack>` and is given its secrets again, by name. The new Environment also takes the old one's variables, its `v*` tag rule and its reviewers, and the old one is deleted. The deploy workflows take environment and stack as inputs. The decrypted copies under `%LOCALAPPDATA%/StarCi/secrets/<project>/<old>/` are deleted.

Why: one root keeps one manifest, one custody and one runbook per unit; two roots drift, and nobody can say
which one deployed. Two axes keep a safety level from being confused with a product: `prod` is the same promise for
every stack, and a new stack (a saas, a test MVP) is a folder, not a new environment name.

## PROJECT-STACKS-2 The manifest declares everything the app runs and reads

`application-stacks.yaml` (schema `starci/application-stacks`) is the declaration everything else is checked
against:

- `sides`: the project's sides as booleans, `{be, fe, packages}`, equal to the sides `hfs.json` declares, with a
  plain-words comment line above it that the scaffold writes (a project without a front end says so). No component,
  deploy image or local process runs an app of a side the project lacks: no web component without fe, no api
  component without be (R399: `STACKS_SIDES_DRIFT`, `STACKS_COMPONENT_SIDE`; a manifest without the field is warned
  `STACKS_SIDES_UNDECLARED`; owner: `@starci/hfs` `runtime/scripts/hfs/rules/project-sides.mts`).
- `components`: every process and dependency the app needs, each with its role and purpose, so a reader can tell a
  durable store from a rebuildable cache without opening a compose file.
- `stacks`: the stacks of the app, `<stack>: {summary}`, one plain sentence each. A stack is declared once and runs in
  the environments whose units name it.
- `environments`: per unit, keyed `<env>/<stack>` (`dev/self-hosted`, `prod/control`), its runtime (`docker-compose`, `docker-swarm`
  or `k3s`), the infra files it reads, the components it runs, its runbook and its secrets. A component absent from a unit's
  map does not run there.
- `secrets`: per unit, each member's `name`, `where` (unit-relative), `recipientPolicy` and
  `keyCustody`; names only, never a value.
- `data`: the stores that must be kept, the stateful components that are rebuilt instead, and the data sets copied from them,
  each a `seed-standard` or a `seed-backup` with its destinations (PROJECT-STACKS-13, PROJECT-STACKS-14; R426, R427).
- `tests`: the world slots of the integration and e2e runs, `{ integration: { workers: n }, e2e: { workers: n } }`, each `workers` an integer from 1 to 8 (absent is 1: one
  spec file at a time): how many spec files of the kind run at once, each on a data slot of its own, with the exclusive
  specs alone afterwards ([code/be/test.md](../code/be/test.md) BE-TEST-17; `HFS_STACKS_SHAPE`).
- `ci` and `services`: the names CI reads and the delivery services it calls (PROJECT-STACKS-7, PROJECT-STACKS-8), and `ci.runner`, where the
  managed workflows run ([cicd.md](cicd.md) "The runner").
- `branches`: the branch profile of each branch that lowers a polish gate, `dev` only ([lint.md](lint.md) PROJECT-LINT-2).
- remote application APIs the app consumes, each with its owner (PROJECT-STACKS-9).

A stack folder under `.starcistacks/<env>/` that is neither a declared unit nor a `.gitkeep` placeholder is a defect, and so
is a compose file no unit reaches.

## PROJECT-STACKS-3 Two kinds of unit, each with its runbook

Two kinds, by where the unit runs:

- **dev** (the units of the `dev` environment): every dependency runs in Docker Linux containers on the developer host, rendered
  from the unit's compose files; application processes may run natively against them. Non-secret
  configuration lives under `<env>/<stack>/runtime/{config,env}/`, its seed data in its seed level `<env>/<stack>/seeds/` (PROJECT-STACKS-12).
- **deployed** (the units of `staging` and `prod`): the app and its dependencies run on a Docker Swarm stack rendered from
  `<env>/<stack>/infra/swarm/`, or on k3s from `<env>/<stack>/infra/k3s/` ([production.md](production.md) "Deploy targets"). Images are immutable and pinned (BE-SERVICES-2 in [code/be/services.md](../code/be/services.md);
  base images in [stack/pins.yaml](../stack/pins.yaml) `images`), secrets are versioned external Swarm secrets, and
  every service declares healthcheck, placement and rollout (R266, R267, R294).

Beside the environments, `images/<name>/` holds the image folder of each service the app customises (PROJECT-STACKS-11) and of each job image of
`images.jobs`; the database and the object store run their pinned StarCi images directly and have none. `images/` is no environment and holds no custody.

Each unit has its own `README.md`, the runbook: the operations of PROJECT-STACKS-6 with the project's real
commands, the components it binds, its secret custody and its data custody (which volumes are authoritative, which are
rebuildable).

A single VPS is a one-manager swarm: it orchestrates but has no manager failover, so a lost manager means recovery or a
new cluster, and a replicated task never makes a single-host volume highly available. More nodes are a design of their
own (quorum, node roles, data placement), recorded in the runbook. Provisioning tools may create machines and DNS but
never own the runtime topology; creating or joining a swarm, DNS and key rotation are owner-run steps the runbook
names. A server of the owner's own fleet is managed by the harness, not by the app: `starci vps` bootstraps it, inits its swarm and
opens its doors, and `starci vps grant` hands the app a deploy user of its own, sealed into the `vps` member of PROJECT-STACKS-5
([harness/managed-vps.md](../harness/managed-vps.md)); the app never holds that server's root.

**Managed placement.** In `application-stacks.yaml`, `k3ses.<guest>` requests a VM with `vps` (the managed host's id),
`size: {vcpu, memoryGiB, diskGiB}` and optionally `terraform` (a directory under `terraform/`). Each guest has at least one
staging or production k3s unit. Every such unit selects its guest with `deploy.remote.host`, its own namespace on that guest with
`deploy.k3s.namespace`, and its Helm chart with `deploy.k3s.chart`. A pending cutover stays pending (PROJECT-STACKS-20).

The request belongs to `ci.github.repository` with explicit `ci.github.visibility`. A private repository can request runners
through `ci.runner` with `use: self-hosted` or `variable`, `vps`, a positive `count` and custom `labels` ([The runner](cicd.md#the-runner)).
An app using the shared remote builder pairs `ci.imageBuilder: remote` with `ci.buildkit.vps`. The declaration grants no access.
`app check`, `app release` and `app stack deploy` check these bindings when the app declares `k3ses`, `ci.buildkit`,
`ci.runner.vps` or `ci.runner.count` (`cli/src/core/infra/app-placement.ts`, `APP_PLACEMENT_INVALID`).

**Scheduled work.** Recurring queue triggers live in the dedicated worker app (`<project>/<worker>`) as BullMQ
`QueueSchedulerDefinition`s (BE-BACKGROUND-1, BE-QUEUES-3). Periodic batch and maintenance jobs (`migrate`, `bootstrap`,
`seed`, `queues prune`, `queues resume`, `data`) run as cluster-scheduled container jobs (`k8s Job` / `k8s CronJob`, or
a declared Swarm `replicated-job` component started by a declared `role: scheduler` component) invoking the ops `cli`
image (`<project>/cli`, built from `be/apps/cli`) (BE-JOBS-6, BE-CLI-1). Never a host crontab, systemd timer or
deploy-script loop (R250, R268). The command owns its completion, retry and overlap; a healthy scheduler container is no
proof that the job finished.

**Deploy and install scripts hold no database logic.** An installer shell script (a k3s or Swarm install, an upgrade, a rollback) only delegates (R250 `HFS_DEPLOY_NO_LOGIC`): a size check, a backup and a restore of the database are `starci app db size|dump|restore` run from the ops `cli` image (`<project>/cli`), not `psql`, `pg_dump` or `pg_dumpall` in the script. The exact invocations, flags, exit codes and result line are in [production.md](production.md) "An installer backs up, measures and restores through the cli image".

## PROJECT-STACKS-4 One declared ingress publishes, and only in the open it must

One declared ingress component per unit is the only thing that publishes a port (R266, R275); every other
service sits on internal networks. The checker keys on the component's role and its published ports, never on the
image, so any digest-pinned supported reverse proxy serves.

- dev: the ingress publishes on loopback only, `127.0.0.1:<port>:<port>`, never `0.0.0.0` and never a bare port.
- deployed (staging, prod): the ingress publishes 80 and 443 only, in ingress mode or in host mode. Ingress mode goes through the Swarm routing mesh,
  which rewrites the client source IP, so every client reaches the app as one address and a per-IP rate limit becomes one site-wide
  bucket; host mode keeps the real client IP for per-IP limits behind the single proxy hop. Host mode publishes on every node the
  ingress runs on, so a host-mode ingress is global mode or pinned by a placement constraint (`STACKS_PORT_PUBLISHED`); no other
  service publishes in host mode. DNS is an owner-run prerequisite with its receipt; the ingress obtains
  and persists its certificate, and exposes a route only after the upstream is ready.
- Web and api on different hosts: the web server forwards the browser's Cookie header to the api, and the
  skeleton's passport sets its refresh cookie host-only unless `AUTH_COOKIE_DOMAIN` is set. An environment whose
  web and api hosts differ gives the api `AUTH_COOKIE_DOMAIN` (the bare common parent domain, such as `example.com`) in
  its stack environment, its KEYS.md or a sealed key; no check judges it.
  The refresh cookie is named `refresh_token` unless the api sets the optional `AUTH_COOKIE_NAME` (an RFC 6265 token, at most 64
  characters; any other value stops the boot). Apps that share a parent cookie domain (two dev hosts under one domain) must each set a
  distinct `AUTH_COOKIE_NAME`: with one name, one app's sign-in overwrites the other's and its refresh cookie reaches the other api.
- An app routed by a shared ingress outside its own stack declares that ingress as external with its hosts; its own
  stack then renders no ingress and publishes no port, and its DNS and TLS stay declared (R275).
- **Hosts are declared once.** An environment's public hosts live in `.starcistacks/application-stacks.yaml`, never in the stack file.
  `ingress.kind` is `own` (the default: the stack's own Caddy or Traefik component, `ingress.component` and `ingress.hosts`) or
  `shared-edge`, a shared edge-traefik outside the stack: `ingress: { kind: shared-edge, network, certResolver, entrypoint?, routes: [{ host, service, port, paths?, pathPrefixes?, priority? }] }`.
  `starci app stack render` (and so deploy) renders each routed service's Traefik labels from `routes` (a router named `<stack>-<service>`, never a bare service name, since the edge is shared with other stacks; router rule `Host(...)`, the entrypoint
  (default `websecure`), `tls.certresolver`, the service port, `traefik.swarm.network` and `traefik.docker.network`) and attaches the service to the external edge `network`;
  a route with `paths` or `pathPrefixes` serves only those paths of its host (one host can split between a front end and an api; give the path route an explicit `priority`), and routes that share a port and a constraint form one router; a service that names no network of its own keeps the stack's default one. A shared-edge environment renders no ingress and publishes no port, and its
  DNS and TLS stay declared per host. A hostname written in the stack file's labels, or a rendered host that `routes` does not hold, is
  `STACKS_INGRESS_INVALID`, as is a malformed shared-edge block.
- The application origin the back end trusts (BE-AUTH-7 in [code/be/api-auth.md](../code/be/api-auth.md)) is the
  ingress origin of that environment; the app is opened there, never at a process port.

## PROJECT-STACKS-6 Every runbook declares the same operations

Every environment's runbook declares the same seven operations, one row each, with the project's command and its
acceptance gate. They are run by the owner, a `deliver` worker or CI; deploying a green release is routine and needs no one's yes
([contexts/harness/rules.md](../harness/rules.md) hard rule 5), and `deploy.prod` waits for green CI (`requireCi` in
[contexts/checks/quality.yaml](../checks/quality.yaml)).

**The dev kind is a verb set.** For a docker-compose environment the seven operations are `starci app stack prepare|doctor|up|status|logs|down|verify
--env <env>`, driven by the environment's `local` block of `application-stacks.yaml` (R372: ports, compose services, the environment's own database
role, dev-only custody to generate, setup and seed commands, native processes, readiness and verification probes). `prepare`, `up` and `down` are dry
runs until `--execute`; `doctor`, `status`, `logs` and `verify` are read-only. **`up` is the one command**: it checks the host table, opens the dev
custody, runs the setup (install, codegen), starts the compose services under the heavy-command governor (the app's dev compose runs its database, Mailpit, the `mail` sink the sign-in mails reach on loopback, its web UI an origin, and
MinIO, the `storage` object store on the pinned StarCi MinIO whose root credentials are the dev `storage` member's keys and whose console is an origin; once it is healthy the one-shot `storage-init` mirrors the repo-owned `statics/` into its bucket, [statics.md](statics.md) PROJECT-STATICS-2) with `docker compose up --build` (a custom service image whose build input changed rebuilds, cached otherwise) and waits for their health, gives the
environment its own database role and the app role its own password, migrates with a receipt, then (after the `always` seed commands below) starts and waits for each service declared `after: migrate` (one that reads an object the migrations create, as a Debezium server reads the publication they create; it cannot become ready on an empty database, so an emptied or new database comes up in the same one run, and it starts before the seed levels so it sees their rows; never the database service), applies the seed levels with their receipts (PROJECT-STACKS-12), runs the declared seed commands once per set of volumes (a receipt holds the volumes' names and creation times, so a wiped stack seeds again; a command declared `mode: always`, a migration runner idempotent by its own ledger such as TypeORM's, runs on every up, so a new migration reaches an existing stack, and runs right after `db migrate`, before the seed levels and the loader of the pinned seed-standards, whose doors write into the tables it creates), starts the native
processes, waits for readiness and prints the origins. An agent never runs Docker by hand ([harness/rules.md](../harness/rules.md) hard rule 8);
**A native process runs built, not watched.** A process may declare `serve: {build: {argv, cwd?}, argv, cwd?}`: `up` and `restart`
run its `build` (the governor's build class, with the process's non-secret env and no custody file) and then its `serve.argv`, the built
artifact (`next start`, `node dist/...`), so code merged on dev is never hot-reloaded half written. The process's own `argv` (`next dev`,
`ts-node-dev`) runs only with `--watch`, the explicit opt-in for live coding; a process without `serve` runs its `argv` either way, so a
dev environment that should run built declares `serve` on each process (a Next web: `next build` then `next start` for the web, `npm run build:be`
then `node dist/...` for the api and its doors). The build and the start get `STARCI_SERVE_SLOT` (`a` or `b`, recorded per process): each
build goes into the slot the running copy does not use, and a build that would overwrite the running output reads it to build elsewhere (a
Next web: `distDir: .next/serve-${STARCI_SERVE_SLOT}`, since `next build` empties its `distDir`). `starci app stack restart --env <env>
--process <name>[,<name>] [--watch] --execute` builds those processes first while the running copies keep serving (a failed build ends
nothing; one build per command and folder in a restart), then starts them: a web behind its edge starts beside the running copy on a new
backend port and the old copy ends only once the edge serves the new one (one that never passes is ended, the edge is pointed back and the
restart fails, the old copy still serving), any other process is ended (only the one this environment started) just before its start. It
waits for their health probe on the loopback and, when the dev tunnel routes their port, over the tunnel hostname; the compose services,
volumes, custody files and tunnel stay up. After pulling dev by hand, `starci app stack restart --env dev --process api,web --execute`
(plus any other process the pull changed) rebuilds and swaps them. `STACK_LOCAL_NOT_UP` refuses an environment with no running
process. `starci dev sync` runs it ([cicd.md](cicd.md) "Dev and prod").

**The edge of a dev web.** A front-end process (its `cwd` under `fe/`) whose port a dev tunnel route publishes runs behind an edge
(owner: `@starci/hfs` `stack/local-edge.mts`, `stack/edge-server.mts`): a small proxy that holds the declared port while the process
listens on a free backend port (`${port.<name>}` in its argv and env is that port). The edge forwards to a backend only once its page
probe passed: the health path answers 200 with HTML linking at least one stylesheet, every stylesheet answers 200, and in an app on
Grammar one of them holds `.starci-core-icon`. Before that, and whenever the backend stops answering, every request gets a 503 page
"<app> đang cập nhật, tải lại sau vài giây" (the app's name from its page title) that reloads itself every 5 seconds, never a
half-built page. A restart points the edge at the new backend and the edge keeps forwarding to the backend it serves until the new one
passed, so a rebuild never shows the updating page; the edge itself outlives restarts and `dev sync` (it is no recorded
process and runs a copy of its script from the state folder, so no install touches it), `up` brings it back when it alone is gone, and
`down` ends it. Before any process starts, `up` and `restart` end every earlier tree of the same command from the same checkout by
its root process (a process that runs from `<checkout>/node_modules/` or the process's own folder with every literal argument of its
argv, climbed through the shims above it that carry them): a tree another state base recorded, or whose record was lost, never runs
beside the new one. Another checkout's tree (a lane worktree) and a process of another folder of the checkout (the gallery) are not it.
the runbook of a docker-compose environment names `starci app stack up --env <env>` and carries no docker command (held by review; Docker is run by the harness verb, never by hand). `down` ends the processes
and stops the compose project, never a volume, image or another project. A vps environment keeps the Swarm verbs below; `up`, `down`, `doctor` and
`logs` refuse it.

| operation | does | safety rule |
|---|---|---|
| `prepare` | checks tools, host capacity and the decryption identity, materializes secrets into host-local custody, builds or pulls the exact images, runs the project's setup commands | refuses on missing ciphertext, identity or image; never generates a replacement secret; creates or joins no swarm by itself |
| `doctor` | read-only inspection: render the compose or stack config, envelopes present, identity custody, image identities, free loopback ports, existing volumes, swarm state | changes nothing; never prints a value |
| `up` | starts the environment and waits for health | only after `prepare` passes; on vps, only for an approved immutable release, after a verified backup and a migration with a durable receipt |
| `status` | desired against running, migration receipt, dependency-backed readiness | container presence is not status; a returned deploy command is not success |
| `logs` | one named service, bounded in time and lines | redacted; never dumps environment or credentials |
| `down` | stops the environment | never `--volumes`; named volumes and ciphertext survive; on vps refused without a data-retention and drain decision, and never targets another stack |
| `verify` | after a real start: liveness, an authenticated journey through the ingress, private endpoints denied, restart, restore | a static render or a passing check is not verification |

**Start order.** A component starts in one observable sequence: materialize custody, parse and validate its
configuration (BE-CONFIG-1, BE-CONFIG-2), migrate under authority with a receipt (BE-PERSISTENCE-2), start listeners
and workers, open readiness (BE-AUTH-8), then verify a named journey. Readiness never stands in for the migration
receipt or the journey.

**Releases.** A vps release is immutable: the rendered stack, the source digest, the image digests per architecture,
the non-secret configuration digest, the versioned secret names, the migration and backup plans and the previous
accepted release, under a release tag equal to the package version (R267, R271). Images are built and proved before the
deploy step, which never builds. Convergence is observed (desired against running replicas, no failing or restarting
task, then the journey), and the release pointer moves only after it. Rollback restores a service specification, never
data: a schema change or a removed secret is not undone by it, and a data restore is a separate decision with its loss
window.

**Backup and reset.** Authoritative data (databases, identity, object stores) is backed up encrypted, hashed and
outside the host failure domain before `up` on vps; a named volume on the same host and a swarm-state archive are not
database backups, and a recovery claim needs an isolated restore. A backup writes its archive outside the app and every
worktree, encrypted to the root `.sops.yaml` recipients with no plaintext left behind, plus a receipt (target, time,
archive hash, byte count, row counts). A database reset refuses without a receipt of a full backup of the same target,
younger than the manifest's maximum age, and without an explicit keep-or-drop choice for identity and stored files; it
is a dry run until it is armed explicitly.

## PROJECT-STACKS-8 Quality services are declared and required

The manifest's `services` block names the delivery, quality and platform services the code and CI use (a static
analysis server, coverage upload, the dependency bot, the dependency audit, a registry, error tracking, analytics),
each with its provider, its mode (`local`, `hosted` or `disabled` with a reason), its host, its auth and its
credentials as custody references, never values; a service the CI calls is declared, and a disabled one is never
called. Static analysis and coverage are required: a missing token, an unreachable host or a rejected upload is a red
job, never a skip, and the analysis row passes only on the server's quality gate for that analysis, never on the
scanner's exit code. A shared analysis server the host runs for every project is declared host-owned, and a project
never copies its Compose files. The app's CI follows the one CI standard, delivered only by the managed templates (R299, R301);
its thresholds are `sonar-new-code` in [contexts/checks/quality.yaml](../checks/quality.yaml).

The connection profile lives in this product's manifest: provider, mode, project keys and public local/hosted URLs.
A private URL is `host.fromCredential`, referencing a sealed URL key; username and password each have a credential
reference with their actual `key` and `custody: { repository, path }`. The path names the actual
`.starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml` member, sealed to that environment's recipients; no plaintext
twin is declared. Required product Sonar analysis uses exactly `sonar.enc.yaml` in that environment's secrets folder;
an absent member or a reference to another basename fails. Local and cloud connections use the same profile shape. Operator/admin login credentials occupy a
separate authority member from the project's analysis token. A scanner and its CI copy select the analysis credential
only; stored username/password metadata grants no scanner, CI or provisioning authority. A private endpoint's CI copy
has its own `ci.secrets` credential link selected by `ci.hostVar`; the managed workflow reads that selector from secrets,
while a public endpoint selector reads variables. A missing endpoint fails before the scanner starts.

A project credential's `project` references its `projects[].key`; the credential `id` is just its reference name, with
no relationship to provider project-key syntax. Execution selects the project entry by the actual consumer repository,
then follows the explicit credential and exact member/key. A host-owned server supplies public endpoint settings,
never a fallback analysis or administrator identity. The native local release opens the selected product token in
memory and gives it to its scanner child alone; an explicit CI job token remains its execution copy. Quality jobs need
no age identity. Missing custody fails without creating a project, replacing history or rotating a credential.

**Status badges.** The app's README carries one managed badge block, rendered by @starci/hfs from the manifest and
checked for drift by it: CI, coverage, analysis and dependency-bot badges, each linking a live public service only,
never a local, loopback or private host. A private repository's coverage and analysis badges need a read-only badge
token, which is public configuration in the manifest, never a CI secret; that a badge service is live is checked by
hand.

## PROJECT-STACKS-9 A remote application API is consumed, not administered

An application the app calls that runs elsewhere (on a cluster or another host) is an application API to its caller,
whatever runs it. Three contracts stay apart, each with its own adapter, permissions and proof:

- **consumption**: the caller's protocol, authentication, authorization, result mapping, deadline and recovery
  (BE-INFRA-3);
- **deployment**: its owner builds and rolls out the workload, its dependencies and migrations in its own target;
- **cluster administration**: its owner runs nodes, scheduling, network, storage and cluster access.

Calling the API grants neither of the other two. The caller's manifest names the API's owner, failure domain, its
separately kept deployment declaration, the accepted contract, an endpoint reachable from the caller's network (a
cluster-internal address is not), the credential's custody reference, the deadline and the readiness check. One
component has one placement: a local copy is never started to satisfy an inventory, and a local forward is a declared
development connection, not proof the API runs locally. Verification runs from the real caller against the intended
API version; an open port or a running pod proves nothing, and an unreachable target is reported, never replaced by a
mock and called verified.

## PROJECT-STACKS-10 Local runs

Rules learned from running apps on developer hosts; each holds in every app.

- **Through the ingress.** The person and the `audit` worker open the app at the dev ingress origin
  (PROJECT-STACKS-4); a dev environment whose app processes run natively declares no compose ingress, and the origin `up` prints (the web
  process on its loopback port) is that origin.
- **Bind Next to `localhost`.** A Next dev server started with `-H 127.0.0.1` normalizes its own host to `localhost`
  and loops on locale redirects. The dev server binds `localhost` (its default); the 127.0.0.1 address belongs to
  the ingress in front of it.
- **Caches outside the tree, where the host allows.** Tool caches live outside the repository (slot `app.tool-cache`
  names the location). A Windows host may refuse the SWC cache under AppData; the dev runbook then names a writable
  cache directory outside the repository rather than letting the cache fall back into the checkout.
- **A clean checkout runs its setup.** Generated code is never committed (SHARED-SCRIPTS-2), so `prepare` and `up` run the
  project's setup commands (`local.setup`: the install, then codegen), the same ones a task contract carries in `context.setup`
  ([README.md](README.md) "Life cycle of a piece of work").
- **A new machine.** `starci app stack doctor --env dev` prints one row per prerequisite, read-only: Node at the version of `.nvmrc` or
  `engines.node`, npm, git, Docker running Linux containers with Compose v2, WSL2 on Windows, sops and age when sealed dev members exist, free
  disk and memory against `local.resources`, and every declared port free (a holder is named). Each missing row carries the exact owner-run step
  for the OS (winget, brew or apt). The harness installs no host tool: installing software and Docker Desktop is the owner's action (hard rule 5),
  and an agent runs no Docker or package manager by hand (hard rule 8), so the doctor prints the commands and `up` refuses a machine that fails
  the table before any effect. On a fresh clone `up --execute` then needs nothing but the identity: the owner obtains the age identity of the
  environment into the harness .config/secret.env, or, when the app has no dev values yet, arms `secret init --env dev --execute` once.
- **One base port per app: every dev host port, native or compose, derives from it.** The host ports of every app's dev environment derive
  from one project base port, `environments.<env>/<stack>.local.basePort`, so two apps run side by side on one machine (R389). The app owns `basePort`
  to `basePort + 99`: the native processes (a process with a `port`; its role is its name) below base + 80, the compose services (a port of
  `local.ports` no native process holds; its role is the port's name) from base + 80, by the role table:

  | role | process or port names | port |
  |---|---|---|
  | primary front end (the first process of the role) | `web`, `app`, `console`, `fe`, `frontend` | base |
  | api (the first) | `api`, `core`, `be`, `backend` | base + 1 |
  | AI gateway (the first; the api port + 1 of the ai-router convention) | `gateway`, `ai-gateway`, `ai-router` | base + 2 |
  | every other native process (mcp, landing, a further Next app, a worker with a port) | any other name, and a second process of a role above | base + 3 to base + 79; base + 2 to base + 79 when no gateway runs |
  | database (compose) | the port `local.database` names | base + 90 |
  | mail sink SMTP, mail sink web UI (compose) | `mail`, `mailui` | base + 91, base + 92 |
  | object store S3 API, object store console (compose) | `storage`, `storage-console` | base + 93, base + 94 |
  | every other compose service (a cache, a vector store, an identity server, an ingress) | any other port name | a free port of base + 80 to base + 99 |

  A role no process or service plays leaves its slot empty, and base and base + 1 stay reserved for the front end and the api either way; base + 2
  is reserved for the gateway only while a gateway runs, so an app without one (front end, api, landing) puts its landing at base + 2.
  The range 3900 to 3999 is reserved for the shared UI-lane `next dev` preview, which runs outside any app's stack: no app's `basePort` range may overlap it,
  and port 9000 belongs to the host's shared analysis server, which no app's dev environment takes.
  The screenshot gallery ([gallery.md](gallery.md) PROJECT-GALLERY-1) is a native process on base + 50, started by `stack up` next to the others.
  A compose file of an environment with a base publishes every host port from `local.ports`, `127.0.0.1:${STACK_PORT_<NAME>}:<container port>`,
  never a literal port, which the base cannot move. A native process off the table, a compose port of a role off
  its slot and a literal host port in a compose file are `STACKS_LOCAL_CONFIG_INVALID` (an error); the slot of another compose
  service is not judged yet. An app with native processes on ports and no `basePort` gets `STACKS_BASE_PORT_UNDECLARED`, a warning
  that asks it to declare one.
  **Each project owns its own hundred.** No two projects of one machine share a port of `base` to `base + 99`: one project takes 3000,
  the next 3100, a third 3200, and so on (the numbers are examples; the hundred is the project's, whatever it is). The projects of the
  machine are the registered ones: the `ledgers` of every machine registry the CLI sees (its state base's `machine.sqlite` and, unless
  `STARCI_LOCAL_ROOT` pins one store, the harness home's `.runtime/machine.sqlite`, since an app's installed CLI keeps a state base of its
  own), each read from its registered checkout and every worktree of it (lanes included) for the environment of the same name; a project
  that declares no `basePort` holds the ports its `local.ports` declares. `starci app stack doctor --env <env>` prints the `base port` row
  (the role table) and a `port range` row that names every project it compared with its base (or its ports), the registries it read and
  every checkout it could not read, and fails, with the next free base, when this app's hundred overlaps another project's, or the reserved
  range (a `port range reserved` row). `starci app scaffold` checks the same projects: without `--base-port` it takes the name's base, or the
  next free hundred of 3000 to 4900 when another project holds it, and says which; `--base-port <n>` that overlaps another project is
  refused `HFS_SCAFFOLD_BASE_PORT_TAKEN` with the next free base. `starci app stack up --env <env>` (dry run and `--execute`) refuses an
  overlap before it starts anything, `STACK_LOCAL_BASE_PORT_TAKEN`, naming the other project and the next free base. `starci app check
  --env local` reports it as `STACK_BASE_PORT_OVERLAP`, a warning, report-only: the overlap is a relation of two checkouts of one machine
  that either may resolve, CI has no machine registry to compare (`--env prod` never asks), and `stack up`, the command that would collide,
  is where it blocks. The authority is `scripts/hfs/stack-base-port.mjs` (the table) and
  `stack/local-peers.mjs` (the projects) of `@starci/hfs`.
- **A green check judges the running stack too.** `starci app check --env local` (the default, the fix-loop run; `--env prod` never asks, since CI has no dev stack) reads
  the live dev environment after the tree checks, for each docker-compose environment that declares a `local.database`, with two read-only checks that are never cached
  and say nothing when the stack is not up (one line says why):
  - `pending-migrations` (`STACK_PENDING_MIGRATIONS`, error, R393) compares the migration files of the repository (`db/migrations`, or the `database.migrationsDir` of
    `.starcistacks/application-stacks.yaml`) with the history the database recorded (`supabase_migrations.schema_migrations`), through the plan `starci app db migrate` would run, reaching
    the database by `docker exec` in its container with the credentials it holds (no custody is opened). Every unapplied file is named, with the command that applies them,
    `starci app stack up --env <env> --execute`. A file that exists in the repository but not in the database passes every static check and fails at run time.
  - `dead-letter-repeat` (`STACK_DEAD_LETTER_REPEAT`, error, R394) reads the last 24 hours of the environment's API log (`state/stack/<project>/<env>/<stack>/logs/api.log` under the state base;
    the last 64 MB of it) and fails on every queue or job that has more than one `queue.delivery.dead-lettered` or `event-bus.delivery.dead` line, naming the queue, the job and the last
    error message. A job that dead-letters again and again is a defect no retry fixes (BE-RESILIENCE-2).
  A database that cannot be read is a warning of the same code, never silence. The authority is `stack/local-live-checks.mjs` of `@starci/hfs`.
- **One database per environment.** A dev database is a container of its own compose project, so its roles are this environment's alone: the
  migrations run as the environment's own owner role, the app role the migrations create gets a password of this environment, and neither is a
  role of another environment or server. The client tools of `db migrate` run inside that container (`STARCI_DB_CONTAINER`), so the host needs no
  PostgreSQL client.
- **The databases a unit holds, and each process its own.** A unit's database component holds the hfs.json databases its `local.database.holds`
  lists (absent: every declared one). `stack up` sets up the four roles, the shared objects and the extensions of those databases only, adopts and
  migrates only those, and `starci app db migrate --env <env>` without `--database` migrates those; a database another unit's component holds is
  refused (`STACK_LOCAL_DB_ROLES`), so a unit on plain `postgres:17-alpine` never meets the pgvector a database it does not hold declares. A process
  connects to one held database by `local.processes[].database: {name, urlEnv}`: it gets that database's own app-role URL under `urlEnv`
  (`<urlEnv>_FILE`, or the variable with `database.urlAs: env`) and not the unit's `database.urlEnv`, which stays the URL of the runs that bind none
  (setup, seed commands, a process without a binding). R372 refuses a `holds` or binding name hfs.json `databases` does not declare and a binding to a
  database the unit does not hold. For example, a `dev/control` unit whose one plain postgres holds `licensing` and `launch`, never `core`:

  ```yaml
  dev/control:
    local:
      database:
        service: control-db
        port: control-db
        urlEnv: LICENSING_DB_URL
        holds: [licensing, launch]
        password: {member: control-db, key: DB_OWNER_PASSWORD}
        adminPassword: {member: control-db, key: POSTGRES_PASSWORD}
      processes:
        - {name: license, argv: [...], database: {name: licensing, urlEnv: LICENSING_DB_URL}}
        - {name: launch-api, argv: [...], database: {name: launch, urlEnv: LAUNCH_DB_URL}}
        - {name: control-worker, argv: [...], database: {name: launch, urlEnv: LAUNCH_DB_URL}}
  ```

## PROJECT-STACKS-11 A customised service is an image the app builds, the same in every environment

A service the app customises (wrapper scripts, plugins, configuration code) is built from the app's own image folder
`.starcistacks/images/<name>/` whose Dockerfile starts every `FROM` at a digest-pinned base; when the harness owns a StarCi
image for that service ([images/README.md](../../images/README.md), `images/sources.json`) the final stage is `FROM` that
image and the app only adds its own files (held by review). No stack or compose file bind-mounts code, plugins or scripts into a service container. The line: allowed are a named
volume, a secret or config grant, a bind under the data root (`${data}` or `STACK_DATA_DIR`), the Docker socket read-only and a
read-only plain data file (json, yaml, toml, conf, ini, properties, txt, pem, crt, csv); every other bind is refused. Dev and
production run the same image of the service: a compose service builds from `images/<name>` and a stack service names the
project's own or a variable image reference, never a literal upstream image beside the folder.

Why: code mounted at run time is a second, unreviewed build whose bytes the image digest does not name, and a service that
differs between dev and production proves nothing about production.

Enforced by: R374 (`stacks-service-images`: `STACKS_CODE_BIND_MOUNT`, `STACKS_IMAGE_BASE_UNPINNED`,
`STACKS_IMAGE_ENV_DIVERGES`); the fork base of a service the harness owns an image for is held by review.

## PROJECT-STACKS-15 An object store a dev environment runs has a public route; links are built on it, never on the loopback

A dev environment runs an S3 object store (MinIO) so an app can keep files and images. A link to one of its objects is followed by a browser, by a
provider that fetches an image (a channel that downloads the picture it is sent) and by a person on another machine, so it must not name the machine
it was written on. Like every public host (PROJECT-STACKS-4 "Hosts are declared once"), its host is declared once, here under `local.tunnel` for dev and under `ingress.routes` for a shared edge, and no stack or config file repeats it. The rule has four parts; each project that runs an object store in a dev environment that publishes anything follows all four.

- **One route, the S3 port only.** The store is declared in `environments.<env>/<stack>.local.services[]` with `kind: object-store` (its `port` is its S3
  API port; an optional `console` names its admin console port) or is the `component` of a `data.stores[]` of kind `storage`. The dev tunnel that
  already publishes the app (the locally managed named tunnel of the machine, PROJECT-STACKS-10 "Through the ingress") gets one more public host,
  declared once under `local.tunnel`: `{name: <tunnel>, routes: [{name, host, port}]}` where `port` names a declared port. The route to the store
  names its S3 port; no route reaches the admin console, and the console stays on the loopback.
  One more route role: a route named `gallery` with `port: gallery` publishes the screenshot gallery (PROJECT-GALLERY-1 item 4); its port is the derived
  base + 50, never a `local.ports` entry, and it needs `local.basePort`. The managed templates render its host into `server.allowedHosts` of the managed
  `gallery/vite.config.js`, which binds `127.0.0.1`, the address every route's ingress rule reaches; the other routes name declared ports.
- **Two values, never one.** The app receives the internal endpoint for its own writes (`STORAGE_ENDPOINT`, the loopback address, reached from the
  process) and the public base its links are built on (`STORAGE_PUBLIC_URL`, `https://` plus the host of the store's route). The base is the
  `publicEndpoint` option of `@starci/object-storage`: presigned requests are signed for it and `publicUrl` is read from it. Every process that
  sets `STORAGE_ENDPOINT` sets `STORAGE_PUBLIC_URL`.
- **Stored data holds no host.** A file or image reference in a table, a seed, a catalogue or an event is a bucket and a key. The link is built at
  read time from the public base: presigned and expiring for a private bucket, `publicUrl(bucket, key)` only for a bucket the app declares public
  (the picture bucket of its bootstrap). A link that contains `127.0.0.1`, `localhost`, a container name or the S3 port of the machine is a defect
  wherever it is found: in a response, a stored value, a log line meant for a person or a message sent to a provider.
- **The route is made from the declaration.** `starci app stack up --env <env> --execute` adds the declared hosts to the ingress file of the tunnel
  (`~/.cloudflared/<tunnel>.yml`, edited as text: a missing host is inserted before the catch-all rule, nothing else changes, a host already routed
  elsewhere is `STACK_LOCAL_TUNNEL_CONFLICT`) and makes each DNS record with `cloudflared --config <ingress file> tunnel route dns --overwrite-dns <tunnel id> <host>`
  over the machine's `cert.pem`, naming the tunnel's own ingress file and the id its `tunnel:` holds: without `--config` cloudflared reads the
  home's default `config.yml`, whose tunnel wins, and the record lands on another tunnel of the machine. An ingress file with no `tunnel:` is
  `STACK_LOCAL_TUNNEL_CONFIG`, and a record cloudflared reports routed to another tunnel id is `STACK_LOCAL_TUNNEL_DNS` (`STACK_LOCAL_TUNNEL_CERT`
  when the certificate is absent); no dashboard step. The connector of the tunnel
  reads its ingress file when it starts, so `up` says when it must be restarted. `stack up` prints each public origin and reads
  `https://<host>/minio/health/live` once (a wait, never a failure: DNS may need a moment); `stack verify` fails when that read is not 200;
  `stack doctor` has a row for `cloudflared`, the certificate and the ingress file. A dry run prints the plan lines.

```yaml
environments:
  dev:
    runtime: docker-compose
    local:
      ports: {api: 4301, storage: 4393, storage-console: 4394}
      services:
        - {name: storage, wait: tcp, port: storage, kind: object-store, console: storage-console}
      tunnel:
        name: shop-dev
        routes:
          - {name: storage, host: shop-local-files.example.org, port: storage}
      processes:
        - name: api
          argv: [node, dist/main.js]
          port: api
          env:
            STORAGE_ENDPOINT: "http://127.0.0.1:${port.storage}"
            STORAGE_PUBLIC_URL: "https://shop-local-files.example.org"
```

An environment that publishes nothing (no `tunnel`, no process holding a public `https` origin) keeps its loopback links: the convention starts with the first
public origin, because until then nothing outside the machine follows a link. Production is not judged here: its `STORAGE_ENDPOINT` is already a public
host (PROJECT-STACKS-4). The repo-owned statics (`statics/`, [statics.md](statics.md)) are the other public thing in the store: the statics provisioning (`storage-init`, or the app's `static-assets` job) makes the `statics` prefix of the bucket, and nothing else of it, publicly readable (`mc anonymous set download <bucket>/<prefix>`), so a published object needs no presigned link and the rest of the bucket stays private. The front end reads their base from `NEXT_PUBLIC_STATICS_URL` (the gallery `VITE_STATICS_URL`), `<public storage origin>/<bucket>/<prefix>`; with `local.tunnel` declared a process that sets it names an `https://` route host of the store. The sandbox sample images a provider catalogue ships (a placeholder host in a seed) are stored as bucket and key like any
file and served through the same public base; a project that wants a provider to fetch them seeds the files into the bucket.

Enforced by: R428 (`stacks-storage-public`: `STORAGE_PUBLIC_ROUTE_CONSOLE`, no tunnel route reaches the admin console), R440 for the store itself ([statics.md](statics.md)), the shape of
`local.tunnel` and the service fields by R372 (`STACKS_LOCAL_CONFIG_INVALID`), the verbs by `packages/hfs/src/stacks-storage-public.spec.mts`; the route to the S3 port, the two
values (`STORAGE_ENDPOINT`, `STORAGE_PUBLIC_URL`), the stored value and the read-time link are held by review and by the app's own specs (no rule reads code for a host).

## Read with

[production.md](production.md), [data.md](data.md), [secrets.md](secrets.md), [statics.md](statics.md); slots `app.starcistacks` and `app.plaintext-env` in
[hfs/slots.yaml](../hfs/slots.yaml); R06, R10, R250 to R253, R266 to R268, R271, R275 to R277, R294, R296 to R299,
R301, R372 to R375, R400, R426 to R428, R438 to R440, R450 in [hfs/rules.yaml](../hfs/rules.yaml).

## PROJECT-STACKS-16 A stack command whose output is withheld still names why it failed

A command the harness runs holds secrets (the seed step opens sealed members for it, a post-deploy task runs where the decrypted
environment is), so its output is never relayed whole. A failure that printed only "its output is withheld" costs the cause: a dev
stack that refused to boot for forty minutes while the one line that said why (a Nest wiring error) sat in the withheld output.

A failed seed command, seed door or post-deploy task prints an **error-only, redacted tail** under its failure line, built by
`runtime/scripts/lib/error-tail.mts`:

- only lines that read as an error survive: an `Error` or `...Exception` line, a stack frame, Nest's "can't resolve dependencies"
  message and its potential solutions, `ERR_*` and `ECONN*` codes; at most 14, from the first;
- every value of the opened secret set is masked first, raw, percent-encoded and JSON-escaped (a seed command: every value of every
  member it opened), then the shared redaction blanks credential URLs, tokens and secret-named pairs;
- an environment dump (`NAME=value`) and every line that is not an error are never printed; a command whose output has no error line prints nothing more.

Known gap: a post-deploy task runs in a container whose secret values the harness never opened, so its tail is filtered by the shared redaction
alone, not by a value list.

Why: the harness holds the secret set at the point of failure, so it can say why a command failed without ever printing a value; the
alternative, relaying the whole output, leaks, and relaying none sends every operator to the container.

Enforced by: `STACK_SEED_COMMAND` and `STACK_SEED_DOOR_REFUSED` carry the tail; held by `packages/hfs/src/stack-seeds.spec.mts` and `hfs-boot-entry.spec.mts`.

## PROJECT-STACKS-17 Monitoring is the server's, opted into per environment

A Swarm environment that wants metrics, logs, probes, traces or profiles declares `environments.<env>/<stack>.monitoring`. It never runs its own
Prometheus or Grafana: the server's one shared monitoring stack (`starci vps monitor up`, its components toggled in
`infra/vps/monitor/components.yaml`) scrapes and keeps what the block names. An environment without the block renders byte for byte as before.
The block's fields, the labels and sidecars the render adds, the doors and secrets, and why Consul is not part of it are in
[monitoring.md](monitoring.md) (held by `HFS_STACKS_SHAPE` and the render's `STACKS_DEPLOY_CONFIG_INVALID`).

## PROJECT-STACKS-21 Shared services are the server's, opted into per environment

A Swarm environment that calls a service the server shares (the embeddings server first) declares `environments.<env>/<stack>.services`. It never
runs its own copy: the server's one stack of that service (`starci vps service up <id> --service <name>`, infra/vps/services/<name>/) serves
every opted-in environment, and the render joins each consumer to the service's network, sets its URL and grants the sealed key the service's
gate checks. An environment without the block renders byte for byte as before. A grant source declared `required: false`, and an opt-in not
marked required, renders without its key while the member is not sealed yet (`STACKS_SEALED_MEMBER_PENDING`, report only), so the declaration
can land before the owner seals the key. The block, the catalog, the key's custody and the capacity check are in
[shared-services.md](shared-services.md) (held by `HFS_STACKS_SHAPE` and the render's `STACKS_DEPLOY_CONFIG_INVALID`).

## PROJECT-STACKS-22 One web image per sha; its public config is read at runtime

A front end is built once per commit,
and the same digest goes from `staging/<stack>` to `prod/<stack>` ([cicd.md](cicd.md) "Promotion"); only its unit differs. Next.js inlines every `process.env.NEXT_PUBLIC_*` read at
build time, so a public URL passed as a build argument ties the image to the environment it was built for. An image entry opts out of that
with `runtimePublicEnv: true`:

```yaml
environments:
  prod/app:
    deploy:
      images:
        web:
          app: web
          runtimePublicEnv: true          # NEXT_PUBLIC_* below reach the service at runtime, not the build
          buildArgs:
            values: {NEXT_PUBLIC_API_URL: "https://api.example.com"}
            sealed: {member: web, keys: [NEXT_PUBLIC_MAPS_KEY]}
```

- **Build.** The NEXT_PUBLIC_* keys of `buildArgs` (literal and sealed) are left out of the build: `starci app stack build-args` prints the
  other keys only, `stack build` passes the same, and images.yml (rendered by sync) builds the image in the public `image` job with no build
  values, no GitHub Environment and no secret when nothing else is left. The image is pushed under `sha-<sha>` on every pushed run, not only
  on a release.
- **Deploy.** The render (`stack render` / `stack deploy`) sets those keys as the service's environment, the sealed ones opened from their
  member like any setting; `deploy.environment.<service>` wins over them for a key both name, and a changed value changes the release's
  `configDigest`. The keys stay declared under `buildArgs`, so R300 (`FE_PUBLIC_BUILD_ARG_MISSING`) still reads them.
- **App.** The server renders an allowlist of `NEXT_PUBLIC_*` keys into `window.__ENV` and the client reads them through one module,
  `createPublicEnv` of `@starci/next-data` ([its README](../../packages/next-data/README.md)); the root layout renders per request, so the
  script carries the runtime environment, not the build's. Only public keys: the allowlist refuses any name that is not `NEXT_PUBLIC_*`, and
  a secret stays a grant (PROJECT-STACKS-5).
- Without the declaration nothing changes: the values are build arguments of the release environment, as before. Apps adopt it in their own
  lanes, each moving its `process.env.NEXT_PUBLIC_*` reads to `publicEnv(key)` first.

## PROJECT-STACKS-20 A unit pending its cutover: reported, never deployed

An app that moves to its next shape lands the new code on its branch before each unit is cut over: dev runs the new shape, while staging
and prod still run the previous release and wait for the owner. Those units lack the sealed members of the new shape (the owner
creates them in the cutover) and keep the old ones for rollback, so a check of the new code against them is red for a reason no code change can
fix. The unit declares that state, once, under its own entry:

```yaml
environments:
  prod/app:
    status: supported
    runtime: docker-swarm
    cutover:
      state: pending                    # the only state; a cut-over environment carries no cutover block
      reason: Waits for the owner to seal the members of the new shape and move the data.
      until: 2026-12-15                 # YYYY-MM-DD (UTC), required; the declaration holds through that day
      keep: [identity-provider, db/IDENTITY_DB_PASSWORD]   # old sealed members kept for rollback: <member> or <member>/<KEY>
```

`reason` and `until` are required, `keep` is optional; anything else is `HFS_CUTOVER_DECLARATION_INVALID` (the schema is `HFS_STACKS_SHAPE`), and an
unsound declaration tolerates nothing.

- **The check reports, for that environment alone.** `starci app check` (in `--env local` and `--env prod` alike) reports, instead of blocking, the
  findings of the codes `modules/core/failure-codes.yaml` marks `cutoverTolerant` whose environment is the pending one: a finding's environment is
  its `.starcistacks/<env>/<stack>/` folder, or the one `environments.<env>/<stack>.` its message names on the declaration file. `cutoverTolerant: true` codes are
  the not-yet-cut-over shape: a declared sealed member or key not sealed yet (`STACKS_SEALED_MEMBER_MISSING`) and the rendered stack of the old shape
  (`STACKS_BACKING_UNDECLARED_STORE`, `STACK_STORAGE_MISSING`, `STACKS_IMAGE_ENV_DIVERGES`). A `cutoverTolerant: kept` code
  (`ENV_SEALED_UNREAD`) is reported only for a member, or one key of a member, that `keep` names. Every other finding, of every environment, still
  blocks. The tolerated findings are listed `CUTOVER PENDING (<env>), REPORT ONLY`, and a section beside the gates off by declaration names each
  pending environment with its reason, its until, what it keeps and the codes it tolerated, so the state is never silent.
- **It expires.** A past `until` is the blocking `HFS_CUTOVER_EXPIRED`, and an expired declaration tolerates nothing. The declaration is judged on
  every run that selects hfs, outside the cache, since it reads the clock.
- **Nothing deploys to it.** While the block is present (sound, expired or not), `stack deploy` in every form (the image form, `--ci-run` from the
  managed `stack-deploy.yml`, the one-command `--urgent`, `--adopt`) and `stack prepare --execute` refuse the environment with `STACK_CUTOVER_PENDING`
  before any action reads the server, so nothing half-migrated reaches it. `stack rollback`, which redeploys a release the environment already
  accepted, and the read-only verbs stay open.
- **A release goes on without it.** The plan job of `ci.yml` runs `starci app stack cutover` on every release tag. It judges the declarations of the
  checked-out release against today's date, at run time and not at the sync, because a declaration can expire or be removed between the sync and the tag.
  A unit under a sound, unexpired declaration is not contacted: its `preflight-<env>-<stack>` and `deploy-<env>-<stack>` jobs do not run, so no
  connection is opened and no secret of it is read. The run names the unit with its reason and its until (a notice and the job summary), the images still
  build, and the verdict accepts that one skipped preflight. The preflight of every other unit must be green, and a unit with `deploy.auto` declared
  after a pending one is not deployed either, since the declared order is the order of promotion. One expired (`HFS_CUTOVER_EXPIRED`) or unsound
  (`HFS_CUTOVER_DECLARATION_INVALID`) declaration fails the plan before any unit is contacted and before any image is built.
- **The cutover runbook removes it last.** The runbook seals the new members, moves the data (PROJECT-STACKS-18 when the runtime names change),
  retires the kept members, and as its last step deletes the `cutover` block and commits; only that commit deploys.

Why: the alternative is a branch that stays red until the owner cuts every environment over, or a gate switched off for the whole app, and both
hide the findings that are real. Naming the environment, the reason and the date keeps the tolerance to the findings the waiting causes, and the
deploy refusal keeps the new code from reaching an environment whose custody is the old one.

Enforced by: R450 (`cutover`: `HFS_CUTOVER_DECLARATION_INVALID`, `HFS_CUTOVER_EXPIRED`, the tolerance in `scripts/hfs/check-cutover.mjs`), the deploy
guard `STACK_CUTOVER_PENDING` and `stack cutover` (stack/cutover.mts), R301 `CI_STANDARD` for the shape of the release run, `HFS_STACKS_SHAPE` for the
schema; proved by `packages/hfs/src/stack-cutover.spec.mts` and `packages/hfs/src/stack-cutover-release.spec.mts`.
