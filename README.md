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
It also ships what an agent has to know to write StarCi code and screens: one short page for each job.

This repository is public: it tracks no secret, and CI reads its tokens from GitHub secrets only.

Start with [AGENTS.md](AGENTS.md), which names the page of each job; to change this repository, [CONTRIBUTING.md](CONTRIBUTING.md).

## Install

Use Node 24 and Git. Install `gh` for CI queries and Docker for browser tests.

```sh
npx starci-harness explain        # run it once, nothing installed
npm i -g starci-harness           # or put `starci` and `starci-harness` on the PATH
```

The npm package `starci-harness` carries the built CLI with its `infra/` and `contexts/`.
Harness state goes to the package's own `.runtime/` unless `STARCI_LOCAL_ROOT` names a state base; under `npx`, whose package folder is a cache, set it.

## Quick start

```sh
npx starci-harness host doctor                  # the tools and services of this machine
npx starci-harness explain lane                 # lane commands and flags
```

## How it works

Three parts, one job each:

- [contexts/](contexts) is **read**: one page for each job, holding only what goes wrong though every check passes. [AGENTS.md](AGENTS.md) names the page.
- [cli/](cli/README.md) is **called**: the steps that need an order, a lock or a refusal.
- [packages/](packages/README.md) **enforce**: components, types and lints that refuse what is wrong, and ready parts to build from.

## The parts

| folder | holds |
|---|---|
| [cli/](cli/README.md) | the `starci` command (npm `starci-harness`), one TypeScript source: core verbs, the harness verbs and the app verbs |
| [contexts/](contexts) | the pages an agent reads |
| [packages/](packages/README.md) | the packages apps install from npm, one line each in its README |
| [example/](example/README.md) | one small app that runs, to look at and to test the packages with |
| `infra/`, [charts/](charts/README.md) | what is put on a machine: roles, host services, server stacks, Helm charts |
| [.config.example/](.config.example/) | host settings and resource defaults with private overrides in `.config/` |
| [images/](images/README.md) | canonical Dockerfiles for service images built from pinned fork source, with their build contexts and published provenance |
| `skills/` | doors a person calls by name, each leading to a page |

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
