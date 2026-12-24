# Host files: `starci host plan | apply | status <host>`

A host file declares what one VPS runs. It lives in the app that owns the host, at `.starcistacks/hosts/<host>.yaml`
(slot `app.starcistacks`, the reserved folder `hosts/`). The harness reads the file, reads the host over SSH, and does three things:

- `plan` prints the difference between the file and the host. It is read-only.
- `apply` runs that plan after `--confirm`.
- `status` reports health and usage against limits per platform, addon and component, plus each domain's HTTPS answer.

The verbs live in `cli/src/core/host/config.ts`, and the model lives in `cli/src/core/host-config/`.

A host file declares what a server runs. What this harness host does for an app, such as keeping copies of the encrypted database dumps in the registry of a host
file, is a role in `.config/settings.yaml` ([managed-vps.md](managed-vps.md) "Backup copies"), so the app's repository names no machine of the owner.

`starci host status <host>` reads a host file when the app has one, or when `--file` is given. Otherwise it reports
the machine's roles from `.config/settings.yaml`.

## Shape: platforms and addons

The file has two layers.

**`platforms:`** are what runs things on the host. A platform is named after its kind: `swarm`, `docker-build`, `k3s`, `k3s-ops`, `vm`. Several of one kind are numbered: `k3s-1`, `k3s-2`.
- `kind: docker`:
  - `swarm: true|false`.
  - A second daemon declares `socket`, `dataRoot`, `rootless: true` and `limits`. It is installed as a systemd unit, `<name>.service`.
- `kind: k3s`: bare, or `vm: { name, cpu, ram, disk, ip }`, with `ssh: { user, key: ~/... }` for the hop from the host into the cluster.
- `kind: libvirt`: `uplink`, `bridge`, and `firewall: { rules, apply, unit }`.

**`addons:`** are functions. Each names exactly ONE platform with `on:`, and its fields decide its kind:

