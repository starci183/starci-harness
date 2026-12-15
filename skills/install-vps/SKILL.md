---
name: install-vps
description: >-
  Install or repair a managed VPS the StarCi way: read the server's one file .config/vps/<id>.yaml and the box's facts
  (`starci vps scan <id>`), then call the `starci vps` primitives (vps bootstrap, vps install <component>, vps swarm init,
  host up --host), each a dry run first and --execute only with the owner's yes, and end with `vps verify <id>` green.
  Use on an explicit /install-vps <id> request, or when the owner asks to "cài VPS", "dựng server", "sửa server" or install the
  harness stacks (Traefik, monitoring, BuildKit, runners) on a box.
disable-model-invocation: true
triggers: [user]
---

# Install a VPS

`/install-vps <id>` is how an agent installs or repairs a VPS (AGENTS.md "Skills"; contexts/harness/managed-vps.md "Install from
one file"). The harness reads context and calls the CLI: the file says what the box runs, `vps scan` says what is on it, and the
primitives below change it. Each primitive is idempotent, prints its plan (and its rollbacks) as a dry run, and changes the box
only with `--execute`.

**`starci vps` is the only way to run anything on a server.** Use a primitive when one exists. When none fits, write the script to a
file and run it with `starci vps exec <id> --script <file>` (a dry run prints it; `--execute` runs it as root over the sealed login,
streams its output and logs it in `.runtime/vps-exec.log`). Never raw ssh, never an ad-hoc script of your own outside the harness. A
custom script that repeats becomes a primitive in a lane.

`starci` is `node <runtime root>/cli/dist/main.js`, run from the harness checkout (it holds the gitignored inventory
`ops/vps/servers/<id>.yaml` + `<id>.enc.yaml` and the owner key the primitives log in with).

## The principle: coexist, never refuse

The harness cares only about the stacks it installs. Whatever else runs on the box (DirectAdmin or another panel, nginx on 80/443,
CSF or another firewall, a Docker engine, k3s) is never a reason to stop: adopt it, live beside it, or install the missing piece.
The goal is that the file's `verify` URLs answer 200.

## The primitives

| command | does |
|---|---|
| `starci vps scan <id>` | the box's facts, read-only |
| `starci vps doctor <id>` | the box judged against ops/vps.yaml, read-only |
| `starci vps bootstrap <id>` | ops user, sshd, firewall ports, intrusion guard, Docker; adapts to what else is there |
| `starci vps install docker <id>` | Docker, through bootstrap (it adopts an engine already there) |
| `starci vps install edge <id> [--ip <addr>]` | Traefik on 80/443 (`vps edge up`), then its secondary address (`vps edge address`) |
| `starci vps install monitor <id>` | the monitoring stack (`vps monitor up`) |
| `starci vps install buildkit <id> [--repo <r>]...` | the remote BuildKit on in settings.yaml, `host up`, a build key per repository |
| `starci vps install runners <id> --repo <r>... [--count <n>] [--label <l>]...` | the GitHub runners on with their settings, `host up` |
| `starci vps install k3s <id>` | refused: k3s is declared, not built (a lane of its own) |
| `starci vps swarm init <id>` | a one-manager swarm and the edge network |
| `starci host up --host <id>` | every missing service of the machine's roles, each with its rollback; running ones adopted |
| `starci vps plan <id> [--app <checkout>]...` | offline platform, addon, runner and VM budget, one app checkout per flag |
| `starci vps verify <id>` | declarative checks and HTTPS probes |
| `starci vps exec <id> --script <file>` | the escape hatch, as above |

## 1. The file

- Use the private `.config/vps/<id>.yaml`. Initialize the directory with `starci config init` (preview first), then import a reviewed file with
  `starci vps import <id> --from <config-folder>` (add `--execute` to create it). Keep this directory out of git.
- Start offline with `starci vps plan <id> --app <checkout>` for all participating checkouts. Include unrelated reservations via
  `--reserved cpus,memoryGiB,diskGiB`. Reconcile the result with the scan, disk usage and existing assignments before any change.
  A passing plan gives no authority to allocate resources. An omitted app or disabled addon never requests removal.
- Compare every addon with its named platform and deployed limits. Use the owner verb for the component. Legacy role writes do not
  implement per-repository labels or counts. Never collapse several projects into a machine-wide runner setting.
- `starci vps verify <id>` validates the local file and probes declared HTTPS URLs. Missing or invalid declarations are refused.
- No inventory entry yet (`VPS_SERVER_UNKNOWN` or a login refusal): the owner runs `starci vps add <id> ...` (managed-vps.md "Keys,
  never passwords"). Never ask for or type a password or a key.
- Change what the box should run in the file, never on the box.

## 2. The facts

`starci vps scan <id>` prints, read-only: the OS, a control panel, the non-Docker listeners on 80/443, the firewall with its open TCP
ports (CSF's `DOCKER` too), Docker and the swarm, k3s, cgroup, the addresses Traefik answers 443 on, the remote BuildKit's keys, and
from the server file its ssh port, ingress mode and edge address with the Docker pin. `starci vps doctor <id>` judges the same box
against ops/vps.yaml when you need a verdict.

## 3. Facts to primitives

Read each line of the scan against the file and pick the primitive. Run the primitives in this order; skip one whose fact is already
right.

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

## 4. Dry run, then execute with the owner's yes

Run each chosen primitive without `--execute` first and read its plan. Show the owner the scan's relevant lines and the numbered
commands, and ask one yes/no for that box. Only on a yes for this run, run them again with `--execute`, in order, and stop at the
first that fails (report its output; its plan printed the rollback). A box live with customers (sv-hk-1: DirectAdmin) is never
executed without that yes.

For a guest already reached through a sealed deployment login, use `vps exec <host> --script <file> --guest-member <unit>/secrets/vps-ci.enc.yaml --guest-ip <ip>`.
Check the exact IP against the unit runbook, review the script and its digest in the dry run, and use the same arguments with `--execute`.
The managed host opens the existing transport on that server. The guest receives only the reviewed script as its pinned deployment user.
Keep the unit's deployment, credential and cutover rules. This path grants no extra rights and does not accept `--stdin-env`.

## 5. Verify

`starci vps verify <id>` checks the file and each declared HTTPS URL. With an empty list it checks configuration alone. Then
`starci host status --host <id>` and `starci vps doctor <id>` read the box back. Report each primitive's outcome and each URL's answer;
a red result is reported as red.
