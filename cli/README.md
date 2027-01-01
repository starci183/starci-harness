# The starci CLI

The npm package `starci-harness` is the `starci` command: one TypeScript source on `commander`, built with `tsc` into `dist/`, which git never tracks. `npm ci` here builds it. A published
CLI carries its data: the runtime's `infra/`, `contexts/`, `skills/`, the Grammar's contract and the hfs catalog. What a change must pass is in [CONTRIBUTING.md](../CONTRIBUTING.md).

This page says how the CLI is written. What a command does and takes is its own `--help`; when to call it is in [contexts/](../contexts).

**Which CLI judges an app.** An app pins its CLI (`starci-harness` in its `package.json`) and calls that copy: `npx --no-install starci <verb>`. Any other copy writes and demands another version's
templates, rules and pins, so it is refused, `HFS_CLI_HFS_SKEW`; the cure is `npm ci` in the app.

## Source layout

Where a file belongs is [CONTRIBUTING.md](../CONTRIBUTING.md).

```text
src/
  main.ts                 builds the commander program for the tree of the working directory; prints the envelope
  registry.ts             every verb; which verbs a tree offers
  command/<word>.ts       a command of one word: explain, version
  command/<group>/        the commands of one group, directly in it: app, check, contexts, docker, host, lane, npm, release, test, vps
  shared/*.ts             what every command stands on: verb, errors, output, tree, exec, git, role, secrets, workspace
  shared/<module>/        what several groups need, one folder per subject: process, orchestrate, state, config, infra, services, packages, release, ...
```

## The verb standard

What a command may do and call is [CONTRIBUTING.md](../CONTRIBUTING.md); this section is how it is written.

- **One definition.** A verb is one `defineVerb({...})` in its own file, listed in `registry.ts`: path, summary,
  effect (`read`, `local-write`, `host`, `remote`, `publish`), roles, json schema, typed flags and the
  handler. Help (`starci <verb> --help`) and `starci explain` are generated from it, every flag with its help line; no
  YAML or table restates it.
- **One flag dictionary.** A meaning has one spelling in every verb of both layers, the harness verbs and the app verbs
  @starci/hfs parses:

  | meaning | flag |
  |---|---|
  | do it for real | `--execute`. Every effect is dry by default: a generator's write and a remote write (`app ci secret set`, `app ci var set`, `app secret recipients --add/--remove`) included. A generator's dry run reports drift and exits 1 on it, so no verb has a `--check` mode. A verb that only runs the command it names (`npm ci`, `npm install`, `npm run`, `npm exec`, `docker *`, `lane lock`) runs it at once |
  | machine output | `--json`; `--format` only where a second, non-JSON format exists |
  | what kind of work a command is | `--kind <kind>`, only where the command does not say it |
  | seconds to wait | `--timeout <s>`. Every duration is in seconds; `--wait <s>` is only a block-until loop, `--retry <s>` a retry interval |
  | an exact commit | `--sha <sha>`; `--base <ref>` is a comparison base, `--ref <name>` a ref name |
  | a unit `<env>/<stack>` of `.starcistacks` (environment dev, staging or prod; a bare environment when it holds one stack) | `--env <env>/<stack>`, required by every effect verb |
  | the variable holding a database URL | `--db-url-env <NAME>` |
  | variables of the calling shell handed to a child by name | `--pass-env <NAME,...>`; `--stdin-env <NAME,...>` reads their values from stdin |
  | the app or checkout folder | `--cwd <dir>`; `--project <name\|key>` is a registered project |
  | a journey of `.starcistacks/uat/` | `--journey <name>` |
  | an output path | `--out <path>`; `--backup-out` is a deploy's second output |
  | a GitHub repository | `--repo <owner/name>` |
  | a git remote | `--remote <name>` |
  | a justification | `--reason "<text>"` |
  | a status filter | `--status`; `--all` widens a list |
  | a list of values | a repeatable flag or a comma list, both accepted |
  | `app check`'s gates | `--gate <name>`, repeatable; with none every gate runs. `--files <path,...>` narrows a gate to tracked paths, says `PARTIAL` and is no verdict. `--env local\|prod` (default `local`) says whether the findings only a local registry causes are reported or block |

  `--json` and `--cwd` are the CLI's own: a verb that declares a `cwd` flag receives the folder as typed and runs in the
  caller's directory, every other verb runs as if started there.
- **One parser behaviour.** Every verb of both layers reads `--x v` and `--x=v`, a boolean also as `--x=true|false`; a value
  never starts with `--`; a repeated single-value flag is refused, and so is a flag the action does not take, never ignored
  (a read-only action refuses `--execute`); an unknown verb or flag fails with one message and code. A spelling outside the
  dictionary is unknown, and help is generated from the parser tables, so it cannot drift.