| kind | key field | runs on | what plan does |
|---|---|---|---|
| stacks | `stacks:` | swarm docker | adopts the stacks; a missing stack is blocked |
| monitor | `components:` + `stack:` | swarm docker | adopts the stack; judges each component (image, replicas, prometheus retention, limits); drift is blocked (`starci vps monitor up` owns it); prints the memory budget |
| monitor-agent | `shipTo: <host>/<monitor>` | k3s (DaemonSets) or swarm (global stack) | deploys alloy, node-exporter and cadvisor, shipping to the monitor's exposed prometheus and loki with its basic-auth |
| registry | `image: zot` | swarm docker | deploys zot with generated accounts and `namespaces:` robots; "move" when its domain is served elsewhere today |
| registry backups | `backups: [{namespace, repository?, keepDays, keepLast}]` on a registry | swarm docker | the robot `<namespace>-backup` reads and creates `<namespace>/<repository>` (default `db-backup`) and nothing else, no delete and no overwrite; `<namespace>-backup-read` only reads it; the namespace's push and pull robots do not reach it; zot's retention names these repositories only, so no image tag expires |
| registry (pull mirror) | `image: zot` + `bearer:` + `mirror:` + `cache:` | swarm docker | deploys a second zot, Bearer-only (an outside token service's JWTs, verified with `bearer.cert` mounted read-only; no account, no basic auth: zot advertises only one challenge, so Bearer never goes on the shared registry), whose sync extension copies `mirror.prefixes` from `mirror.upstream` (a TLS domain of `mirror.from`; a swarm name has an underscore no image reference admits) with one of its robots, on demand and every `poll`; its own `data:` is a cache kept out of backups; `cache:` must fit the disk at apply |
| runner | `runner: github` | a non-swarm docker | runs BuildKit plus one runner per repo × `count`, capped, building through BuildKit with no daemon socket; the runner image carries bash, git, curl and jq but no node and no gh, so a CI job that needs node starts with `actions/setup-node` and the plan job uses only bash, curl and jq |
| apps | `apps:` | k3s | judges the workloads `<release>-<app>`; deploying them is `starci app stack deploy` |
| machines | `machines:` | libvirt | judges VM size, bridge and isolation; creates missing VM shells |

`edge: { on, stack }` names the swarm stack of socat forwarders behind the shared edge Traefik. The edge is generated from every
addon's domains and compared by meaning: which host goes to which target, and whether it is guarded.

An addon with several UIs owns one zone. It sets `domain: <addon>.<zone>`, and each `expose: true` component gets
`<component>.<addon>.<zone>`. Grafana keeps its own login (`auth: app`). The ingest gateway (`ingest`, [project/monitoring.md](../project/monitoring.md) PROJECT-MONITORING-7) is open at the edge (`auth: public`): it checks every push's Bearer token at its app's verify URL itself, and a basic-auth in front would refuse those tokens. Every other exposed UI sits behind an edge basic-auth
middleware whose password is generated on the host. One A record per name, or one wildcard, is the owner's DNS step; plan prints it.

A host that picks Keycloak as its auth tool signs these UIs in through it instead: "Sign-in through Keycloak" below.

`aliases: [{ domain, deprecated }]` are brand names routed to the addon like its domains. For example, `registry.nivo.vn` is a
deprecated alias of `registry.starci.org`.

## Validation codes

`parseHostConfig` refuses with `HostConfigError`, a Refusal carrying every problem:

- File: `HOST_CONFIG_MISSING`, `HOST_CONFIG_UNREADABLE`, `HOST_CONFIG_INVALID` (zod shape), `HOST_CONFIG_NAME_MISMATCH` (the file name is not `<host>.yaml`).
- Platform of an addon: `HOST_ADDON_PLATFORM_MISSING`, `HOST_ADDON_PLATFORM_MULTIPLE`, `HOST_ADDON_PLATFORM_UNKNOWN`.
- Kind of an addon: `HOST_ADDON_KIND_UNKNOWN`, `HOST_ADDON_KIND_MISMATCH` (wrong platform, or fields of another kind).
- References and names: `HOST_ADDON_REF_UNKNOWN` (`targets`, `pushTo`, `shipTo`), `HOST_ADDON_DOMAIN_NAME`.
- Docker daemons: `HOST_SWARM_TWICE` (never two swarms on one host), `HOST_DOCKER_DEFAULT_TWICE`, `HOST_DOCKER_SECOND_ROOTFUL`.
- Uniqueness and the edge: `HOST_DOMAIN_TWICE`, `HOST_SSH_PORT_TWICE`, `HOST_EDGE_PLATFORM`.
- The catalog: `HOST_CATALOG_UNKNOWN` (no such entry), `HOST_CATALOG_PLATFORM` (the entry does not run there), `HOST_CATALOG_TWICE`,
  `HOST_CATALOG_REQUIRES` (an entry it needs is not used), `HOST_CATALOG_ZONE` (a tool with a UI and no `zone:`),
  `HOST_CATALOG_COMPONENT` (a monitor-stack tool used as an addon instead of a component), `HOST_CATEGORY_UNKNOWN`,
  `HOST_CATEGORY_ACTIVE` (the active tool is of another category, unused, or aliases name no active tool). A catalog file that
  does not parse is `HOST_CATALOG_INVALID`.

## The addon catalog

`ops/host-config/catalog/<category>.yaml` (schema `starci/host-catalog`, loaded by `catalog.ts`) holds the tools a host can use,
in 13 categories: manage, ci, cd, registry, git, secrets, auth, monitor, logs, backup, data, security, status. Each entry
declares its platforms (`swarm`, `docker`, `k3s`), its install, pinned images (keys of `contexts/stack/pins.yaml`, digests only)
or a chart version, its limits, its UI (`auth: app` for its own login, `basic` for the edge basic-auth, `public`) and, for a UI that is not
public, how it signs in when the host picks Keycloak (`sso`, below; the catalog refuses a UI without it), its health, its
backup paths, its monitor wiring (scrape target, dashboard, alerts of `ops/vps/monitor/alerts.yml`), and what IDLE means for it.
`starci host catalog list` prints it.

A host file uses an entry with `use: <id>` on one platform:

```yaml
zone: starci.org                 # each category is *.<category>.starci.org, each tool <tool>.<category>.starci.org
budgetTarget: 45g
categories:
  registry: { active: zot, aliases: [{ domain: registry.starci.org }, { domain: registry.nivo.vn, deprecated: true }] }
addons:
  registry:         { on: swarm, use: zot, data: /srv/starci/registry, accounts: [ci], limits: { cpus: 2, memory: 2g } }
  starci-harbor:    { on: k3s-ops, use: harbor }                       # IDLE beside zot
  starci-portainer: { on: swarm, use: portainer, adopt: ops_portainer }  # already runs: judged and routed, never deployed
```

The category's `active:` tool takes its aliases; the others install IDLE (the entry's `idle:` says what that means). The logs
category shares the monitor zone. Install kinds:

- `stack`: one swarm stack named as the addon. Configs and secrets are named by their content's hash, and every service carries
  the render's hash as a label, which is what plan compares. A service with a UI joins the edge network; every non-internal
  service joins the monitor's network with the `starci.monitor.*` scrape labels its Prometheus discovers.
- `containers`: capped plain containers `<addon>-<service>` on a daemon that is no swarm (the build daemon). Its secrets are copied
  for the daemon's user.
- `helm`: a `HelmChart` object of k3s's own Helm controller (no helm binary), release and namespace named as the addon, plus an
  Ingress per host name on the cluster's Traefik. The k3s user-data makes Traefik a NodePort on `ingressPort` (30080), which the
  edge forwards every k3s host name to. Plan compares the chart's version and render annotation and the namespace's workloads.
- `manifest`: release manifests fetched on the host and applied only when their sha256 matches.
- `provider`: a slice-1 kind (zot is the registry addon, github-runner the runner addon), reached at its tool host too.
- `owner-verb`: deployed by another verb (`starci vps monitor up`, `starci vps ci up`) and judged here. The monitor-stack tools are
  components of the monitor addon; a missing one names its toggle and the verb.
- `builtin` (the harness's own practice) and `part-of` (gitea's package registry) deploy nothing.

The `k3s-ops` platform is a k3s VM (8 vCPU, 24Gi, 200Gi) holding the k3s-only tools; a `monitor-agent` on it ships pod metrics
(pods annotated `prometheus.io/scrape`) and logs to the central monitor.

Plan prints a budget per category: CPU and memory limits on the host, and inside each reserving platform (a k3s VM, a capped
daemon), whose whole memory counts on the host. The total is printed against `budgetTarget` and `memoryFloor`.

`starci host catalog test --id <id> | --all` installs entries with what they require in a throwaway privileged `docker:dind`
(swarm and docker) or `rancher/k3s` (k3s) sandbox on this machine's docker, judges them running, and removes the sandbox. It never
touches a real host. It runs on request only, locally or by the workflow_dispatch job `.github/workflows/host-catalog.yml`.

## Sign-in through Keycloak (opt-in)

The catalog is shared tooling, and Keycloak is one option of it, never a requirement: nothing here applies unless the host file picks it
(`categories.auth.active: keycloak` and an addon `use: keycloak`, which may `adopt:` a Keycloak that already runs). A host that does not pick
it keeps every tool's own login or the edge basic-auth, and an app's own sign-in (its product login, its product realms) is never touched:
only the catalog's tools get clients. The layer is `cli/src/core/host-config/sso.ts`.

Picked, the realm `ops` of that Keycloak holds the tools, apart from every product realm, which is never read or changed:

- **Groups** `admin`, `operator`, `viewer`; each client has the roles of the same names, each group mapped to its role, and a `roles` claim.
  **OTP** is required: configuring it is a default required action of the realm.
- **One client per tool**, never one shared client. Each catalog entry with a UI says how it signs in (`sso:`): `oidc` (its own login, as an
  OIDC client named as its addon, `<addon>-<component>` for a monitor component, with its `callback` as redirect URI on each of its hosts),
  `proxy` (no login of its own: an oauth2-proxy of its own client guards its hosts through the edge's forward-auth; a monitor's components share
  one client per `group`, `metrics` and `telemetry`), `own` (it keeps its login or basic-auth even then: a forge login, a registry API) or
  `self` (the sign-in machinery).
- `plan` prints the line `sso <keycloak addon> realm ops` with the issuer and every client with its redirect URIs, and `sso proxies <addon>`
  for the proxies (the stack of the `oauth2-proxy` addon, one service per proxy client; without that addon the proxy-mode tools keep basic-auth).
- **The owner seals the Keycloak admin once**, at `/etc/starci-host/sealed/<keycloak addon>/admin` (two lines: the user, then the password).
  Until it exists the line is blocked, the plan says so, and the edge keeps basic-auth on the proxy-mode tools.
