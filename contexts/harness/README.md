# Harness

How the harness and the machines it runs on work. Read [rules.md](rules.md) first, then the file of your question.

| file | holds |
|---|---|
| [rules.md](rules.md) | the hard rules every role and task holds |
| [cli.md](cli.md) | the structure of the CLI: where a command lies, tool or orchestrator, who imports whom, no command that only reads, how a command is added (HARNESS-CLI-1..10) |
| [state.md](state.md) | where harness state and product Work live, how a project is found, the bootstrap an app carries |
| [run-ledger.md](run-ledger.md) | what a monitor reads of the heavy runs: the table `runs`, its states, how a true `running` is told from a stale one, queries, the log file of a run, and what never reaches a public page |
| [check-cache.md](check-cache.md) | the harness repository's own committed check cache (`.cache/check/`): its key, who reuses it (lane gate, full gate, CI), forged records and the nightly verify |
| [capabilities.yaml](capabilities.yaml) | each capability of the harness (checking, git, install, publish, cache) with its one owner module and the reimplementations still to fold in (PROJECT-LINT-7) |
| [host.md](host.md) | the host environment: how a process is spawned on Windows and from Devin, the host stack, the host services every app reaches (embeddings), Docker's disk (anonymous volumes, the sweep, compacting the WSL vhdx), and the file tools that bite |
| [managed-vps.md](managed-vps.md) | the owner's managed VPS fleet (`starci vps`, infra/vps/policy.yaml): only the stacks it installs, bootstrap beside a panel, the managed layer and a project's deploy access, keys never passwords, the gitignored inventory, doors under the owner's domain (tunnel, Traefik) |
| [host-config.md](host-config.md) | the host file of an app (`.starcistacks/hosts/<host>.yaml`): platforms and addons, `starci host plan|apply|status <host>`, validation codes, secrets made on the host, the providers |
