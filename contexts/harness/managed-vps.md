# Managed VPS

The harness manages the owner's fleet of VPS servers from the harness host: it brings each server to one policy, watches its
health, opens its doors under the owner's domain and hands each project the narrow deploy access it needs. The policy is
[infra/vps/policy.yaml](../../infra/vps/policy.yaml); the verbs are `starci vps` (`cli/src/core/infra/`, `cli/src/core/vps/`); the harness app's
"Máy chủ VPS" page (`#/vps`) reads the same rows as `starci vps list --json`.

## Machines and roles

A machine is registered once in this host's settings.yaml (never pushed) with its roles, and one command
brings it up:

```
starci vps add sv-hk-1 --roles app-host,starci,monitor,edge          # imports .config/vps/servers/sv-hk-1.yaml when it is on this host
starci vps add box-2 --host <addr> --user <user> --ssh-key <path> --roles app-host,starci   # a new machine, no question asked
starci vps set sv-hk-1 --roles +ci                                   # one more role: the CI stack
starci vps set sv-hk-1 --roles +starci.buildkit,-starci.sonar        # one service on or off against its role's default
starci vps set sv-hk-1 --setting ci.gh-runners.repos=<owner>/<name>  # a service's own setting (infra/roles.yaml `settings`)
starci host status --host sv-hk-1        # what runs, what is adopted, the gaps, the drift
starci host up --host sv-hk-1 --execute  # deploys only what is missing, each with its rollback; adopts traefik and portainer
starci host doctor --host sv-hk-1        # one real call per service, the embed parity across machines
```

The roles are the options of a VPS, each chosen per machine, at least one:

| role | what the machine then hosts | its stack | brought up by |
|---|---|---|---|
| `app-host` | the app stacks, on the engine the role names: `swarm` (built) or `k3s` (declared, not built) | each app's own | the app's `stack deploy` |
| `starci` | the harness services: `embed`, `buildkit`, `sonar`, `registry` | one each | `vps service up`, a host-compose adapter |
| `monitor` | the monitoring stack and the Swarm UI | `starci-monitor`, `starci-ui` | `vps monitor up`, `vps ui up` |
| `ci` | the CI stack: a shared Jenkins ("The CI stack" below); the GitHub Actions runners of the machine's repositories ("GitHub Actions runners" below) | `starci-ci`; the runners are no stack | `vps ci up`; `host up` for the runners |
| `edge` | Traefik on 80 and 443 | `starci-edge` | `vps edge up` |
| `dev` | the owner's workstation tools (the machine `local` only) | none | `host up` |
| `backup` | copies of the apps' encrypted database dumps, kept off the server they come from (the machine `local` only; "Backup copies" below) | none | `host up` |

Every stack is its own: monitoring and CI never share one, so a machine takes either without the other. The roles, the services and their
deployers are [infra/roles.yaml](../../infra/roles.yaml) and [host.md](host.md) "Roles and machines". The verbs below stay the deployers
`host up` hands each missing service to; a settings.yaml machine is a managed server for every one of them.

**A toggle for a service the catalog no longer has** (a service that moved to another role) is refused `HOST_SERVICE_UNKNOWN` by every verb
that reads the machine, naming the command that drops it: `starci vps set <name> --roles -<role>.<service>`, with `+<role>` of the role
that hosts it now in the same expression.

**The login of a machine** is resolved in one place (`cli/src/core/infra/fleet.ts` `loginOf`):

- a machine whose inventory files are in this host's `.config/vps/servers/` (`<id>.yaml` and `<id>.enc.yaml`) logs in with the login sealed
  there (`VPS_USER`, `privateKey`, `knownHosts`); `vps add <id> --roles ...` imports its address and keeps that login;
- any other machine of settings.yaml logs in as its `user` with the key file `sshKey` names (`vps add|set --ssh-key <path>`; the path is
  kept, never the key), its host key pinned by the user's `~/.ssh/known_hosts`; the secrets generated for it (a stack's passwords) are
  sealed in `.config/vps/servers/<name>.enc.yaml`, which holds no login;
- a machine with neither is refused `VPS_LOGIN_MISSING`, naming what is absent. The inventory is gitignored inside `.config/vps/`, so it travels with no
  checkout: a machine imported while another installation's private directory (`STARCI_CONFIG_DIR`) was active has its sealed login, its tunnel
  token and the owner's `cloudflare.enc.yaml` there. Either the owner copies those files into this host's `.config/vps/` (the machine is then
  that server again, doors included), or names a key file with `starci vps set <name> --ssh-key <path>`.

## Only the stacks it installs

The harness cares only about the stacks it installs (owner 2026-12-12): whatever else is on the box (DirectAdmin, cPanel, Plesk, a
hand-built web server, the box's own firewall or Docker engine) is never a reason to refuse it; the harness finds a compatible way, as
long as the domain comes out. `host up` deploys its services and runners beside it, `vps doctor` reports the panel and the other
listeners as facts (`coexist`, never red), and `vps bootstrap` observes the box in every step and adapts (infra/vps/policy.yaml
`bootstrap.coexist`):

| step | a box with nothing else | a box that runs other software |
|---|---|---|
| preflight | OS and systemd | the same; the panel, the listeners on 80/443 and the active firewall are reported, never refused |
| ops user and key | the ops user, key only, sudo | unchanged |
| sshd | the whole `bootstrap.sshd` drop-in: password login off, root by key | beside a panel the `coexist.sshdKeep` keys (password, keyboard and root login, auth tries) stay the box's, so its password and SFTP users keep their logins; the port is never touched |
| firewall | the file's kind, default-deny, only ssh/80/443 | an active CSF, firewalld or ufw is adopted: ssh/80/443 added, nothing replaced or reloaded; CSF gets TCP_IN for its next restart plus one live iptables rule per added port and is never restarted under Docker (a `csf -r` flushes Docker's chains; `DOCKER="0"` is set, a csfpost.sh that restarts Docker written only where the box has none); with other software and no firewall, none is imposed |
| intrusion | fail2ban's sshd jail | CSF's lfd wherever CSF is, no fail2ban |
| Docker | the pinned engine | the box's engine is adopted, reported when off the pin, never reinstalled |

