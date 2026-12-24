---
slots: [be.app.cli, be.app.client-cli, be.app.client-cli.package, be.cli, be.client-cli, repo.app-image]
---
# Cli

Where a command line lives: a cli app on nest-commander whose commands sit in its own feature root, laid out as groups and
sub-commands, thin and unit-tested. A back end has one ops cli (`be/apps/cli`, image `<project>/cli`) as the single
image for all cluster one-off and scheduled container jobs (`k8s Job`, `k8s CronJob`, Swarm `replicated-job`):
`migrate`, `bootstrap`, `seed`, `queues prune`, `queues resume`, `data`, sync, cleanup, and operator commands, plus one
client cli for each command line a user installs. That migrations run only through the ops cli is BE-PERSISTENCE-2.

## BE-CLI-1 The one ops cli app boots nest-commander and never serves

Every cluster one-off and scheduled maintenance action (`migrate`, `bootstrap`, `seed`, `queues prune`, `queues resume`,
`data`, etc.) runs in `be/apps/cli`, the only app of kind `cli`, shipped as the `<project>/cli` image and invoked as
`cli <group> <command>` (`k8s Job`, `k8s CronJob`, or Swarm `replicated-job`); it never ships to a user. `main.ts` reads the environment once and calls `CommandFactory.run(AppModule.register(...), {
logger: createNestLogger(logger), errorHandler })`, the error handler printing the failure on stderr and exiting non-zero;
it never turns the logger off, since a provider the root does not compose then ends every command silently, and it never
creates an HTTP app or listens. `app.module.ts` composes the platform modules the commands need and `CliModule`; its env,
options and compose groups follow BE-ARCHITECTURE-2. A client cli (BE-CLI-5) boots the same way.

Why: one image for every operator action gives one place to find, deploy and audit them, and a process that never
listens cannot become an unguarded door.

A command that throws ends the process non-zero: `main.ts` hands `CommandFactory.run` the `serviceErrorHandler`
`createCommandFailureHandler(logger)` of `platform/logging`, which logs the failure and sets `process.exitCode = 1`. The default
handler of nest-commander prints the error and exits 0, and `errorHandler` receives only a wrong command line.

Enforced by: `cli-bootstrap` and `cli-failure` (R148: `BE_CLI_FAILURE_EXIT`), R147, and the boot proof R272.

## BE-CLI-2 Commands are groups and sub-commands under the feature root of their cli app

The ops cli keeps its commands in `src/features/cli/`: `index.ts` (exporting `CliModule`) and `cli.module.ts`. A client
cli keeps its own in `src/features/client-cli/<app>/`: `index.ts` (exporting `<App>Module`) and `<app>.module.ts`. Either
root module imports each group as `<Group>Module.register({})`, and per group the root holds `<group>/<group>.cli.ts` (the
`@Command` listing its `subCommands`, whose own `run` shows help), `<group>/<group>.module.ts` with its definition and
options, and `<group>/subs/<name>.cli.ts` (a `@SubCommand` extending `CommandRunner`), one command per file, each with its
`.cli.spec.ts` beside it. A command reads its flags through its own `@Option`. A cli app composes its own root and no
other. No two command classes of one root share a class name: the starter and `starci app add cli` name a group
`<Group>Cli` and its `run` sub-command `<Group>RunCli`.

Why: the command line `<bin> <group> <command>` maps to one file path, so a command and its spec are found from the name,
and a root per app keeps the commands of one audience out of the build of the other; nest-commander matches a sub-command
by its class name, so two `RunCli` classes make `cli b run` run the action of `cli a run`.

Enforced by: `cli-command-shape`, `unit-test-colocated`, `module-definition-required` (R295),
R45 (an app composes only the root its kind composes).

## BE-CLI-3 A command delegates once and is unit-tested

