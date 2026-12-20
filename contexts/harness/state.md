# Where state lives and how a project is found

## Where state lives

The harness stores policy, configuration and runtime state in separate directories.

- **`ops/`** (git-tracked) holds shared policy, catalogs, and templates (`ops/*.yaml`, `ops/vps/server.example.yaml`,
  `ops/host/stack/`, `ops/vps/{monitor,ci,services}/`). No installation-private setting or sealed envelope lives here.
- **[`.config.example/`](../../.config.example/)** holds the tracked defaults for `routing.yaml`, `liveness.yaml`, `slots.yaml`,
  `resources.yaml`, `formula/heavy.yaml` and `formula/tasks.yaml`. The CLI loads each default and then applies the matching
  private file when present. Nested mappings merge by key. A local list replaces the entire default list
  ([runtime-config.ts](../../cli/src/harness/runtime-config.ts)).
- **`.config/`** (git-ignored) holds all installation-private configuration and sealed envelopes ([host.md](host.md#host-settings)):
  - `.config/settings.yaml` (`schema: starci/machines`: `host`, `machines`, `devSync`, `ciWatch`),
  - overrides for this installation at the relative paths listed above,
  - `.config/vps/<id>.yaml` (install and placement declaration);
  - `.config/vps/servers/<id>.yaml` (server inventory) and `.config/vps/servers/<id>.enc.yaml` (the one sealed envelope per server or machine);
  - `.config/vps/cloudflare.enc.yaml` (sealed Cloudflare API token).
- **`.runtime/`** (git-ignored) holds disposable runtime state, SQLite ledgers, caches, and logs (`machine.sqlite`, `projects/`,
  `cache/`, `local-registry/`, `models/`, `locks/`, `slots/`, `uat/`, `*.log`) — never private configuration or sealed envelopes.

- **Harness state** lives under the runtime root (this checkout, or the folder of an installed `starci-harness`
  package) in `.runtime/`, git-ignored: `machine.sqlite` for the
  host (the ledger registry, provider health, every project's Supervisor and the package edits handed to Debug) and
  `projects/<ledger_id>/` for each repository's `runtime.sqlite`, coordinator briefs, contracts, outputs, preserved work,
  the prior-work store (`prior/<sha256>.patch`) and the worktrees the harness makes for the project's workflows, Ops
  and workers (`worktrees/`). Package edit branches live in worktrees under the harness checkout's `.claude/worktrees/`
  (`starci pkg branch`), never in its main checkout. Every one of them is removed when its owner's work ends
  ([contexts/authority/README.md](../authority/README.md) "Worktrees").
  `STARCI_LOCAL_ROOT` replaces the whole state base and `STARCI_PROJECTS_ROOT` only `projects/`; under `npx`, whose
  package folder is a cache, `STARCI_LOCAL_ROOT` is what keeps the ledgers.
- **App stack state** (`@starci/hfs`: a dev environment's processes, logs, receipts and bind-mounted data under
  `stack/<project>/<env>/<stack>/`, its `machine.sqlite` and blob store) lives under the same kind of base, owned by `starciLocalRoot`
  in `packages/hfs/runtime/engine/runtime-root.mts`: `STARCI_LOCAL_ROOT`, else a checkout's `.runtime/`, else, for a copy an
  install placed below a `node_modules` folder, the per-user base `installedStateBase`
  (`$XDG_STATE_HOME`, else `~/.local/state`, then `starci-harness/state`, on Windows too). Never inside a package, so
  `npm ci` never deletes a running stack's data, and never under `%LOCALAPPDATA%`: an MSIX-packaged app (the Claude desktop app
  and every agent it starts) writes each new file under AppData into its own `Packages/<package>/LocalCache`, so its processes
  and the host's (a terminal, Docker) would see two different bases.
  `cli/src/harness/ledger.ts` owns every one of these paths; [cli/README.md](../../cli/README.md) "The harness inside the
  CLI" lists their tables.
- **Product Work** lives in the app repository's `.starciwork/` (the product's concepts, the brand, `workspace.yaml`;
  [project/work.md](../project/work.md)), committed with the app. The harness never writes its state there, never ignores it and never
  strips it from a candidate: a docs task names a scope inside it as its allowPaths (`.starciwork/concepts`), and only the whole
  tree as an `allowPaths` entry is refused, as `.` is.

## How a project is found

A ledger belongs to a git repository, identified by its git common dir (`git rev-parse --git-common-dir`), so every
linked worktree of one repository shares one ledger. The host registry, `machine.sqlite` table `ledgers`, maps the
common dir to a `ledger_id` (`<main checkout name>-<hash>`), minted on the first writing verb; read verbs create
nothing. A folder outside git has a ledger of its own, keyed by its path.

A project is the repository that owns the Work (`.starciwork`) together with the side repositories whose `hfs.json`
names it as `work.root` (the sides its `workspace.yaml` lists); a repository with no Work that names none is a project
of its own. `projectOf` in `cli/src/harness/work.ts` is the one rule, read from the folder's main checkout through
`locateWorkRoot`, so any checkout or workflow worktree of any of its repositories resolves to the same project. A
project's key is the Work-root repository's `ledger_id`, and the project has one Supervisor (cli/README.md "Seats as a
tree"). No binding file is read: an app carries no copy of the harness, no `.workspaces` mapping and no ledger.

The nearest `hfs.json` (searched up to the repository root) says what the tree is: `kind` (`runtime` or an app), and the
`policy` profile its gates run under (`policy/quality.yaml` owns the profiles and the default
of each kind). This repository's own [hfs.json](../../hfs.json) declares the runtime.

An app driven by the harness points its agents here from its own `AGENTS.md` or `CLAUDE.md`, with the absolute path of
this checkout; a machine with no checkout runs the published package instead:

```text
Before planning or editing, read <harness>/contexts/README.md and follow its load order. Run the harness as
`node <harness>/cli/dist/main.js` (or `starci` when linked); with no checkout on this machine, run
`npx starci-harness <verb>` with STARCI_LOCAL_ROOT set, and read the contexts through `npx starci-harness contexts search`.
Harness state lives under <harness>/.runtime (or STARCI_LOCAL_ROOT), never in this repository; this repository's
.starciwork/ is product Work only.
```

When you delegate or change directory, pass the harness path and the project root on explicitly: a task opened in
another folder does not inherit them.