Each step prints `changed` or `unchanged` with a note of what it adapted to, prints its rollback in the plan, stays a dry run until
`--execute`, and changes nothing on a second run. When 80/443 are held by another web server, the edge answers on a secondary address
(the server file's `ingress.edgeAddress`, set with `starci vps edge address`), as sv-hk-1's Traefik does beside DirectAdmin's nginx.

## Install from one file

The addon catalog is `infra/catalog/<category>.yaml`, one file per category (schema `starci/host-catalog`), read by
`cli/src/core/host-config/catalog.ts`. A host file (`.starcistacks/hosts/<host>.yaml` of an app) picks an entry with `use: <id>`;
[host-config.md](host-config.md) "The addon catalog" is the rule book. Every image is a key of `contexts/stack/pins.yaml` images
(digest pinned), every chart an exact version, every manifest a sha256.

Each installation keeps one private `.config/vps/<id>.yaml` per host, beside `.config/settings.yaml`. The ID is the filename stem.
The managed login remains in the sealed inventory of the same name. A declaration carries no login, repository list, build grants,
app clusters or runner registrations. Each project supplies those placements in `.starcistacks/application-stacks.yaml`
([PROJECT-STACKS-3](../project/stacks.md#project-stacks-3-two-kinds-of-unit-each-with-its-runbook)). Keep both configuration files out of git.

```yaml
schema: starci/vps-install
resources:
  cpuThreads: 32
  memoryGiB: 64
  reserve: {cpus: 4, memoryGiB: 8, diskGiB: 40}
k3ses: true
platforms:
  swarm: {kind: docker, swarm: true}
  pool: {kind: libvirt}
  ops: {kind: k3s, on: pool, size: {vcpu: 4, memoryGiB: 8, diskGiB: 80}}
addons:
  metrics: {on: swarm, use: monitor, components: [prometheus, grafana], limits: {cpus: 2, memoryGiB: 4}}
  manager: {on: ops, use: rancher, limits: {cpus: 2, memoryGiB: 3}}
```

`starci vps schema` prints the structural schema. `starci vps import <id> --from <config-directory>` previews importing
`vps/<id>.yaml`; `--execute` writes the validated declaration once. Missing or invalid declarations are errors. Initialize the private directory with `starci config init --execute`.

Use `starci vps plan <id> --app <checkout> --app <checkout>` offline before installation. The planner validates addon targets,
catalog requirements and guest ownership. It counts a management VM once and checks its addons inside its own allocation. Disabled
addons and undeclared repositories add no requests. Include other workloads once via `--reserved cpus,memoryGiB,diskGiB`.
An overcommit exits 1. Disk is the requested capacity. A plan neither measures free space nor allocates resources. Verify free space,
actual reservations, identities, limits and management authority independently. Never treat a missing checkout as a removal request.

What the box should run is changed in the file, never on the box. Use the individual primitives below to operate the host. The plan describes placement; it does not configure the machine roles,
change provider limits, issue grants or install a VM. Do not use machine-wide runner settings to flatten repositories with different
labels or counts. Validate each application deployment against its declared cluster and existing environment controls.

**The harness reads context and calls the CLI.** The CLI holds primitives only, each idempotent, a dry run with its rollbacks until
`--execute`; choosing them is the agent's, by the table below, and never a CLI engine. The order of the steps is the skill
[`/install-vps`](../../skills/install-vps/SKILL.md). Each component of `vps install` is a thin mapping onto the verbs that already deploy
it (`cli/src/core/infra/install.ts` `componentCommands`). Every chosen primitive runs as a dry run, then with `--execute` only on the
owner's yes for that run, in order, stopping at the first failure; `vps verify <id>` must then be green. `vps verify` with no declared
probe reports only that the file is valid, and `vps scan` judges nothing (`vps doctor` judges against infra/vps/policy.yaml).

### Facts to primitives

Each line of the scan is read against the file and picks a primitive. The primitives run in this order; one whose fact is already right
is skipped.

| the scan says | the file says | call |
|---|---|---|
| `docker none` | any | `starci vps install docker <id>` (bootstrap): it installs Docker at its pin and adapts to a panel (keeps its sshd logins, adds ports to its firewall without a reload, lfd instead of fail2ban) |
| the firewall is active and its `tcp in` lacks the ssh port, or 80/443 with `edge` on | `firewall: append` or `own` | `starci vps bootstrap <id>` (adds the ports; never reloads or restarts the firewall) |
| `firewall none` on a box with nothing else | any | `starci vps bootstrap <id>` (writes the firewall) |
| `firewall none` beside a panel or another web server | `append` | nothing: none is imposed beside other software |
| a box with nothing else | `sshd: harden` | `starci vps bootstrap <id>`; with `sshd: keep` on such a box, bootstrap would turn password login off: ask the owner |
| CSF with `DOCKER` not `"0"` while Docker runs | any | stop and tell the owner: a csf restart under Docker flushes its chains, so this is fixed in a maintenance window, never live |
| `docker` off the pin | `docker: adopt` | nothing: an engine there is adopted, never upgraded in place |
| `swarm inactive` (or `none` before bootstrap) | any | `starci vps swarm init <id>` |
| `k3s present` | any | nothing: the harness stacks run on the swarm beside it |
| `traefik answers 443` on the edge address, or on every address | `edge.traefik: true` | nothing for Traefik (`host up` adopts it) |
| no Traefik, and no web listener on 80/443 | `edge.traefik: true` | `starci vps install edge <id>` |
| no Traefik, another web server holds 80/443 | `web: secondary-ip` | the server file needs `ingress.edgeAddress` (a second address of the box): `starci vps install edge <id> --ip <ip>`; until Traefik can bind it, the fallback of the file (`tunnel`: a Cloudflare Tunnel door, `starci vps domain add` for a name under the owner's zone); ask the owner which address |
| ingress `tunnel` in the server file | `edge.traefik: true` | ask the owner: the server file and the install file disagree |
| `cgroup v1` | `ci.gh-runners` on | stop and tell the owner: the runners' rootless Docker needs cgroup v2 (a reboot with systemd.unified_cgroup_hierarchy=1) |
| any | stacks (monitor, ci, starci, edge) | `starci host up --host <id>`: every missing service of the roles, each with its rollback; running ones are adopted |
| `build keys` lacks a repository of `buildKeys` | `buildKeys` | `starci vps install buildkit <id> --repo <owner>/<name>` per missing one |

A fact this table does not cover: tell the owner what the scan says and what you propose. When no primitive fits, the step is a
script run by `starci vps exec <id> --script <file>`, dry run first and `--execute` with the owner's yes; if it is a step that will
come again, propose the primitive (a lane) that replaces it.

**`starci vps` is the only way to run anything on a server** (owner 2026-12-12). A primitive when one exists; otherwise the step is a
script file run by `starci vps exec <id> --script <file> [--timeout <s>]`: a dry run prints it with its sha256, `--execute` runs it as root
(`sudo -n` when the sealed login is the ops user) over the sealed login, streams its output redacted, and appends one json line to
`<runtime>/vps-exec.log`. Never raw ssh, never an ad-hoc script outside the harness; a custom script that repeats becomes a primitive in a lane.

**Coexist, never refuse** ("Only the stacks it installs"): a panel, a firewall, a Docker or a k3s already on the box is adopted or lived
beside; Traefik goes on a second address when another web server keeps the host's 80/443 (`web: secondary-ip`, the server file's
`ingress.edgeAddress`), and the file's `fallback` (a Cloudflare Tunnel door, `vps domain add`) is the last resort.

A live box with customers (sv-hk-1: DirectAdmin) is dry-run freely; `--execute` on it needs the owner's yes for that run.

## Two layers

| layer | lives in | holds | who uses it |
|---|---|---|---|
| the managed fleet | the harness: `infra/vps/policy.yaml` (tracked policy), `.config.example/vps/server.example.yaml` (tracked template), and `.config/vps/servers/` (gitignored inventory) | each server's host, port, OS, provider, panel, swarm role, allowed projects; its root or ops key and pinned host keys, sealed | the owner, through `starci vps` |
| a project's deploy access | the app: `.starcistacks/<env>/<stack>/secrets/vps.enc.yaml` ([PROJECT-STACKS-5](../project/secrets.md#project-stacks-5-secrets-are-sealed-granted-least-and-never-regenerated)) | `VPS_HOST`, `VPS_USER`, `privateKey`, `knownHosts` of one deploy user | the app's `stack deploy`, from the owner machine or CI |

The two never mix. Root (and the ops user, who has passwordless sudo) belongs to the fleet layer only and never leaves the
owner's sealed inventory. A project gets a deploy user of its own per unit (`deploy-<project>-<env>-<stack>`, the docker group, no
sudo, no password), made by `starci vps grant`, and loses it by `starci vps revoke`. A project can deploy; it cannot administer
the server, and one project's key never opens another's user.

## Why the inventory is gitignored

The harness repository is public. A server's address, port and login are a map for an attacker even without a key, and a sealed
file in a public repository can be decrypted by whoever ever holds the owner key, for all of its history. So nothing of a real
server is tracked, sealed or not: `.gitignore` keeps `.config/` (`.config/vps/servers/*.yaml`, `.config/vps/servers/*.enc.yaml`,
and `.config/vps/cloudflare.enc.yaml`) out while `.config.example/vps/server.example.yaml` stays tracked as the template, the npm package leaves `.config/` out (`cli/package.json` `files`), and the secret scan refuses private inventory
if one is added by force (contexts/checks/security.yaml `refusedPaths`, `vps-inventory`). The owner backs the inventory up himself, as he
backs up SOPS_AGE_KEY.

## The server and backup recipients are public and tracked

Each managed server's age recipients, its own (made on the server by `starci app secret server-key`, private half only in
`/root/.config/sops/age/keys.txt` there) and its one backup (a dedicated key whose private half exists only in a GitHub Environment
secret of the harness repository, the break-glass copy), are tracked in `packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml` with the harness recipient, public
halves only. It is the recipient policy of every app's sealed members (contexts/project/secrets.md PROJECT-STACKS-5, R451): dev to the
harness key alone, staging and production to the server key plus that server's backup and never the harness key. The dev machine
holds the public halves only. Minting the backup key, setting or rotating a deployed value on the server, and the break-glass
workflow belong to the follow-up `vps` lane; until a server's `backup` is filled in, R451 reports every deployed environment on it. R451 warns
while `enforce` is false (globally and per server); the owner sets a server's `enforce: true` once its environments are resealed.

What an app runs on a VPS (platforms, addons, the generated edge) is its host file, `.starcistacks/hosts/<host>.yaml`, planned and applied by `starci host plan|apply|status`: [host-config.md](host-config.md). A host file tracked in a public repository carries no real address; the real one stays in the app that owns the host.

## Keys, never passwords

A server is reached by key only. `vps add` takes the login's private key at a masked prompt (or redirected stdin), or with
`--generate-key` makes one on the owner machine and prints only its public half; it never asks for, stores or sends a password.
The secret scan refuses any key named like VPS_PASSWORD, ROOT_PASSWORD or SSH_PASSWORD anywhere, a sealed envelope included
(contexts/checks/security.yaml `refusedKeys`).

**A server that allows password login only** gets a key before the harness can touch it: run `starci vps add <id> --host <ip>
--os <os> --provider <name> --generate-key --execute`, then paste the printed public key into root's `~/.ssh/authorized_keys` through the
provider's web console or the panel's SSH-keys page. That is the provider's side, which no verb can reach; everything after it (the box's
policy, its swarm, its role services) is a verb: `vps bootstrap`, `vps swarm init`, `host up --host <id> --execute`.