`run` maps its options and makes one delegating call into the modules (a runner of `platform/database` or a domain
service for an ops command, an integration client for a client command), with no branch, loop, `try` or computation. Its
spec builds it through the testing module with a `mock<T>()` of the delegate and asserts the call and the result. A
command never imports an api feature, and a writing command is safe to re-run or refuses a second run.

Why: an operator action runs against production data, often once, on a path nothing else exercises.

```ts
@SubCommand({ name: "run", description: "Apply the pending migrations" })
/** `cli migrate run`: delegates to the one migration runner. */
export class MigrateRunCli extends CommandRunner {
    constructor(private readonly migrations: MigrationRunnerService) {
        super()
    }

    /** Runs the migrations and propagates their failure. */
    async run(): Promise<void> {
        await this.migrations.run()
    }
}
```

Enforced by: `feature-thin` (R203), `cli-command-shape` (R149), `spec-placement` (R102).

## BE-CLI-4 Only a cli app parses the command line

`nest-commander` is imported only by the cli apps and their feature roots; `process.argv`, `commander`, `yargs` and
`minimist` are imported nowhere.

Why: a flag read in an api `main.ts` is an operator door no review sees and no spec covers.

Enforced by: `cli-owner` (R150).

## BE-CLI-5 A client cli is its own app, published to npm

A command line a user installs and runs on their own machine is an app of kind `client-cli`, declared in `hfs.json` with
the npm package it is published as and the command it installs: `{ "name": "<app>", "kind": "client-cli", "package":
"<npm name>", "bin": "<command>" }`, with `client-cli` among `sides.be.kinds`. It is the client of a server app: its
commands call the server through an integration client (`modules/integrations/<provider>`) and compose platform
capabilities only. It imports no domain, events, queues or projections module, nothing of `platform/database` or of a
persistence folder, no `typeorm`, `@nestjs/typeorm` or `pg`, and no feature of another kind, the ops root `features/cli`
included.

It ships as a package, never as an image: `be/apps/<app>/` tracks no Dockerfile and holds `package.json` (that name, `bin`
`{ "<command>": "dist/apps/<app>/src/main.js" }`, not private, `files` `["dist"]`, a version, its runtime dependencies at
the versions the app root pins) and `tsconfig.build.json` (extends `../../tsconfig.build.json`; `outDir` `./dist`,
`rootDir` `../..`, `files` `["src/main.ts"]`, `include` `[]`), with an optional `README.md`. `npm run build:<app>`, which
the managed templates render, compiles the import closure of its `main.ts` into `be/apps/<app>/dist/`, and the package is
packed and published from `be/apps/<app>` (`npm pack`, `npm publish`); the root `cli`, `migrate`, `start:*` and
`docker:build*` scripts and the images workflow never name it.