- **One name, one object.** A verb name appears twice only where the object differs, which its help says once: `release promote`
  (the harness repository) and `app release push` (an app); `check secrets` and `app check --gate secrets` (`check *` judges the
  harness repository and its packages, `app check` a product app; `check shape-pick` alone runs in an app); `stack backup` (volumes) and `db dump` (the database);
  `stack prune` (Swarm objects) and `stack retire` (old compose projects), `doctor` and `host doctor` (host diagnostics).
- **Which verbs a tree sees.** `locateTree` reads the nearest `hfs.json`. An app sees every verb but the
  runtime's own; the runtime and a folder outside any StarCi tree see every verb.
- **Output.** With `--json` every verb prints one envelope, `{schema, ok, data}`, or
  `{schema: "starci/refusal", ok: false, code, message}`. Exit 0 is done, 1 is refused, red or drift (nothing moved),
  2 is bad usage (an unknown verb or flag included), 3 an effect not armed (a database mutation without its approval). `npm` and `docker`
  exit with the child's own code, 124 past `--timeout`, and print the child's output as it comes: their own summary line goes to stderr. A
  refusal is thrown as `Refusal(code, message)`.
- **The app commands.** `shared/hfs/hfs.ts` runs the `starci app` verbs that `@starci/hfs` implements in-process in the
  app's directory. Such a verb is `forward: true` with one `rest` flag: `main.ts` hands it every argument after its path
  as typed, `--help` included, once the CLI's own `--json` and `--cwd` are taken out, and @starci/hfs owns its flags, their
  parsing and its help. The CLI still does what is its own before it forwards: the role and the harness (its version,
  the caller's role, the age identity), `STARCI_PROFILE_BRANCHES` and `STARCI_PROFILE_GATES` from `branchProfiles` of cli/data/loosening.yaml,
  the green-CI or urgent-record gate of an executed production `app stack deploy`, the install judgement of an executed
  `app release`, and `app secret set --from-host`, which it takes out and resolves. `runHfs` streams hfs's output in human mode (the verb's message is empty) or, under `--json`, passes `--json` to a verb
  that prints a report and carries it in the envelope; the exit code is hfs's, 3 included (a database mutation not
  armed). `command/app/input-bounds.ts` is the package export `starci-harness/input-bounds` an app's codegen loads.
- **Roles.** A verb lists the roles that may run it. They are enforced when `STARCI_ROLE` names the caller's role: a
  role the verb does not list refuses `ROLE_REFUSED`, a value that is no role is usage (`ROLE_UNKNOWN`), and unset
  means not enforced.
- **Host processes** run without a shell (`shared/exec.ts`; npm through the running Node), so no quoting breaks on
  Windows; git goes through `shared/git.ts`.

## Runs

Every process of the CLI that does work (a compiler, a linter, a test run, a build, an install, a container) is started by `run` of `cli/src/shared/process/index.ts` and by no other door;
`starci check spawn-sites` is red for a start that goes around it. Nothing measures, books or waits for memory: a command starts when it is asked for.

- **A row** of `runs` says who started it, in which folder and lane, under which run (`parent_id`) and what it came to; its output is in the log the row names. `starci lane kill <id>` ends
  its process tree. Only `passed` is green. `stopped` is one that was interrupted, killed by its id or out of time; `lost` is one whose processes are both proven gone.
- **Side by side** run half of the cores, at most four and at least one: that many children of one command, the first asked for first, and that many workers of one test run. Two commands know
  nothing of each other. A verb that only calls other runs has a row and takes no turn.
- **A run out of time** neither worked (processor time of its tree) nor printed for its whole budget, however slow the host is: 15 minutes for an install, 10 for a compiler or a linter, and for
  any other kind only what `--timeout` says.
- **The heap** of a node program is 12 GB, unless its caller or the environment names another in `NODE_OPTIONS`.

These are constants of `shared/process/limits.ts`, not settings.

One store per schema: a CLI whose schema differs opens a store of its own, with its own runs and locks, so one lane uses one copy of the CLI at a time.

## Orchestrators

A command is a **tool**, which does one thing, or an **orchestrator**, which names steps and their order and does none of the work: it starts no process, writes no
file and holds no copy of a tool's logic. It hands its steps to `orchestrate` of `cli/src/shared/orchestrate/index.ts`, with `context.call`:

```ts
const results = await orchestrate(
    [
        { id: "prepare", command: "npm run", args: ["codegen"] },
        { id: "lint", command: "npm exec", args: ["--", "eslint", "."], needs: ["prepare"] },
        { id: "build", command: "npm run", args: ["build"], needs: ["prepare"], after: ["lint"] },
    ],
    { call: context.call, label: "app check", cwd: context.cwd, kind: "check" },
)
```

- **A step is a CLI command** as a person would type it. It is called through the registry in the same process (`cli/src/shared/orchestrate/call.ts`), so it costs no second start of the CLI; the
  child it starts is a process of its own, through `run`. What the command line does not say (`STEP_FACTS`: the label of its row, `env`, `timeoutMs`, `workers` and so on) reaches the
  command as `context.step`, and a command that is one child hands it on and answers with `run` beside its data.
- **`after` waits, `needs` demands.** `after` holds a step until those steps ended, whatever they came to, so a red lint does not hide what the build finds. `needs` holds it until they
  passed; otherwise it is `skipped`. All others start at once: the door decides how many children run side by side. A step that failed stops nothing else.
- **A judge** (`judge: (more) => ...`) is a step that decides from what others came to. It starts no process and writes no source; what must run it hands to `more`, as often as it needs. A step it
  asked for that `failed` fails it, unless it answers `{ ok: true }` itself, as one does that ran the work another way. One that was `stopped` or `lost`
  makes it that, whatever it answers.
- **The results** come in the order the steps were named, and a step that failed is a result, not an error. A plan with an unknown command, a wrong argument, an unknown id or a cycle is refused
  before anything starts, `ORCHESTRATE_PLAN_WRONG`, with everything wrong in it named; a wrong plan given to `more` fails its judge.
- **One row of `runs`**, a coordinator, is the parent of all it starts. So a verb that orchestrates is not in `profileOf` (`cli/src/shared/orchestrate/call.ts`), or it has two.
- **Ctrl+C**, here as in a single run, ends the tree of every child, starts nothing that waits for its turn, ends each row as `stopped` with the reason `interrupted`, and refuses `RUN_INTERRUPTED`, exit 130. A
  second one exits at once.

## Locks

A lock keeps two commands from doing one thing at once; it counts nothing and limits no number (`shared/state/locks.ts`). There are three, one row each in `lane_locks` of the host store, the same
for every folder of the host:

| Lock | Held by | Excludes |
| --- | --- | --- |
| `install:<folder>` | `npm ci`, `npm install`, the install of `lane gate`, for the install | two installs in one folder; two worktrees never wait for each other |
| `gate:<lane>` | `lane gate`, for the check and the push | two gates of one lane: a newer one ends the older (`command/lane/supersede.ts`) |
| `stack` | `starci lane lock stack -- <command>`, for that command | two users of the host's shared stack |

One landing per repository at a time is the dev push's own lock file (`<lanes>/_dev-push*.lock`).

A row goes the moment its work ends, fails or is signalled. One whose process was killed outright is dropped by the next take, on evidence only: its pid is not alive, runs a process
started at another time, or is of another boot. No age ever takes a lock away.

A command that waits for a lock names its id. `starci lane kill <id>` is the last resort: it ends the process tree of its holder and drops the row.

## npm and docker

`starci npm` and `starci docker` each run one command, handed over without a shell; everything after `--` is the command's own. What protects the machine or the data stays inside them, since a caller can forget it.

- **An install changes no other checkout.** A `node_modules` that is a link is set aside before npm runs and put back when the install fails; one that another worktree links to is refused (`NPM_INSTALL_SHARED`).
- **What an install replaced leaves the package**, into `.starci-trash` beside the highest folder above the checkout that has a `package.json`.
- **No data is deleted.** `docker` takes a closed list of options: one that deletes volumes or images is `DOCKER_DELETES_DATA`, one it does not know is a usage error.

## Package sources

An app pins npm versions of its `@starci` packages in committed files, and its lockfile resolves every one from npm. An unreleased package edit reaches an app one way, the npm registry on this
machine: `starci npm publish-local`, then `starci npm install-local`; `install-local --restore` goes back to npm's builds. Nothing is linked or copied into `node_modules`, and nothing local is ever
pushed: the push gate refuses it. A package edit is published there as `X.Y.Z-dev.N`, a number the command chooses; the `package.json` keeps `X.Y.Z`.

## Secrets of the host

`shared/config/secret-env.ts` is the one reader of a credential: the process environment, else `.config/secret.env` of the harness, and only a key that `secretKeys` of
[security.yaml](data/security.yaml) lists. A new shared key is one line there, its entry in [secret.env.example](../.config.example/secret.env.example), and one
`starci app secret set --from-host` per app. A value reaches a child by its environment or stdin, never by an argument, a file or an output.