The host keys are pinned at `vps add` by ssh-keyscan, after the owner confirms one SHA256 fingerprint against the provider's
console (on the terminal, or `--fingerprint SHA256:...`). Every later session runs with `StrictHostKeyChecking=yes`.

## The verbs

Every acting verb prints its plan and changes nothing until `--execute`; every step is idempotent and prints `changed` or
`unchanged`. No verb prints a secret: a step names the secrets it reads, and their values reach the server only on the script's
stdin (`cli/src/core/infra/ssh.ts`, the pattern of @starci/hfs `stack/remote.mts`).

| verb | does |
|---|---|
| `vps add <name> --host --user [--port] [--ssh-key] --roles <r1,r2>` | registers a machine in this host's settings.yaml (never pushed), no question asked; `--import <file>` (or the inventory file of the same name) takes its address and keeps its sealed login |
| `vps set <name> --roles ... [--setting <role>.<service>.<key>=<value>]` · `vps show <name>` · `vps remove <name>` | changes a machine's roles (`+starci.sonar,-starci.embed`), a service's settings (`ci.gh-runners.count=6`; no `=` drops it back to the default) or its login, shows it with the services its roles turn on, its settings and, for this host with the role `backup`, the date of each app's last good copy, forgets it (the server untouched) |
| `vps list [--offline]` | this host's machines with their roles, then the fleet with health: reachable, uptime, CPU, load, memory, disk, failed SSH logins in the window, swarm nodes and services, the UI and panel links; alerts by `health` of infra/vps/policy.yaml |
| `vps add <id> --host --os --provider [--port] [--user] [--panel-kind] [--panel-url] [--project ...] [--ingress] [--firewall] [--role] [--generate-key] [--fingerprint]` | writes `.config/vps/servers/<id>.yaml`, seals `VPS_USER`, `privateKey`, `knownHosts` in `.config/vps/servers/<id>.enc.yaml` to the owner key |
| `vps install <component> <id>` | one component through the verbs that deploy it: docker (bootstrap), edge [--ip] (edge up, edge address), monitor (monitor up), buildkit [--repo] (settings.yaml, host up, build-key add), runners --repo [--count] [--label] (settings.yaml, host up); k3s refused, not built ("Install from one file") |
| `vps plan <id> [--app <root>]...` | offline shared and per-project resource plan, no SSH |
| `vps verify <id>` | validate the shared file and check each declared HTTPS URL |
| `vps exec <id> --script <file> [--timeout <s>]` | the escape hatch: a local script as root over the sealed login, output streamed and redacted, logged in `<runtime>/vps-exec.log` |
| `vps scan <id>` | the box's facts, read-only, judged by nothing: what the skill `/install-vps` reads ("Install from one file") |
| `vps doctor <id>` | read-only: whether the box is clean, sshd's effective settings, public listening ports, firewall, fail2ban or lfd, Docker against its pin, swarm, pending security updates and reboot |
| `vps bootstrap <id>` | beside whatever else the box runs ("Only the stacks it installs"): ops user, sshd drop-in (`sshd -t` before reload), firewall (ufw, firewalld or a CSF the owner installed: 80, 443 and ssh only; CSF with DOCKER="0" and a csfpost.sh that restarts Docker), fail2ban or CSF lfd, automatic security updates, Docker at `contexts/stack/pins.yaml` `hosts.docker-ce`; the login moves to the ops user only after it is proven |
| `vps swarm init <id>` | a one-manager swarm and the attachable overlay network `edge` |
| `vps ui up <id>` | Portainer CE and its agent (digests pinned) as the `starci-ui` stack, published on no port |
| `vps edge up <id>` | Traefik (digest pinned) as the `starci-edge` swarm stack on 80/443 in host mode, routing to labelled services of the `edge` network, certificates by ACME DNS-01 through Cloudflare; the token is a swarm secret named by its hash |
| `vps monitor up <id> [--with <c>] [--without <c>]`, `monitor up --local` | the shared monitoring stack `starci-monitor` of the components infra/vps/monitor/components.yaml and the server file turn on (Prometheus, Alertmanager to the owner's Telegram, Grafana, Loki, Alloy, node-exporter, cAdvisor, a read-only socket proxy by default; blackbox, Tempo, Pyroscope, Consul, Uptime Kuma, GlitchTip optional), digests pinned, its memory budget printed; app environments opt in ([project/monitoring.md](../project/monitoring.md)) |
| `vps ci up <id>`, `ci up --local` | the CI stack `starci-ci` of a machine with the role `ci` (infra/vps/ci/components.yaml: a shared Jenkins), a stack and a network of its own beside the monitoring stack, digests pinned, its memory budget printed ("The CI stack" below) |
| `vps service restart <id> --service <name> [--execute]` | re-renders and restarts ONE host-compose service of a server (`buildkit`), judged alone, never the machine's other services: refused when it is not turned on for the machine, adopted, not running or not a compose project of its own; a dry run reads the server and prints the files that differ with their changed lines and each container's memory limits now against the rendered ones; `--execute` takes the host lock and runs that one deployer step (a change to the service's file is applied with this, not with a full `host up --host`) |
| `vps service up\|status\|down\|grant <id> --service <name>`, `service ... --local` | an opt-in shared service of infra/vps/services/<name>/components.yaml, one stack per server (the embeddings server: qwen3-embedding:4b, 2560 dimensions, pinned by digest on CPU behind a bearer-key gate), its components toggled, digests pinned, refused when it does not fit the measured memory, CPUs and disk beside the other shared stacks; `grant` seals its key into an app environment's member; app environments opt in ([project/shared-services.md](../project/shared-services.md)) |
| `vps domain add <id> <sub> --to <service:port\|port\|ui\|ssh>`, `domain list <id>`, `domain remove <id> <sub>` | a name `<sub>.starci.org` for the server (below) |
| `vps cloudflare set-token --account <id>`, `cloudflare status` | the owner's Cloudflare API token, masked, verified, sealed |
| `vps grant <id> --app <path> --env <env>` | a deploy user with a key made here, sealed into the app through `starci app secret set` |
| `vps revoke <id> --app <path> --env <env>` | removes that deploy user; the app's sealed key stops working |
| `vps build-key add\|list\|remove <id> --repo <owner>/<name>` | the keys of the remote BuildKit's ssh user `starci-build` (below): `add` mints an ed25519 key here, installs its public half as one gated line, and sets the private half as the repository's Actions secret `STARCI_BUILDER_SSH_KEY` (with `STARCI_BUILDER_HOST` and `STARCI_BUILDER_KNOWN_HOSTS`) through `gh secret set` on stdin, never printed; `remove` takes the line and the secrets away |
| `vps seal <id> --member <file> --key <KEY> --armor <file>` | the second half of a run-command (`deploy.k3s.commands`) whose generated value is encrypted to the server's own key (`recipients: [<deploy.remote.serverRecipient>]`): on the server, as root, the armor is opened with its key and `sops set` writes the value as `KEY` of the member (sealed to that key, packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml `servers.<id>.server`); only the new member's ciphertext comes back and rewrites the file, which lands through a lane. The value never leaves the server except as ciphertext |
| `vps deploy-key rotate\|retire <id> --member <file> [--fingerprint <fp>]` | the SSH key of a sealed CI transport member (`vps-ci`: VPS_SSH_KEY, VPS_KNOWN_HOSTS, VPS_HOST, VPS_USER, VPS_PORT) whose VM the server reaches, all on the server under its own key: `rotate` makes a new ed25519 pair there, adds the public half to the deploy user's authorized_keys over the current key (the line's options kept), proves the login, `sops set`s VPS_SSH_KEY and rewrites the member here, printing both fingerprints; `retire --fingerprint <old>`, after a green deploy with the new member, removes the old line (a copy kept as authorized_keys.retired-<stamp>; the member's own key refused) |

## The CI stack

The role `ci` gives a machine a CI of its own: one Jenkins controller for every app of the server, a CI that runs on the owner's server
when the hosted CI cannot. It is a stack of its own, `starci-ci` (infra/vps/policy.yaml `ci`), with its own attachable network `starci-ci`, its
files under `/opt/starci/ci` and its own verb; the monitoring stack holds nothing of it, and neither needs the other.

```
starci vps set <name> --roles +ci           # the machine takes the role (ci.jenkins is on with it)
starci host up --host <name> --execute      # deploys what is missing, the CI stack among it, waits for its health, rolls it back if it never turns healthy
starci vps ci up <name> --execute           # or the CI stack alone; `ci up --local` on this machine's swarm (Jenkins on http://localhost:3304)
starci vps domain add <name> jenkins-<name> --to starci-ci_jenkins:8080 --execute   # its door, once
```

The stack is built by the monitoring stack's machinery (`cli/src/core/infra/monitor.ts`, `StackName`): its components are
[infra/vps/ci/components.yaml](../../infra/vps/ci/components.yaml), written like a monitoring component, with the same rollout, rollback, digest
pins, hash-named configs and secrets, health wait and config drift under `host up`.

- **Configured as code.** The configuration-as-code plugin reads `infra/vps/ci/jenkins/jenkins.yaml` at every start, so the file wins
  over a change made in the UI: the setup wizard off, one local user `admin`, sign-up and anonymous read off, the TCP agent port closed,
  its own URL the door's, and a `node` tool (the NodeJS plugin installs that Node into `JENKINS_HOME` at the first build that asks for it).
- **The plugins are pinned.** `infra/vps/ci/jenkins/plugins.txt` lists configuration-as-code, git, github-branch-source,
  workflow-aggregator and nodejs with the whole closure of their required dependencies, each at the version the update center lists for the
  pinned LTS (the `jenkins` pin of [stack/pins.yaml](../stack/pins.yaml)). The container installs exactly that list before Jenkins starts,
  only when the list changed since its last install, so a restart downloads nothing; the first start downloads them and takes a few
  minutes (the healthcheck on `/login` waits 5 minutes before it counts, and `host up` waits 15 for `ci.jenkins`). The list is raised with
  the image pin, from the same update center.
- **The admin password** is generated on the first `ci up --execute` and sealed to the owner key like Grafana's, under
  `ciJenkinsAdminPassword` of the machine's sealed file (`sops -d` shows it to the owner). It reaches the server only on the step's stdin
  and is mounted as the swarm secret `jenkins_admin_password`, which the plugin reads by file. Jenkins takes it at every start: sealing
  another value under that key and running `ci up --execute` rotates it.
- **The door** is `jenkins-<id>.<domain>`, opened once with the `domain add` above, through the server's tunnel or its Traefik (on an edge
  server the stack file already carries the Traefik labels). Jenkins keeps its own login. Put a Cloudflare Access application in front of
  it, as for the UI; it also stops a GitHub webhook and an inbound agent, so a job then polls its repository, or the Access application
  carries a bypass policy for `/github-webhook/` and a service token for the agent.
- **State** is the named volume `jenkins-home` (`JENKINS_HOME`: jobs, builds, credentials, the installed plugins and tools). The rollout
  stops the old task first, since one controller holds it; `docker stack rm starci-ci` keeps the volume.
- **A pipeline** is a `Jenkinsfile` in the app's repository, found by a multibranch or GitHub organization job the owner adds in the UI
  with a GitHub credential stored in Jenkins:

  ```groovy
  pipeline {
      agent any
      tools { nodejs 'node' }
      stages {
          stage('check') {
              steps {
                  sh 'npm ci'
                  sh 'npx starci app check --env prod'
              }
          }
      }
  }
  ```

- **No Docker socket.** Jenkins mounts neither the socket nor a socket proxy: a job that could reach the Docker API would own every stack
  of the server and read every swarm secret. The cost is that a pipeline cannot build an image or start a container here; it runs as a
  process inside the Jenkins container, on its one executor.
- **Memory.** The limit is 1536M (512M reserved, 1.0 CPU) with the heap capped at 768M. The JVM takes about 1.1 GB of the limit at its
  peak, so a build on the built-in executor has roughly 400 MB: enough for a small job, not for the typecheck or the build of a large app,
  which the kernel kills at the limit. Such a build runs on an inbound agent: a machine with room that the owner adds as a node in the UI
  and that connects out to the door over WebSocket (`agent.jar -url https://jenkins-<id>.<domain>/ -webSocket`), so the server opens no
  port for it. The capacity check of `vps service up` counts the stack beside the monitoring stack.
- Known gap: no test starts the container. The specs read the rendered stack file, configuration and plugin list; that the pinned image
  boots with them is proved by the first `ci up --execute`, on the local swarm (`--local`) or a server.

## GitHub Actions runners

The service `ci.gh-runners` of the role `ci` (beside `ci.jenkins`, on by default) runs the GitHub Actions runners an app's CI takes when its
`ci.runner` names its own runner ([project/cicd.md](../project/cicd.md) "The runner"). A machine carries it with whatever other roles it has;
`host up` deploys it, `host status` judges it and `host doctor` asks GitHub whether every runner is online with its labels:

```
starci vps set <name> --roles +ci                                        # the role (ci.jenkins and ci.gh-runners on; -ci.jenkins keeps the runners alone)
starci vps set <name> --setting ci.gh-runners.repos=<owner>/<name>       # the repositories; count (runners per repository, 6) and labels ([starci]) have defaults
starci host status --host <name>                                         # what the deploy would do; nothing deploys while no repository is set
starci host up --host <name> --execute                                   # deploys, tops up, repairs and retires the runners
starci host doctor --host <name>                                         # GitHub lists each <name>-<n> online with self-hosted, linux, x64 and the labels
```

The policy is infra/vps/policy.yaml `runner`; the deployer is `cli/src/core/host/runners.ts` over the pure half `cli/src/core/infra/runner.ts`. It is a
deployer of its own (`via: gh-runners`, `kind: host-units`): a Swarm stack cannot run systemd units of a host user, and a runner in a container
would need a Docker socket.

- **Never the host's Docker.** The runners' user (`starci-runner`) is never in the host's `docker` group, which is root on the box: the deploy
  takes it out of `docker`, `sudo`, `wheel` and `admin` every run. Each job talks to a rootless Docker of that user alone (Docker's
  `dockerd-rootless-setuptool.sh`, `docker-ce-rootless-extras` at the engine pin), reached as `DOCKER_HOST=unix://$XDG_RUNTIME_DIR/docker.sock`.
  So the runners may share a machine with the roles `app-host`, `monitor` and `edge`: a job cannot list, change or read a stack, a swarm secret or
  a container of the host.
- **Capped.** Every process of the user (the runners, its Docker, each job container) runs in its slice `user-<uid>.slice`, capped at
  `count x repos x memoryPerJob` (MemoryMax, MemoryHigh at 90%) and `cpusPerJob` each (CPUQuota), with CPU and IO weights under the
  apps'. Beside a unit's stack (the role `app-host`, or any swarm stack not named `starci-*`) the caps stay within `maxShareBesideApps`
  (half) of the box's memory and CPUs; on a box of its own, within the box less `keepMemory`. A count whose memory does not fit is refused
  before any change, naming the count that does; the CPUs are held within the share, which makes jobs slower, never fail. cgroup delegation
  (`user@<uid>.service.d`) lets the rootless Docker set a job container's own limits.
- **Its own disk.** The user's home is an ext4 image of its own (`/var/lib/starci-runner/home.img`, loop-mounted `nodev,nosuid`), sized
  `count x repos x diskPerJob + keepDisk`, grown when the settings grow and never shrunk: the checkouts, `node_modules`, the caches and the
  rootless Docker's layers all live there, so a full disk stops a job, never an app. A weekly user timer prunes that Docker's build cache
  and old images (`runner.prune`); the host's Docker is never pruned by it.
- **Pinned.** The runner release, the GitHub CLI and Node of the LTS line are tarballs pinned by version and the sha256 their publishers
  print, checked before they are unpacked; Git, jq, the ssh client and the other commands of [project/cicd.md](../project/cicd.md) come from the
  family's packages (debian, rhel). Docker itself comes from `vps bootstrap` (its repository and pin), which runs first.
- **Registered over stdin.** Per repository the deployer reads a registration token on this host with
  `gh api -X POST repos/<owner>/<name>/actions/runners/registration-token` and hands it to the step on ssh's stdin, where `config.sh` reads it
  from `ACTIONS_RUNNER_INPUT_TOKEN`: never in an argv, a print, a log or a file. Each runner is `<name>-<n>` in its folder
  `~/actions-runner-<owner>-<name>-<n>`, run by the user unit `starci-<folder>.service` (`run.sh`, restarted when it stops), the user lingering
  so its units start at boot.
- **Idempotent.** A re-run tops up to the count, restarts a dead unit, registers again a runner GitHub no longer lists, and retires a folder
  the settings no longer ask for (a repository taken out, a count lowered; `count=0` retires them all) with that repository's remove token,
  deleting from GitHub what remains offline past the count. A deploy that never turns healthy is rolled back by stopping the units; the
  registrations, the folders and the user stay.
- **Refused, nothing changed:** a box that is not x86_64, has no systemd or no cgroup v2, has user namespaces off, restricts them by AppArmor
  (`kernel.apparmor_restrict_unprivileged_userns=1`: rootless Docker needs a rootlesskit profile, a host security setting the owner decides),
  has no Docker engine, runs a control panel, or has no room for the caps or the disk image.
- **What rootless Docker does not do.** A container's `--privileged` gives only the user's namespace; ports under 1024 cannot be bound; QEMU
  cannot be registered for another architecture. The managed jobs need none of these: the images build with buildx for linux/amd64, service
  containers publish high ports, and a deploy reaches the environment's manager over ssh as its own deploy user, never through a local Docker.
  An image build that needs more goes to the remote BuildKit (`ci.imageBuilder: remote`, below); a build for another architecture stays on a
  hosted runner.
- Known gap: no test runs a runner. The specs read the steps, the unit, the caps and the judgements; that `config.sh` registers, the rootless
  Docker starts and the units come online is proved by the first `host up --execute` on a server, which `host doctor` then confirms.

## Backup copies

An app's production dump is encrypted with age on its own VM and pushed to a private repository of the registry, which stands on the same
physical server. The role `backup` makes this harness host keep copies of its own. The machine is never given the key that opens a dump: the job
downloads, verifies and stores ciphertext, and no code of it decrypts a dump or asks for its key (`cli/src/core/services/backup-pull.ts`).

```
starci vps set local --roles +backup --setting backup.pull.from=<app> --setting backup.pull.to=<folder>
starci host backup login --app <app>            # dry run; --execute reads the registry password at a masked prompt or on stdin and seals it
starci host up --host local                     # dry run: the plan and what is still missing; --execute installs the job
starci host backup run --execute                # pull now (without --execute: what it would pull)
starci host backup                              # the job, and per app the date of the last good copy
```

The settings, `machines.local.settings` in settings.yaml (defaults in [infra/roles.yaml](../../infra/roles.yaml)):

| setting | means |
|---|---|
| `from` | the apps. `<app>` is the repository `<registry>/<app>/db-backup`; `<app>=<registry>/<repository>` names another. One more app is one more name |
| `to` | the folder: `<to>/<app>/<time>.tar.age`, the time being the dump's own tag (`20261223T183000Z`, UTC) |
| `keep` | the newest copies kept per app |
| `registry`, `login` | the registry of a plain name, and the account that may only read an app's repository (`{app}` is its name; `{app}-backup-read` by default), never the one its VM pushes with |

- **What it pulls.** The greatest tag of the form above: an artifact `application/vnd.starci.db-backup` with exactly one layer `application/age`. The
  manifest is held to the registry's digest, the file on disk to the layer's size and digest, and it must begin as an age file. A tag held here under
  another digest is an error; neither copy is replaced.
- **When.** The job starts every hour and pulls an app that has no good copy since Sunday began, so a Sunday the machine was off is caught up
  within an hour of its next start, and a failed pull is tried again after six hours. Windows Task Scheduler runs it while the owner is logged in; on
  Linux it is a systemd user timer (`loginctl enable-linger` runs it without a login).
- **What it removes.** Copies beyond `keep`, and only after a verified pull of the same app. A pull that failed or was not verified removes nothing.
- **What it says.** Each run that tries a pull writes one line to `<to>/pull.log`. Once no pull has succeeded for ten days, or the newest dump is ten
  days old, a desktop notification appears once a day and `<to>/BACKUP IS OLD.txt` stands until a good copy; `vps show local`, `host backup` and
  `host doctor --host local` say the same.
- **The password** is sealed per app to the owner key in `.config/vps/servers/local.enc.yaml` (`BACKUP_PULL_<APP>`) and opened in memory by the run; it is in no
  setting, launcher, task argument or log.
- **The road.** The job runs this Node and the harness checkout's `cli/dist/main.js` by their full paths, never a `starci` shim. An installation
  is refused when either is missing, when the CLI is a lane's (`HOST_JOB_NO_ROAD`), or when a setting, the drive or a password is missing (`BACKUP_NOT_READY`).
- **Taking it away.** `starci vps set local --roles -backup`, then `starci host up --host local --execute` removes the job; the copies stay.

## Remote BuildKit

A remote BuildKit on sv-hk-1 that CI and dev build through. **Rootless only** (a hard line): `moby/buildkit:<pin>-rootless` as uid 1000, never `privileged: true` (a privileged container is
root on the prod host), never the Docker socket, never host PID, IPC or network. If the kernel cannot run it rootless, the step stops with
the exact reason; there is no privileged fallback, that would be an owner decision.

- **The service** is the self-contained folder [infra/vps/services/buildkit](../../infra/vps/services/buildkit/): `service.yaml` (the
  catalog entry: role `starci`, service `buildkit`, kind `host-compose`), `compose.yaml` and `buildkitd.toml`. The image is pinned by
  digest in `contexts/stack/pins.yaml` `images.buildkit`; `buildctl` of the same release is pinned by its tarball's sha256 in
  `service.yaml`. `cli/src/core/infra/buildkit.ts` renders and plans it; the host roles deploy it with `buildkitUpPlan`, roll it back
  with `buildkitDownPlan` and check it with `buildkitDoctorScript` + `readBuildkitDoctor`.
- **Host compose, not a Swarm stack**: rootless buildkitd needs `seccomp=unconfined` and `apparmor=unconfined` (BuildKit's
  docs/rootless.md), which a Swarm service cannot take. It runs `--oci-worker-no-process-sandbox`, so `/proc` stays masked
  (`systempaths=unconfined` is refused). `cpus` 6, `mem_limit` and `memswap_limit` 32G (a Next.js build reaches 6 GB, and parallelism 4 may run several) and `pids_limit` sit under the box's app reserve (infra/vps/policy.yaml
  `services.capacity`, `judgeBuildkitCapacity`); the cache lives on its own volume with `maxUsedSpace` 100GB (the successor of
  keepStorage). The render refuses privileged, an engine socket, host namespaces, added capabilities or devices, published ports, a
  root user and missing limits (BUILDKIT_RENDER_UNSAFE). Rollback is `docker compose -p buildkit down`: no app stack is touched
  and the cache volume stays.
