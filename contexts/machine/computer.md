# This computer

It is the owner's, and other sessions work on it. Measure before you change anything: free memory and disk, and what runs, waits or holds a lock (tables `runs`, `heavy_slots`, `lane_locks` of the newest `.runtime/host-*.sqlite`, opened read-only).

Installs, builds, tests, lint, types and containers go through `starci`, which books their memory; a bare `npx tsc` or `docker` books nothing. A waiting command is left to wait.

## Services

```sh
starci host doctor                      # what runs
starci host up <id>                     # or --stack starci; host down <id>
starci vps up local                     # what this machine's roles turn on; then --execute
starci host install --execute           # their schedules, once
```

A role is added with `starci host config set settings.machines.local.roles +<role>` and taken off with `-- -<role>`. Settings are changed with `host config set`, not by editing the file.

## Disk

Each of these first without `--execute`, and read what would go:

```sh
starci lane prune-installs
starci lane gc
starci lane reap --temp
starci lane remove <worktree> --execute   # a landed lane of your own
```

- Delete no folder whose owner you do not know. A recursive delete follows junctions, and `robocopy /MIR` without `/XJ` destroys what a linked `node_modules` points at.
- Never `docker volume prune`: with thousands of volumes the engine stops for hours.
- A named Docker volume is data: no `volume rm`, no `compose down -v` on the dev or host stack without the owner's yes. A throwaway container is removed with `docker rm -f -v`.
- Docker's disk file only grows. The owner compacts it, which stops every container.
- After a full drive Docker stays read-only until it restarts: free space, then ask the owner to restart it.

## Memory and processes

- A run nobody owns holds memory or a lock: `starci lane reap`, then `--execute`. Last resort: `starci lane kill <id>`, then `--execute`, and only what is yours.
- End a process only by a pid you recorded, never by a name like `node`.
- Memory reported short while RAM is free is WSL: `starci vps up local --execute` writes the setting, and it holds after the owner's next `wsl --shutdown`.
- Windows PowerShell writes Vietnamese text broken without `-Encoding utf8`.
- A process that must outlive your session is started through the system (`schtasks`), with its output in a log.

## The dev stack does not follow `dev`

`starci lane pull-runner --status --dir <checkout>` names the reason. Settle it, then the same with `--request`. A dirty checkout is someone's edit: keep it first ([work/lane](../work/lane.md)). Do not sync, install or restart by hand.

## Backups

The computer pulls each app's encrypted dumps and never holds the key that opens one. Do not ask for it, and delete no copy.

```sh
starci host config set settings.machines.local.roles +backup
starci host config set settings.machines.local.settings.backup.pull.from <app>
starci host config set settings.machines.local.settings.backup.pull.to <folder>
starci host backup login --app <app> --execute   # the owner
starci vps up local --execute
starci host backup run --execute
starci host backup                               # the last good copy of each app
```

## A new machine, or no command fits

`starci host config set lanes.root <dir>` writes the first settings; the owner fills `.config/secret.env` from its example. For a step no command covers, write a script and run `starci host exec --script <file>`; `--execute` only on the owner's yes.
