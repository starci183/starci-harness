---
name: install-vps
description: >-
  Install or repair a managed VPS the StarCi way, from its one declarative file ops/vps/install/<id>.yaml: run
  `starci vps install <id>` (a read-only probe, a decision table in code, the projected verbs and the verify probes) as a dry
  run, show the owner the findings and the plan, and only on the owner's yes run it again with --execute. Use on an explicit
  /install-vps <id> request, or when the owner asks to "cài VPS", "dựng server", "sửa server" or install the harness stacks
  (Traefik, monitoring, BuildKit, runners) on a box.
disable-model-invocation: true
triggers: [user]
---

# Install a VPS

`/install-vps <id>` is the only way an agent installs or repairs a VPS (AGENTS.md; contexts/harness/managed-vps.md "Install from one
file"). The box is described by one tracked file, `ops/vps/install/<id>.yaml` (schema `starci/vps-install@1`), and changed by one
deterministic verb. You never improvise on a live box: no hand-typed ssh commands, no sequence of verbs of your own, no edit on the
server outside the verb.

`starci` is `node <runtime root>/cli/dist/main.js`, run from the harness checkout (it holds the gitignored inventory
`ops/vps/servers/<id>.yaml` + `<id>.enc.yaml` and the owner key the probe logs in with).

## 1. The file

- Read `ops/vps/install/<id>.yaml`. None yet: write it in a lane (`lane/h-install-<id>`), from the schema and the example of
  contexts/harness/managed-vps.md "Install from one file", and land it before going on.
- The file holds names only. The login is the inventory entry of the same id: none yet means the owner runs `starci vps add <id> ...`
  first (managed-vps.md "Keys, never passwords"); never ask for or type a password or a key.
- `stacks` names `<role>.<service>` of ops/host-roles.yaml; `coexist` says how to live beside what is already there (keep sshd,
  add to the box's firewall, adopt Docker, Traefik on a second address). Change what the box should run in the file, never on the box.

## 2. Dry run

```
starci vps install <id>
```

It probes the box read-only, prints one finding per concern (`adopt`, `coexist`, `own`, `skip` or `stop`, with its case name), the
commands it would run (`vps add|set`, `vps bootstrap`, `vps swarm init`, `host up --host <id>`, `vps build-key add`) and the verify
probes' answers today. A dry run changes nothing and may run any time, on any box.

## 3. A stop

A `stop` (exit 1, no commands) is final for this run. Report its case and detail to the owner word for word. Then:

- the file is wrong for the box (a coexist choice, a missing inventory edge address): fix the file in a lane, dry-run again;
- `unknown`, or a known case the harness cannot do yet: the new case is a lane that adds one row to `INSTALL_TABLE`
  (`cli/src/harness/vps/install.ts`) and its test (`install.test.ts`), gated and landed; then dry-run again with the new CLI.

Never work around a stop on the box.

## 4. Execute, with the owner's yes

Show the owner the findings and the numbered commands of the dry run and ask one yes/no for that box. Only on a yes for this run:

```
starci vps install <id> --execute
```

It runs the commands in order, each as its own `starci` process, stops at the first that fails, and ends with the verify probes
(each URL must answer 200). A box live with customers (sv-hk-1, DirectAdmin) is never executed without that yes. Report the outcome
of every command and each verify answer; a red run is reported as red, with the failing command's output.

## 5. After

`starci vps doctor <id>` and `starci host status --host <id>` read the box back. A later change to what the box runs is an edit of its
file and the same two steps.