- **The preflight** reads the kernel first: `user.max_user_namespaces`, `kernel.unprivileged_userns_clone` and, on Ubuntu 24.04 and
  later, `kernel.apparmor_restrict_unprivileged_userns` (it must be 0 for rootlesskit; changing it is a host security setting, so the
  step stops and names it).
- **Transport: ssh, no open port.** buildkitd listens only on `/run/starci-buildkit/buildkitd.sock` (the folder made at every boot by
  systemd-tmpfiles, a default ACL giving the group `starci-build` the socket). systemd before 240 (EL8's 239) refuses a
  tmpfiles owner no account holds, so when uid 1000 has none the step gives it the locked, shell-less system account `starci-buildkitd`. Clients use BuildKit's ssh helper, which runs
  `buildctl dial-stdio` on the server as the user `starci-build`: not in the docker group (it can never reach the Docker socket or a
  prod container), password locked, its `authorized_keys` owned by root. Every line there is
  `restrict,command="/usr/local/bin/starci-build-gate",no-pty,no-port-forwarding,...` and the gate admits exactly `buildctl dial-stdio`
  to that socket, nothing else. `starci vps build-key` alone manages the lines, one per repository; `vps grant` never touches them.
- **CI**: an app opts in with `ci.imageBuilder: remote` in `.starcistacks/application-stacks.yaml` (default `runner`, so every other app
  renders unchanged). Each image job then writes the repository's key and pinned known_hosts, runs `docker buildx create --name
  starci-remote --driver remote ssh://starci-build@<host>` and bootstraps it within 60 s; on any failure it prints
  `remote builder unreachable, building on the runner` and the hosted runner's builder builds. The cache stays as declared. A
  build for another architecture than linux/amd64 stays on the runner.
- **Dev**: `starci app stack build --env <env> --builder-host <ssh destination> [--push] --execute` (or `STARCI_BUILDER_HOST`) creates
  or reuses the same `starci-remote` builder from this machine and builds there; `--load` brings the images back over the connection,
  `--push` goes from the builder to ghcr with the operator's docker credentials forwarded per build, so nothing is stored on the
  server. The destination is an ssh alias or host this machine reaches with its own key; resolving a machine name of settings.yaml to it
  belongs to the host roles.

## Doors under the owner's domain

The UI (`--to ui`) and SSH (`--to ssh`) always go through the server's Cloudflare tunnel, so no admin port is public; put a
Cloudflare Access application (Zero Trust > Access > Applications, self-hosted, the UI's name, the owner's identity) in front of
the UI once its name answers. An app service (`--to <service>:<port>`) goes the way the server's file picks (`ingress.mode`):

- **tunnel** (default): one remotely managed Cloudflare tunnel per server (`starci-vps-<id>`), made on the first `domain add`, its
  run token sealed in `.config/vps/servers/<id>.enc.yaml` and handed to a `starci-tunnel` cloudflared swarm service as a swarm secret
  (`--token-file`), never an environment value. `domain add` adds the ingress rule and a proxied CNAME to
  `<tunnel id>.cfargotunnel.com`. The same pattern as the host stack's tunnels ([host.md](host.md), `infra/host/stack/tunnel.yaml`),
  but remotely managed so the CLI writes the rules through the API.
- **edge**: `vps edge up` runs Traefik as a swarm stack on 80/443 of the box; `domain add` makes a DNS-only A record to the server's
  edge address and puts the Traefik labels (router rule, websecure entrypoint, resolver, port) on the service, joining it to the `edge` network.
  Traefik gets and renews the certificate itself by ACME DNS-01 through Cloudflare.

**The edge address** is where every edge name's A record points: the server file's `ingress.edgeAddress`, else its `host`. A box with
several addresses whose Traefik binds only one of them (an adopted proxy, while the host's own web server keeps 80/443 on the login
address) names that one, or every edge name lands on the other web server. `starci vps edge address <id>` prints it beside the addresses
Traefik really publishes 443 on; `vps edge address <id> <ip> --execute` writes it, refused when Traefik does not answer there; then
`domain add` again re-points an existing name. `vps doctor` on an edge server is red when Traefik does not bind the edge address, or when
a name Traefik routes under the owner's domain has an A/AAAA record (read from Cloudflare) at an address Traefik does not listen on.

**The Cloudflare token.** In the dashboard, My Profile > API Tokens > Create Custom Token, with exactly the scopes of
infra/vps/policy.yaml `ingress.tokenScopes`: Zone / DNS / Edit and Zone / Zone / Read on the zone starci.org (Traefik's DNS-01 reads the zone), and
Account / Cloudflare Tunnel / Edit on the owner's account (the tunnel). Zone Resources: Include, Specific zone, starci.org. Then
`starci vps cloudflare set-token --account <account id> --execute` reads it masked, verifies it and seals it to the owner key in
`.config/vps/cloudflare.enc.yaml` (gitignored); it is never written to secret.env and never printed. On an edge server the token also
lives as a swarm secret the Traefik container reads as CF_DNS_API_TOKEN_FILE.

## Who may run what

The acting verbs require `roles: owner`. The read-only `vps list` and `vps doctor`
both open the sealed logins with the owner key, so they work only where SOPS_AGE_KEY is.
