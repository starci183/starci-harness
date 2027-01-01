# This computer

What runs or holds a lock: tables `runs`, `lane_locks` of the newest `.runtime/host-*.sqlite`, read-only.

Installs, builds, tests, lint, types (`starci npm ci|install|run|exec`) and containers (`starci docker build|up|down -- <args>`) go through `starci`, which records each run, ends one that hangs, and ends its whole tree on Ctrl+C or `lane kill`; a bare `npx tsc` or `docker` has none of that. A command that waits for a lock is left to wait.

## Services

```sh
starci host doctor                      # what runs
starci host up <id>                     # or --stack starci; host down <id>
starci vps up local                     # what this machine's roles turn on; then --execute
starci host install --execute           # their schedules, once
```

A role is added with `starci host config set settings.machines.local.roles +<role>` and taken off with `-- -<role>`. Settings are changed with `host config set`, not by editing the file.

## Disk

```sh
starci lane prune-installs
starci lane gc
starci lane reap --temp
starci lane remove <worktree> --execute   # a landed lane of your own
```

- Delete no folder whose owner you do not know. A recursive delete follows junctions, and `robocopy /MIR` without `/XJ` destroys what a linked `node_modules` points at.
- Never `docker volume prune`.
- A named Docker volume is data: no `volume rm`, no `compose down -v` on the dev or host stack without the owner's yes. A throwaway container is removed with `docker rm -f -v`.
- Docker's disk file is compacted by the owner: it stops every container.
- After a full drive Docker stays read-only until it restarts: free space, then ask the owner to restart it.

## Memory and processes

Slow, and you do not know why: `starci host load`, then [work/coordinate](../work/coordinate.md#processor-and-memory-look-before-you-wait).

- A run nobody owns holds memory or a lock: `starci lane reap`, then `--execute`. Last resort: `starci lane kill <id>` of a run or a lock, then `--execute`, and only what is yours.
- End a process only by a pid you recorded, never by a name like `node`.
- Memory reported short while RAM is free is WSL: `starci vps up local --execute` writes the setting, and it holds after the owner's next `wsl --shutdown`.
- A process that must outlive your session is started through the system (`schtasks`), with its output in a log.

## The dev stack does not follow `dev`

`starci lane pull-runner --status --dir <checkout>` names the reason. Settle it, then the same with `--request`. A dirty checkout is someone's edit: keep it first ([work/lane](../work/lane.md)).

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
