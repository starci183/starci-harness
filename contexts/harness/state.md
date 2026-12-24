# Where state lives and how a project is found

## Where state lives

The harness stores policy, configuration and runtime state in separate directories.

The project ledger is stored under the runtime root: the host store, `.runtime/host-<8 hex>.sqlite`, registers every repository's ledger (table `ledgers`), and
the data of one project lies in `.runtime/projects/<ledger_id>/`.

- **`infra/`, `contexts/lane/data/` and `.config.example/`** (git-tracked) hold shared policy, catalogs, and templates (such as
  `.config.example/vps/server.example.yaml`). No installation-private setting or sealed envelope lives here.
- **[`.config.example/`](../../.config.example/)** shows examples of the built-in defaults in `cli/src/core/config/defaults.ts` for `heavy.yaml`
  and `lanes.yaml`. The CLI loads each default and then applies the matching
  private file when present. Nested mappings merge by key. A local list replaces the entire default list
  ([runtime-config.ts](../../cli/src/core/config/runtime-config.ts)).
- **`.config/`** (git-ignored) holds all installation-private configuration and sealed envelopes (`contexts/machine/settings/files.yaml`):
  - `.config/settings.yaml` (`schema: starci/machines`: `host`, `machines`, `devSync`, `ciWatch`),
  - overrides for this installation at the relative paths listed above,
  - `.config/vps/<id>.yaml` (install and placement declaration);
  - `.config/vps/servers/<id>.yaml` (server inventory) and `.config/vps/servers/<id>.enc.yaml` (the one sealed envelope per server or machine);
  - `.config/vps/cloudflare.enc.yaml` (sealed Cloudflare API token).
- **`.runtime/`** (git-ignored) holds disposable runtime state, SQLite ledgers, caches, and logs (`host-<8 hex>.sqlite`, `projects/`,
  `cache/`, `local-registry/`, `locks/`, `lanes/`, `uat/`, `*.log`) — never private configuration or sealed envelopes.

- **Harness state** lives under the runtime root (this checkout, or the folder of an installed `starci-harness`
  package) in `.runtime/`, git-ignored. `host-<8 hex>.sqlite`, the host store, holds the pool, the runs, the locks, their events, memory samples, the
  host registry and release notifications; the logs of its runs lie in the folder `host-<8 hex>/runs/` beside it. The digits are the fingerprint of the schema: a CLI with another schema has another file, which starts empty,
  and nothing converts one into the other ([cli/README.md](../../cli/README.md#heavy-command-governor)). The store in use is the one written last. `projects/<ledger_id>/` holds per-repository data, its ledger in `project-<8 hex>.sqlite`. Keep [lanes](../authority/lanes.md) outside the repository.
  See [worktree safety](../authority/README.md#worktrees) before cleanup.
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
  `cli/src/shared/state/ledger.ts` owns the state paths.
- **Product Work** lives in the app repository's `.starcistacks/` (the product's concepts, the Master Plan, the brand, its writing rules;
  [project/work.md](../project/work.md)), committed with the app. The harness never writes its state there, never ignores it and never
  strips it from a candidate.

## How a project is found

A ledger belongs to a git repository, identified by its git common dir (`git rev-parse --git-common-dir`), so every
linked worktree of one repository shares one ledger. The host registry, table `ledgers` of the host store, maps the
common dir to a `ledger_id` (`<main checkout name>-<hash>`), minted on the first writing verb; read verbs create
nothing. A folder outside git has a ledger of its own, keyed by its path.

A project is the repository that owns the Work (`.starcistacks`) together with the side repositories whose `hfs.json`
names it as `work.root` (a side kept in a repository of its own); a repository with no Work that names none is a project
of its own. `projectOf` in `cli/src/core/state/work.ts` is the one rule, read from the folder's main checkout through
`locateWorkRoot` so every checkout resolves to the same project. The app carries no copy of the harness or ledger.

The nearest `hfs.json` (searched up to the repository root) says what the tree is: `kind` (`runtime` or an app), and the
`policy` profile it is judged under (`contexts/lane/data/quality.yaml` owns the profiles and the default
of each kind). This repository's own [hfs.json](../../hfs.json) declares the runtime.

An app driven by the harness points its agents here from its own `AGENTS.md` or `CLAUDE.md`, with the absolute path of
this checkout; a machine with no checkout runs the published package instead:

```text
Before planning or editing, read <harness>/contexts/index/main.md whole and open what the line of your task names. Run the harness as
`node <harness>/cli/dist/main.js` (or `starci` when linked); with no checkout on this machine, run
`npx starci-harness <verb>` with STARCI_LOCAL_ROOT set, and read the contexts in the folder of that package.
Harness state lives under <harness>/.runtime (or STARCI_LOCAL_ROOT), never in this repository; this repository's
.starcistacks/ is product content only: the stacks and the Work.
```

When you delegate or change directory, pass the harness path and the project root on explicitly: a task opened in
another folder does not inherit them.
