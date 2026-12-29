# StarCi harness

[Explore the task CRUD example](example/README.md) with its GraphQL API, web app and scaffold. Copy it into a separate repository before installing dependencies.

[![CI](https://github.com/starci183/starci-harness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/starci183/starci-harness/actions/workflows/ci.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=starci183_starci-harness)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=coverage)](https://sonarcloud.io/summary/new_code?id=starci183_starci-harness)
[![Bugs](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=bugs)](https://sonarcloud.io/project/issues?id=starci183_starci-harness&types=BUG)
[![Vulnerabilities](https://sonarcloud.io/api/project_badges/measure?project=starci183_starci-harness&metric=vulnerabilities)](https://sonarcloud.io/project/issues?id=starci183_starci-harness&types=VULNERABILITY)
[![npm](https://img.shields.io/npm/v/starci-harness)](https://www.npmjs.com/package/starci-harness)
[![Node](https://img.shields.io/badge/node-%3E%3D24-brightgreen)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

StarCi provides a CLI for editing and checking apps in isolated Git worktrees, operating hosts and publishing releases.
It also ships the coding and UI conventions; [contexts/index/main.md](contexts/index/main.md) says what to read for each task.

This repository is public: it tracks no secret, and CI reads its tokens from GitHub secrets only.

Start with [what to read for a task](contexts/index/main.md); to change this repository, [CONTRIBUTING.md](CONTRIBUTING.md).

## Install

Use Node 24 and Git. Install `gh` for CI queries and Docker for browser tests.

```sh
npx starci-harness explain        # run it once, nothing installed
npm i -g starci-harness           # or put `starci` and `starci-harness` on the PATH
```

The npm package `starci-harness` carries the built CLI with its `infra/` and `contexts/`.
Harness state goes to the package's own `.runtime/` unless `STARCI_LOCAL_ROOT` names a state base
([contexts/harness/state/base.yaml](contexts/harness/state/base.yaml)); under `npx`, whose package folder is a cache, set it.

## Quick start

```sh
npx starci-harness host doctor                  # the tools and services of this machine
npx starci-harness explain lane                 # lane commands and flags
```

## How it works

An agent starts at [AGENTS.md](AGENTS.md). A task is cut into stages; a stage has its flows, and a hook round them when it changes files:

- [flows/](flows) say how each kind of job is done: what must be known, the steps, their commands.
- [hooks/](hooks) say how a stage that changes files is opened and closed: a change gets a [worktree of its own](hooks/worktree.yaml), a small one is made [in the dev checkout](hooks/small.yaml), and both are checked on their way to dev.
- [contexts/](contexts/index/main.md) hold the rules, one question a file, and name no command.
- [cli/](cli/README.md) holds the commands, each a small tool.

## The parts

| folder | holds |
|---|---|
| [cli/](cli/README.md) | the `starci` command (npm `starci-harness`), one TypeScript source: core verbs, the harness verbs and the app verbs |
| `contexts/machine/host-stack/what.yaml` | what is put on a machine: roles, host services, the addon catalog and the server stacks |
| [.config.example/](.config.example/) | host settings and resource defaults with private overrides in `.config/` |
| [contexts/lane/data/](contexts/lane/data) | the numbers and lists code reads: banned loosening markers, the secret scan, the CI that is waited for, a UAT run, a hotfix |
| [contexts/](contexts/index/main.md) | how StarCi app code and UI are written: app shape, stack, code patterns, grammars, UI rules, vendor parity |
| [packages/](packages/README.md) | the packages apps install from npm, one line each in its README |
| [images/](images/README.md) | canonical Dockerfiles for service images built from pinned fork source, with their build contexts and published provenance |
| [flows/](flows) and [hooks/](hooks) | the order of steps and their commands: a job, and what a stage opens and closes |
| `skills/` | doors called by name, each leading to a flow |

## Build from source

```sh
cd cli
npm ci              # installs and builds cli/dist
node dist/main.js host doctor
```

Run the CLI as `node <checkout>/cli/dist/main.js`, or `npm link` inside `cli/` to put `starci` on the PATH. Harness
state goes to `<checkout>/.runtime/` (git-ignored).

## Commands

`starci explain` lists the commands of the working directory with their flags, effect and json schema (`--json` for machines);
`starci explain <word>` filters them. Every effect is dry until `--execute`. An app sees every command but the runtime's own.

## License

[MIT](LICENSE). Security reports go through [SECURITY.md](SECURITY.md); changes are listed in [CHANGELOG.md](CHANGELOG.md).
