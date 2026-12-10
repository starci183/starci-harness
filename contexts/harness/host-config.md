# Host files: `starci host plan | apply | status <host>`

A host file declares what one VPS runs. It lives in the app that owns the host, at `.starcistacks/hosts/<host>.yaml`
(slot `app.starcistacks`, the reserved folder `hosts/`). The harness reads the file, reads the host over SSH, and does three things:

- `plan` prints the difference between the file and the host. It is read-only.
- `apply` runs that plan after `--confirm`.
- `status` reports health and usage against limits per platform, addon and component, plus each domain's HTTPS answer.

The verbs live in `cli/src/core/host/config.ts`, and the model lives in `cli/src/harness/host-config/`.

`starci host status <host>` reads a host file when the app has one, or when `--file` is given. Otherwise it is the machine status
of config.yaml roles, as before.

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
| runner | `runner: github` | a non-swarm docker | runs BuildKit plus one runner per repo × `count`, capped, building through BuildKit with no daemon socket |
| apps | `apps:` | k3s | judges the workloads `<release>-<app>`; deploying them is `starci app stack deploy` |
| machines | `machines:` | libvirt | judges VM size, bridge and isolation; creates missing VM shells |

`edge: { on, stack }` names the swarm stack of socat forwarders behind the shared edge Traefik. The edge is generated from every
addon's domains and compared by meaning: which host goes to which target, and whether it is guarded.

An addon with several UIs owns one zone. It sets `domain: <addon>.<zone>`, and each `expose: true` component gets
`<component>.<addon>.<zone>`. Grafana keeps its own login (`auth: app`). Every other exposed UI sits behind an edge basic-auth
middleware whose password is generated on the host. One A record per name, or one wildcard, is the owner's DNS step; plan prints it.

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

## Apply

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
- The UPDATE 5 to 9 catalog is not built yet. That covers `use: <catalog-id>`, categories and `active:`, the `ops` k3s platform, the CI plan/apply workflow, and `images.registry` defaulting to registry.starci.org.