A client cli whose users should install one file, with no dependency tree resolved on their machine, declares `"bundle": true` beside
its `package` and `bin`. Its build stays the same (`npm run build:<app>`); `be/apps/<app>/bundle.mts` bundles that output (esbuild over
tsc's JavaScript, which keeps the decorator metadata) into `dist/bundle/<bin>.cjs`, and the manifest's `bin` is `{ "<command>":
"dist/bundle/<bin>.cjs" }`, its `files` hold `dist/bundle`, its `prepack` is `node bundle.mts`, and it lists no runtime `dependencies`
(the bundle carries them; what the script bundles are `devDependencies`). A tracked `bundle.mts` without the declaration is refused.

Why: what reaches a user's machine must hold nothing of the server, so the audience is a kind of app, with its own root,
build and manifest, and the ops commands cannot ride along in its package.

Enforced by: R397 (the declaration, the feature root, the manifest and the build config), `cli-client-boundary` (R398),
R156 (no feature of another kind), R45 (it composes only its own root). That the package lists every dependency its
closure needs, and its publication, are held by review: the harness publishes no app package.

## BE-CLI-6 A client cli installs with one global command and runs by its own name

Every client cli (BE-CLI-5) of every app, present and future, is
installed and run the same way:

| Rule | Shape |
| --- | --- |
| one install command, NestJS style | `npm i -g @starci/<name>` (like `npm i -g @nestjs/cli`); the docs and the app's console show this, never `npx` (at most one footnote) |
| scoped package, short command | the package is scoped to `@starci` for every app: `@starci/nivoos-cli`, `@starci/nivoos-relay`, `@starci/next-relay` and `bin` is a short, unscoped command (`nivoos`, `nivoos-relay`, `starci-relay`), like `@nestjs/cli` installs `nest`; the names are the owner's |
| self-contained | the published package carries no workspace-only dependency: a workspace package it imports is bundled into `dist` or published on its own; every runtime dependency is pinned exactly |
| runtime | `engines.node` `>=22`; `<bin> --version` prints the package version |
| status | `<bin> status` says whether it is set up and connected, in the user's language |
| long-running agent | a cli that keeps a connection open (a relay) also has `<bin> install-service` and `<bin> uninstall-service`: start at login at user level, no admin (Windows Startup or Task Scheduler for the user, macOS launchd user agent, Linux systemd user unit) |
| guide | the app's help holds a page "Cài <tên>" in the user's language: prerequisites, the install command, first use, auto-start, update (`npm i -g <package>@latest`), remove (`npm rm -g <package>`), the common errors; the console's own setup step shows the same commands, copyable, under "Chi tiết kỹ thuật" |
| publishing | dry-runs (`npm pack --dry-run`, `npm publish --dry-run`) are part of the lane; the publish itself, the package name and the npm account are the owner's |

Why: an SME installs once and then types one word; a package that needs the monorepo, or a doc that teaches three ways, breaks on the
customer's machine.

Enforced by: review (the owner's rule); R397 checks the manifest shape.

## BE-CLI-7 A job runs a command of the ops cli

A job, a process the platform starts, runs to the end and removes, is a command of the ops cli (BE-CLI-1), never a new app, a new
`bin` or a second entry point in a worker. A job is a Kubernetes `Job`, a `CronJob`, a Docker Swarm job service
(`replicated-job`), or a child process a worker starts for one unit of work. Call it a job, never "a pod that runs once".

| Rule | Shape |
| --- | --- |
| one entry | the container runs `command: [node, be/dist/apps/cli/src/main.js]` with `args: [<group>, <command>, ...]`; the same line runs on a developer's machine |
| inputs | options with an env fallback (`--build-id` / `BUILD_ID`); nothing is read from a mounted file the chart does not declare |
| result | the exit code: `0` done, a distinct documented non-zero code per failure class; progress on stdout, errors on stderr; the caller reads the job's status and logs, the command reports to no queue and calls no callback |
| narrow root | a command that runs untrusted input (a customer's site build) composes only the modules it needs and boots with only its own env: no database, no queue, no long-lived credential; its inputs and outputs are short-lived signed URLs |
| one path | every mode of the same work (in-process for dev, Job, Swarm job) runs the same command; a mode is a launcher adapter behind one port, never a second implementation |
| durable owner | the thing that asks for the job is a durable queue job of the core (BE-JOBS): it names the platform job deterministically from its own id, so a redelivery joins the running one and never starts a second |
| periodic | a task on a clock that needs no app state in memory is a `CronJob` running a cli command (`queues prune`), not a timer inside the api |
| image | the cli image; a command that needs a toolchain (a site build) uses an image of the same `dist` plus that toolchain, non-root, pinned by digest |

Why: one entry gives one place to find, run by hand and audit every one-off process, and a failure on a customer's
cluster is reproduced by typing the same line locally. A process with no port and no credential has nothing to steal
when the code it runs is hostile.

Enforced by: review; BE-CLI-1's `cli-bootstrap` (R148) holds the entry, BE-CLI-4's `cli-owner` (R150) holds argv.
