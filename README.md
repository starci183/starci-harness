# StarCi harness

[![CI](https://github.com/starci183/starci-harness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/starci183/starci-harness/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=starci183_starci-harness)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=coverage)](https://sonarcloud.io/summary/new_code?id=starci183_starci-harness)
[![Bugs](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=bugs)](https://sonarcloud.io/project/issues?id=starci183_starci-harness&types=BUG)
[![Vulnerabilities](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=vulnerabilities)](https://sonarcloud.io/project/issues?id=starci183_starci-harness&types=VULNERABILITY)
[![npm](https://img.shields.io/npm/v/starci-harness)](https://www.npmjs.com/package/starci-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

StarCi provides a CLI for editing and checking apps in isolated Git worktrees, operating hosts and publishing releases.
It also ships the coding and UI conventions that `starci contexts search` looks up.

This repository is public: it tracks no secret, and CI reads its tokens from GitHub secrets only.

Start with [the load order](contexts/README.md), [authority](contexts/authority/README.md) and [contribution rules](CONTRIBUTING.md).

## Packages

Every package is published to [npm](https://www.npmjs.com/org/starci) by CI when its jobs on main are green (the repository's GitHub Packages list stays empty by design). The badges read the version npm serves now.

| Package | Version | What it is |
|---|---|---|
| [`starci-harness`](https://www.npmjs.com/package/starci-harness) | [![npm](https://img.shields.io/npm/v/starci-harness)](https://www.npmjs.com/package/starci-harness) | the `starci` CLI |
| [`@starci/grammar`](https://www.npmjs.com/package/@starci/grammar) | [![npm](https://img.shields.io/npm/v/@starci/grammar)](https://www.npmjs.com/package/@starci/grammar) | React components and compositions with packaged visual DNA |
| [`@starci/eslint-grammar-common`](https://www.npmjs.com/package/@starci/eslint-grammar-common) | [![npm](https://img.shields.io/npm/v/@starci/eslint-grammar-common)](https://www.npmjs.com/package/@starci/eslint-grammar-common) | lint rules for the Common Grammar contracts, shared by every grammar |
| [`@starci/eslint-grammar-core`](https://www.npmjs.com/package/@starci/eslint-grammar-core) | [![npm](https://img.shields.io/npm/v/@starci/eslint-grammar-core)](https://www.npmjs.com/package/@starci/eslint-grammar-core) | lint entry for the core Grammar |
| [`@starci/eslint-grammar-offset-pop`](https://www.npmjs.com/package/@starci/eslint-grammar-offset-pop) | [![npm](https://img.shields.io/npm/v/@starci/eslint-grammar-offset-pop)](https://www.npmjs.com/package/@starci/eslint-grammar-offset-pop) | lint rules for the Offset Pop Grammar |
| [`@starci/eslint-canon-fe`](https://www.npmjs.com/package/@starci/eslint-canon-fe) | [![npm](https://img.shields.io/npm/v/@starci/eslint-canon-fe)](https://www.npmjs.com/package/@starci/eslint-canon-fe) | front-end lint canon (TypeScript, Next.js) |
| [`@starci/eslint-canon-be`](https://www.npmjs.com/package/@starci/eslint-canon-be) | [![npm](https://img.shields.io/npm/v/@starci/eslint-canon-be)](https://www.npmjs.com/package/@starci/eslint-canon-be) | back-end lint canon |
| [`@starci/stylelint-canon`](https://www.npmjs.com/package/@starci/stylelint-canon) | [![npm](https://img.shields.io/npm/v/@starci/stylelint-canon)](https://www.npmjs.com/package/@starci/stylelint-canon) | CSS lint canon |
| [`@starci/hfs`](https://www.npmjs.com/package/@starci/hfs) | [![npm](https://img.shields.io/npm/v/@starci/hfs)](https://www.npmjs.com/package/@starci/hfs) | the app command: scaffold, check, sync |
| [`@starci/ai-router`](https://www.npmjs.com/package/@starci/ai-router) | [![npm](https://img.shields.io/npm/v/@starci/ai-router)](https://www.npmjs.com/package/@starci/ai-router) | router for OpenAI-compatible calls across keys, models, providers |
| [`@starci/event-stream`](https://www.npmjs.com/package/@starci/event-stream) | [![npm](https://img.shields.io/npm/v/@starci/event-stream)](https://www.npmjs.com/package/@starci/event-stream) | Server-Sent Events client for browsers and Node |
| [`@starci/heroicons`](https://www.npmjs.com/package/@starci/heroicons) | [![npm](https://img.shields.io/npm/v/@starci/heroicons)](https://www.npmjs.com/package/@starci/heroicons) | custom Heroicons-compatible icons |
| [`@starci/jest-preset`](https://www.npmjs.com/package/@starci/jest-preset) | [![npm](https://img.shields.io/npm/v/@starci/jest-preset)](https://www.npmjs.com/package/@starci/jest-preset) | jest config for Nest back ends |
| [`@starci/test-world`](https://www.npmjs.com/package/@starci/test-world) | [![npm](https://img.shields.io/npm/v/@starci/test-world)](https://www.npmjs.com/package/@starci/test-world) | shared e2e library for back ends |
| [`@starci/tsconfig`](https://www.npmjs.com/package/@starci/tsconfig) | [![npm](https://img.shields.io/npm/v/@starci/tsconfig)](https://www.npmjs.com/package/@starci/tsconfig) | TypeScript configs |
| [`@starci/prettier-config`](https://www.npmjs.com/package/@starci/prettier-config) | [![npm](https://img.shields.io/npm/v/@starci/prettier-config)](https://www.npmjs.com/package/@starci/prettier-config) | the Prettier config |

## Install

Use Node 24 and Git. Install `gh` for CI queries and Docker for browser tests.

```sh
npx starci-harness explain        # run it once, nothing installed
npm i -g starci-harness           # or put `starci` and `starci-harness` on the PATH
```

The npm package `starci-harness` carries the built CLI with its `infra/`, `ops/`, `policy/`, `contexts/` and the search index.
Harness state goes to the package's own `.runtime/` unless `STARCI_LOCAL_ROOT` names a state base
([contexts/harness/state.md](contexts/harness/state.md)); under `npx`, whose package folder is a cache, set it.

## Quick start

```sh
npx starci-harness doctor                       # host and repository
npx starci-harness explain lane                 # lane commands and flags
npx starci-harness contexts search "how is a back-end exception mapped"
```

## How it works

Read the [coding guide](skills/starci/SKILL.md) and open a [lane](contexts/authority/lanes.md) for each independent change.
Use `starci app check` as you edit an app. Run integration and end-to-end tests on request.
Once the change is ready, `starci lane gate --push --land` checks it and lands it on dev under the repository lock.
The [release procedure](skills/release/SKILL.md) covers promotion to main and publication.

## The parts

| folder | holds |
|---|---|
| [cli/](cli/README.md) | the `starci` command (npm `starci-harness`), one TypeScript source: core verbs, the harness verbs and the app verbs |
| [infra/](contexts/harness/host.md) | what is put on a machine: roles, host services, the addon catalog and the server stacks |
| `ops/` | check presets, hotfix limits and UAT |
| [.config.example/](.config.example/) | host settings and resource defaults with private overrides in `.config/` |
| [policy/](policy/README.md) | the gates: tiers and profiles, canon packages, banned loosening markers, the secret scan |
| [contexts/](contexts/README.md) | how StarCi app code and UI are written: app shape, stack, code patterns, grammars, UI rules, vendor parity |
| [packages/](packages/README.md) | the packages apps install from npm: the canon (ESLint fe and be, stylelint, tsconfig, prettier, jest), the Grammar and its lint families, `hfs`, the shared libraries (heroicons, event-stream, test-world) and the AI pool router |
| [images/](images/README.md) | canonical Dockerfiles for service images built from pinned fork source, with their build contexts and published provenance |
| `skills/` | the agent entry for operating the harness (`skills/starci/SKILL.md`) and the design pass that draws an app's gallery before code (`skills/claude-design/SKILL.md`) |

## Build from source

```sh
cd cli
npm ci              # installs and builds cli/dist
node dist/main.js doctor
```

Run the CLI as `node <checkout>/cli/dist/main.js`, or `npm link` inside `cli/` to put `starci` on the PATH. Harness
state goes to `<checkout>/.runtime/` (git-ignored).

## Verbs

`starci explain` lists the verbs of the working directory with their flags, effect and json schema (`--json` for
machines), generated from each verb's one definition as its `--help` is; `starci explain <word>` filters them and prints each one's flags. Every effect is dry until `--execute`. An app shows every verb but the runtime's own; the runtime and
a folder outside any StarCi tree show every verb. The groups:

| group | for |
|---|---|
| `check`, `release` | scoped gates, CI verdict, release planning and publication |
| `lane` | an app's `dev` landing ([contexts/project/branches.md](contexts/project/branches.md) PROJECT-BRANCH-2): a lane gates and lands itself as ONE squashed commit on `dev` (`lane gate --push --land`: under the dev lock, the newest dev merged in, a fast re-check only when dev moved, never forced), its app's dev checkout is marked for the debounced sync (`dev sync-runner`), each landed lane leaves its outcome in a status file (`lane status`); and a lane worktree is removed only by `lane remove`, which unlinks every junction as a link first |
| `config` | the harness settings: list, get and set a key of the yaml that owns it, validated before it is written |
| `host` | the services of [infra/host/services.yaml](infra/host/services.yaml) and [infra/roles.yaml](infra/roles.yaml) this machine or a managed VPS runs: `status`, `up`, `down`, `install`, `uninstall`, `load`, `guard`, and pure read-only `doctor` (service & embedding-parity probe) |
| `os` | local-host escape hatch: `os exec --script <file>` (owner-only, dry run with sha256 first, `install-guard` enforced, audited in `.runtime/os-exec.log`) |
| `ops` | local-host maintenance: `ops reap` stops orphaned harness runs, and `ops reap --temp` sweeps stale OS temp files safely |
| `connect` | Telegram release alerts ([.config.example/telegram.yaml](.config.example/telegram.yaml)) |
| `uat`, `test` | browser walks in the pinned image and explicitly requested suites |
| `app` | one product repository: what an app declares, its Sonar scope, and the app commands of `@starci/hfs` (scaffold, sync, check, add, emit, coverage, ci, db, secret, stack, release), run in-process with their arguments forwarded as typed (`starci app <verb> --help` prints @starci/hfs's help); a product pins `starci-harness` as its devDependency and its hooks and CI run `npx --no-install starci app ...` |

## CI

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every push and pull request to main and checks only what the
change affects. Its `plan` job measures a pull request from its base and a push to main from the last main commit whose run
succeeded (else its parent), and `starci release affected` names the packages to test, each with the siblings it needs
(including local dependencies) and whether the harness job runs. CI runs one `gates` job per light gate over the whole tree (anatomy, anchor and search-index checks of
`contexts/`, the loosening, secret and shape gates, and `check pins`: the CLI's `@starci` packages at their pins), one `package` job per affected package (install and build its siblings
and itself, its declarations name `.js`, its specs), the `harness` job when `cli/`, `contexts/`, `infra/`, `ops/`, `policy/`
or a package the CLI requires changed (the CLI's typecheck, lint and build), and the Sonar new-code gate. A change under `.github/`, a manual run or an unreadable base checks
everything. The `ci` job is the one required check, green when every job the plan needed passed. A newer push cancels the `ci` run
still going for an older commit, on main too; the new run tests the whole tree. Publication is a separate workflow,
[.github/workflows/publish.yml](.github/workflows/publish.yml), that starts when a `ci` run of a push to main completes and is never
cancelled: it publishes every version not yet on npm whose own jobs were green, from the tarballs the `package` jobs packed after their
specs, then updates CLI pins, tests and publishes the CLI, and pushes that commit ([CONTRIBUTING.md](CONTRIBUTING.md) CONTRIB-20).

## License

[MIT](LICENSE). Security reports go through [SECURITY.md](SECURITY.md); changes are listed in [CHANGELOG.md](CHANGELOG.md).