- **Apply** runs kcadm inside the Keycloak container, the password handed over in the environment only: it makes the realm, the groups and
  each client, writes each client secret straight into a root-only file `/etc/starci-host/<keycloak addon>/clients/<client>`, never printed,
  and leaves a marker of the client set so the next plan is `no change`. A client this host made (its description `managed by starci host <host>`) whose addon left the
  file is disabled, never deleted. Then the proxies are deployed, each with its client's secret and the guarded addon's edge htpasswd (a
  machine sending the addon's basic credentials, a monitor agent, still passes), and the edge puts their forward-auth on the hosts with a
  route of each proxy's `/oauth2/` callback paths.
- The issuer is `https://<host>/realms/ops`, the host being a domain the Keycloak addon declares (an adopted Keycloak's own hostname) or else
  its tool host.

`starci host catalog test` does not cover this layer; it is proved against a throwaway Keycloak in a throwaway dind.

## Apply

The command is `starci host apply <host> --confirm`.

`apply` with no `--confirm` prints the plan and the number of steps, and runs nothing. With it, the steps run in plan order:
platforms, addons, then the edge. A step marked root runs through `sudo -n`. The run stops at the first failed step, and nothing is
rolled back.

A blocked change runs nothing. On `shared: true` (the default), nothing undeclared is touched; plan lists it as "left alone".

Before any step, apply refuses `HOST_MEMORY_FLOOR` when the plan's new reservations would leave the host under `memoryFloor` (default 15g).

## Secrets

Secrets are generated on the host only: registry accounts, robot passwords, and the edge basic-auth. Each lives in a root-only
file, and each reaches swarm as a secret named by a hash. A secret is never in argv, never in a rendered file, and never printed.

An input only the owner can give fails closed. The step ends `needs-seal` with "needs owner seal: <name>", and the rest of the
plan still runs. Today the GitHub runner registration token is minted by `gh` at apply time.

A catalog entry's secrets are `{generate: password|hex32|base64-32}` (made once in `/etc/starci-host/<addon>/`, root only),
`{seal: <what>}` (the owner writes `/etc/starci-host/sealed/<addon>/<name>`; plan prints the one-line command, and checks the
file's existence only), `{from: <id>}` (another addon's secret), or `{template: <file>}` (a file of the entry rendered on the
host with `{{secret:<name>}}` filled in, for images without `_FILE` variables). A missing required seal makes the step exit 4
with `HOST_NEEDS_SEAL`, and apply reports it as `needs-seal`.

## Providers

`model.ts` defines the interfaces:
- `PlatformProvider` has `plan` and `status`.
- `AddonProvider` has `kind`, `plan` and `status`.

Each `plan` returns a `Change`: `action` (none, create, update, move or blocked), `detail`, `steps`, and `memoryMib`.

`probe.ts` reads the host in one read-only script. `providers/{docker,k3s,libvirt,monitor}.ts` hold the providers. A new kind is
one provider, plus its row in `ADDON_PROVIDERS`.

## Known gaps

- On a host that is not shared, nothing undeclared is removed.
- Disk sizes and loki retention are not read without root.
- Alertmanager routes are not read.
- After the registry move, the k3s `registries.yaml` mirror is not rewritten.
- The central prometheus needs `--web.enable-remote-write-receiver` before the agents' metrics land. Its owner's verb sets that flag.
- An agent shipping to another host's monitor is blocked: cross-host credentials are not built.
- `starci app check` admits `hosts/<host>.yaml` but does not validate its content; `starci host plan` does.
- The rootless prerequisites (`dockerd-rootless.sh`, `newuidmap`) are checked, not installed.
- The catalog's charts pin their own images by chart version, not by digest.
- zot's metrics are not scraped: its `/metrics` sits behind the registry's htpasswd. The edge Traefik's metrics and a CrowdSec
  bouncer would need the shared edge-traefik changed, which is never done here.
- pgbackrest waits: WAL archiving needs pgbackrest inside the postgres image.
- Harbor replication rules, OpenBao's `operator init`, and each IDLE tool's promotion are the owner's steps.
- An entry whose workloads turn ready only after an owner step (`health.untilOwner`, OpenBao sealed until `bao operator init`)
  is judged deployed, not ready, until then.
- A tool with its own login (`sso.mode: oidc`) gets its client and its sealed secret, but its own OIDC settings (Grafana's generic OAuth,
  zot's openid, Harbor's OIDC...) are not written from them yet: until its owner's step does, it keeps its local login.
- The realm step judges by a marker on the host, not by reading the realm back: a client changed by hand in Keycloak is not seen until the
  client set changes.
- A monitor component's edge guard defaults to basic-auth for every component but Grafana (GlitchTip included), whatever its catalog UI says.
- In the install-test sandbox OpenCost crash-loops (its Prometheus, the monitor's, is not reachable there); both need the real host's neighbours.
- The scheduled drift check (a CI job running `starci host plan` and pushing `starci_host_drift_changes`) and the
  `images.registry` default (registry.starci.org) are not built.
