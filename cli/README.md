# The starci CLI

The npm package `starci-harness` is the `starci` command (its bins `starci` and `starci-harness` are one entry,
`dist/main.js`): one TypeScript source on `commander`, built with `tsc` into `dist/`, which git never tracks. `npm ci`
in a checkout builds it (`prepare`, which builds nothing where no `src/` is, as in an installed package);
`prepublishOnly` gates on typecheck and lint. `npm pack` and `npm publish` build in `prepack` instead (their `prepare`
builds nothing), which then copies the runtime's `infra/`,
`contexts/`, `skills/`, the Grammar's contract, the hfs catalog, the harness documents and `LICENSE` into the package (`files` of
[package.json](package.json)), with the repository's README as the package's own and this file as `cli/README.md`; `postpack` puts this README back and removes the copies. A published CLI therefore carries its data. The checks a change must pass are in
[CONTRIBUTING.md](../CONTRIBUTING.md); publishing is CI's ([workflows](../CONTRIBUTING.md)). The CLI runs the
`@starci` packages its lockfile installs, so `check pins` (`shared/check/cli-pins.ts`, a CI gate) and `release publish`
refuse a CLI whose requirement or locked copy of one differs from its pin in `cli/data/pins.yaml` (`CLI_PIN_SKEW`). `check publish-shape` (`shared/release/publish-shape.ts`, a CI and gate check) refuses a publishable package whose `dependencies`/`peerDependencies` hold a `file:`/`link:`/`workspace:` specifier or a private sibling (`RELEASE_PUBLISH_SHAPE`), and `release publish` refuses a run that leaves out a sibling it requires that npm does not serve yet (`RELEASE_SIBLING_NOT_IN_TRAIN`).

`check esm-dist` (`command/check/esm-dist.ts`, a light gate of `check --release`, which builds every package first) loads each back-end `@starci` package from its built `dist` through a jest run under `@starci/jest-preset` (RELEASE_ESM_DIST): the proof that a package a back end imports is transformable, which a manifest alone cannot give.

**Which CLI judges an app.** `starci app ...` runs the `@starci/hfs` of the CLI that carries it, so the templates, rules and pins it writes and demands
are that CLI's version's. An app pins its CLI (`starci-harness` in its `package.json`), and its hooks run that copy (`npx --no-install starci`, `node node_modules/starci-harness/dist/main.js`);
a PATH copy, another worktree's build or a lane whose `node_modules` is stale is another version, and `sync`, `app check` and the pre-push gate then disagree. When the CLI's version is not the app's
exact pin, or the `@starci/hfs` it loaded is not the one it requires, `starci app check|sync|audit|coverage|emit|release|ci` refuses with
`HFS_CLI_HFS_SKEW` (`shared/hfs/skew.ts`), exit 2, and judges nothing; the cure is `npm ci` and `npx --no-install starci <verb>` from the app.

## Source layout

Where a file belongs is [CONTRIBUTING.md](../CONTRIBUTING.md).

```text
src/
  main.ts                 builds the commander program for the tree of the working directory; prints the envelope
  registry.ts             every verb; which verbs a tree offers
  command/<word>.ts       a command of one word: explain, version
  command/<group>/        the commands of one group, directly in it: app, check, contexts, docker, host, lane, npm, release, test, vps
  shared/*.ts             what every command stands on: verb, errors, output, tree, exec, git, role, secrets, workspace
  shared/<module>/        what several groups need, one folder per subject: heavy, orchestrate, state, config, infra, services, packages, release, ...
```

## The verb standard

What a command may do and call is [CONTRIBUTING.md](../CONTRIBUTING.md); this section is how it is written.

- **One definition.** A verb is one `defineVerb({...})` in its own file, listed in `registry.ts`: path, summary,
  effect (`read`, `local-write`, `host`, `remote`, `publish`), roles, json schema, typed flags and the
  handler. Help (`starci <verb> --help`) and `starci explain` are generated from it, every flag with its help line; no
  YAML or table restates it.
- **One thing each.** A verb does one thing, and only a verb that changes or runs something is added
  ([reading](../CONTRIBUTING.md)).
- **One flag dictionary.** A meaning has one spelling in every verb of both layers, the harness verbs and the app verbs
  @starci/hfs parses:

  | meaning | flag |
  |---|---|
  | do it for real | `--execute`. Every effect is dry by default: a generator's write and a remote write (`app ci secret set`, `app ci var set`, `app secret recipients --add/--remove`) included. A generator's dry run reports drift and exits 1 on it, so no verb has a `--check` mode. A verb that only runs the command it names (`npm ci`, `npm install`, `npm run`, `npm exec`, `docker *`, `lane lock`) runs it at once |
  | machine output | `--json`; `--format` only where a second, non-JSON format exists |
  | only measure a command's memory | `--smoke`: it exits 4 and is never a pass |
  | what a heavy command is | `--kind <kind>`, only where the command does not say it |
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
  | a justification | `--reason "<text>"`; `--note` is free content |
  | a status filter | `--status`; `--all` widens a list |
  | a list of values | a repeatable flag or a comma list, both accepted |
  | input comparison | `starci app check --save-baseline` stores input hashes for this checkout in the local tool cache. `starci app check --compute-diff --json` returns added and modified tracked paths in `data.output.files` and lists deletions and changed packages separately. Compare as often as needed. Only an explicit save moves this marker. `starci app check --gate hfs --compute-diff` forwards changed paths to the same local diagnostics as `--files`. A deletion or dependency change needs the ordinary gate. |
  | the tree of an app | `starci app check --build-tree` reads every source file of the app the way the hfs gate does, joins them by their imports and says how many files, how long and how much memory. It judges nothing and writes nothing. |
  | cache compatibility | `starci app check --cache-status` shows the saved and expected schema, along with the current reuse decision for each gate. It neither runs a gate nor refreshes records. |
  | local workers | The first `starci app check --gate lint,types,test,hfs --files be/src/a.ts` starts workers on demand per checkout. Source edits are picked up on the next check. A changed tracked file list, package lock or project configuration retires the previous worker. Run `starci app daemon restart` after rebuilding the installed harness or changing tool code. It replaces active workers without replaying checks. The launcher runs `starci app daemon serve --gate types` (or the requested gate) in the foreground under the memory governor. `starci app daemon stop` releases them. Workers use local IPC, exit on idle or memory pressure and do not issue a full verdict. |
  | local file diagnostics | `starci app check --gate hfs --gate format --files src/a.ts,src/b.ts` selects tracked paths relative to the repository root. Choose one or more gates with `--gate`, including `codecov`. Repeat `--files` to add paths. Each gate explains its scope and any additional work. Leave out `--fresh`. The report says `PARTIAL` and leaves check records unchanged. With `--json`, read `data.output.status` for scope. The outer `ok` applies only to this invocation. |
  | `app check`'s gates | `--gate <name>`, repeatable; with none every family runs; `--env local|prod` (default `local`) says whether the findings only a local-registry loop causes are report-only or block ([contexts/work/lane.md](../contexts/work/lane.md) owns the cache flags and the environments); the CLI forwards the arguments to `@starci/hfs` |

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
  2 is bad usage (an unknown verb or flag included), 3 an effect not armed (a database mutation without its approval), 4 a `--smoke` that measured and judged nothing. `npm` and `docker`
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

## Records of the gallery

`starci check shape-pick`, run in an app, reads the records `fe/**/shape.yaml`: each part drawn there names its `component`, one the Grammar family of the
app (`sides.fe.grammar` of `hfs.json`) exports, and may say why in plain words. It judges the records changed against `origin/dev`, uncommitted ones included;
`--all` judges every record. A record the branch adds is written in English ([the brand page](../contexts/app/brand.md)).

## The harness inside the CLI

See [runtime state](../contexts/machine/computer.md) and [worktree safety](../contexts/work/lane.md).

### Install cache

A clean checkout skips its own `npm ci` when the shared install exists: `cachedInstall`
(`shared/packages/install-cache.ts`) keys an install by its inputs (`installKey`: the path and bytes of the lockfile, manifest and
.npmrc of the install folder and of each workspace member its lockfile names), Node's version and npm's
(`<state base>/cache/installs/<key>`, path in `shared/state/ledger.ts`), so a candidate whose lockfile or any manifest changed is
never served the base's entry. A miss runs `npm ci` in the checkout, booked in the pool, one fill per key across the
host, and copies its
node_modules into the cache (staged, then renamed into place), recording the links npm made to the checkout's own folders
(workspace members) relative to the install folder; a hit gives the checkout a real node_modules whose every package is a
link into the cache (a junction on Windows), those workspace links re-made to the checkout, and a marker. Before a checkout is removed, and when a leftover
one is pruned, every install link it holds (a node_modules that is itself a link, and every link inside a real one) is removed with a
plain unlink (`unlinkInstallLinks`), never a recursive delete through it.

### Core history limits

The host store keeps the newest rows of its history: 50,000 of `host_events`, 10,000 each of `slot_events`, `heavy_history` and the finished rows of [`runs`](../CONTRIBUTING.md)
(`shared/state/history.ts`). SQLite triggers drop the oldest as new ones are written, so nothing prunes them and no setting changes it. Replacing a memory profile makes it the newest and keeps its
readings. Running and waiting rows, locks, project identities and notifications are never history.

### Heavy-command governor

Every heavy command of the CLI (a compiler, a linter, a test run, a package or app build, an install, a container) goes through one function, `run` of
`cli/src/shared/heavy/index.ts`, and no other: `starci check heavy-sites`, a CI gate, is red for a spawn in `cli/src` that goes around it. A raw `npx eslint`, `tsc`
or `jest` in a shell books nothing, so use the starci verbs.

`run` writes a row of [`runs`](../CONTRIBUTING.md) before anything starts, waits for its turn in the pool, starts one child, and writes its end: the
state, the exit code, the measured peak, the log. The files of the folder have one job each: `rules.ts` the rules and the process limits, `host.ts` the readings of the
host, `figure.ts` the memory figure of a command, `pool.ts` the pool and its queue, `smoke.ts` the first measurement, `server.ts` a command that does not end,
`child.ts` the heap and the workers a child starts with, `ledger.ts` and `log.ts` the record.

**A verb that only calls other runs** (`lane gate`, `lane land`, `lane batch`, the `app db` verbs) has a row in `runs`, so what it starts has a parent. It
books nothing and never waits. Where the store cannot be written (a deployment's job on a read-only file system) the verb runs without a row. `app check` books its own
heap (`ownMb` in `main.ts`), because it still judges inside its own process.

**The figure.** Best evidence first: the average of the command's last `historySize` successful peaks times `safetyFactor`; what the app declares in
`heavyMemoryMiB` of .starcistacks/application-stacks.yaml; what 95 of 100 commands of its family stay under, in the same folder, else in the
folders beside it, else in any, once `cold.peers` were measured there (in the same folder fewer do too: their highest peak times `cold.factor`); else what 95 of 100 jobs of its kind on
this host stay under, once `cold.jobs` were measured; else its kind's cap. The heap limit stays the cap in every case. A test run nothing measured is
planned from its workers, and `tools` gives the weight of a program that takes no heap cap (helm, terraform). The family of a command is the words of its label up to the first operand.
Cache and no-cache runs have separate figures, and so have worker counts; a warm reading never lowers a cold start. A run that ends within `shortRun.maxMs`,
before three samples, is recorded as at most `shortRun.mb`. A failed run teaches nothing; one that ran out of heap raises the figure. The peak is that of the process tree. A
docker client only asks its daemon, so its own tree is never its figure: a container's peak is read from its cgroup, and without one nothing is recorded. A `docker build` cannot be read apart from
the builds of others in the daemon, so it books what 95 of 100 app builds of this host stay under, unless the app declares `docker-build`.
Containers that go on after `docker up` hold no booking: the pool sees them in the free memory it reads, but not under a `ramLimitMb` lower than the machine, and not what they grow by later.
An editable local app check on a lane publishes the learned figures into `heavyMemoryMiB`, where another host starts from them. CI, staged, prod, release and `--files` checks skip this step.

**The smoke.** A command neither its own readings, its declaration nor its family speak for is smoked: it starts at once, ahead of the queue and past the sum, while the host has `smoke.minFreeMb` free (a
quarter of a machine smaller than four times that), and the floors hold. Each running smoke counts as `smoke.minFreeMb` against the free memory until its first reading shows, so with 24 GB free three start and
the fourth waits. If it ends by itself it is a finished run like any other. At
`smoke.maxSeconds`, or when the free commit falls under `commitFloorMb`, its process tree is killed and it runs again for real, as a new row, booked at its peak so far
times `smoke.margin`. That figure is a first estimate only: no sample, no evidence for another command, never published, and the first complete run replaces it. A smoke may
use the page file: low free RAM never stops it. Only the kinds of `smoke.kinds` are smoked (tsc, eslint, test and build at most).
What a stop would leave half done (an install, an app's build, a uat run, a call with `restartable: false`) starts the same way, and is measured whole: no
limit stops it, and its complete run is its first figure. When the free commit falls under `commitFloorMb` it goes on and its log says so; nothing else starts until it ends or the commit
recovers. A server and what runs in a daemon take their turn. Nothing is smoked on CI. A run with `smokeOnly` only measures: it ends `measured`, never passed.

**The pool.** All heavy work of the host shares `ramLimitMb` of RAM (absent: all the machine has) and `pageLimitMb` of page file, never more than the machine, or the
cgroup of a pod or a job, has. No RAM is kept in reserve. A command starts when its figure fits in what the bookings leave, in the free memory with the unbooked page file, and in the
free commit over `commitFloorMb`, and the drive it works on has its disk floor free. What was admitted in the last `commitRampSeconds` counts against the readings, which do not show
it yet. A figure larger than the pool books all of it and runs alone.
**The only ceiling is memory.** No number holds a heavy command back, gates included: not how many run, not their kind, not the cores of the machine. Forty commands of 1 GB start together with
48 GB free. The rows are `heavy_slots` of the host store, one per host that every checkout, worktree and
installed copy of the same version resolves alike, and the store's lock serialises the admissions. A row names its holder and its child, each with its start, and goes the moment the command ends; the row of a dead
holder is dropped at the next admission, and so is one whose pid the OS has given to a later process (asked by the command next in line, once a minute).

A CI job has a pool too, of the job's own size: its processes share it, an unmeasured command books its cap, and one that is alone starts on what there is,
under a disk or commit floor too: nothing outside the job would ever free any.

**The queue.** It is fair between root runs (the outermost parent, or the run itself): of the first waiting row of each root, the one whose root holds the least MiB goes
next, ties by arrival, so a check with thirty children takes no more than the single command beside it. `priority` orders the rows of one root and never crosses to
another. Every row that fits beside those ahead of it starts in the same pass. One that does not fit is passed, until its root has waited `backfillSeconds`: then nothing new starts
until it does, provided that what runs in the pool would make room for it. One that waits for memory outside the pool holds nobody, except that nothing new starts for
`outside.drainSeconds` after every `outside.passSeconds`, so that a steady supply of small commands cannot keep it out; while no command is at work there is nothing to drain, and they pass. There is no limit to the wait. Only a proven deadlock is
refused, `HEAVY_DEFERRED`: every running command waits for one in the queue and none of those fits; the youngest gives way.
What a running command gives back is what its tree takes now (`taken_mb`), not what it booked, and a verb that only calls others gives nothing back at a time anyone could wait for.

**One store per schema.** The host store is `.runtime/host-<8 hex>.sqlite`, the digits being the fingerprint of its schema (`shared/state/schema.ts`), and the ledger of a project is `project-<8 hex>.sqlite`.
A CLI whose schema says something else opens a file of its own, which starts empty; nothing converts, reads or changes another one. So two versions work side by side on a host, each with its own queue and locks:
neither starts what does not fit, because free RAM and free commit are the machine's, but the locks of one say nothing to the other, so one lane uses one copy at a time. What both share are the files in the
lanes folder, the landing lock of a repository among them. A store of another fingerprint that nothing wrote for seven days and no process has open is deleted, with its folder of logs, by the next command.

**A server** (`npx next dev`, `next start`, `storybook dev`, `vite`, or a package script named dev, start, serve, preview or storybook) does not end, so it does not keep the figure
it was admitted with. From `server.upSeconds` on it books what its tree takes times `server.margin`, read again every `server.measureSeconds`. One that used less than
`server.idleCpuPercent` of a core for `server.idleMinutes` is recorded as idle; nothing stops it. The CPU reading exists on Windows only.

**Limits of a process** decide no admission: below normal priority; `--max-old-space-size` of the kind's `caps`; for a test run `testRun.parentMb`, and at most `testWorkers`
workers, the cores less one, the caller's count and what the pool holds, which sizes that one run and limits no other, passed to jest and vitest as `--maxWorkers` and to any other runner as `STARCI_TEST_WORKERS`, each held to
`testRun.workerMb`. A run that ran out of heap names the cap it hit. Its budget is the caller's, else `timeoutMinutes` of the kind: how long it may go without working (`deadline.ts`). A command whose process tree uses processor
time, or that prints, is working however slow the host is, and nothing ends it; one that did neither for its whole budget is ended with its tree, after a reading taken right before. Only a
smoke has a clock, `smoke.maxSeconds`. A run its budget, a kill or a floor ended is `stopped`: only `passed` is green.

The rules are one file, [heavy.yaml](../.config.example/heavy.yaml): the defaults (`shared/heavy/rules.ts`) suit a machine of any size, and `.config/heavy.yaml` overrides
them by key. A waiting command reads them again at every poll. The disk floor of a machine is `host.diskFloorMb` of settings.yaml
(`contexts/machine/computer.md`); `diskFloorMb` here is the default of a host that sets none.

### Orchestrators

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
  heavy child it starts is a process of its own, through `run`. What the command line does not say (`STEP_FACTS`: the label its figure is kept under, `env`, `timeoutMs`, `workers` and so on) reaches the
  command as `context.step`, and a command that is one heavy child hands it on and answers with `run` beside its data.
- **`after` waits, `needs` demands.** `after` holds a step until those steps ended, whatever they came to, so a red lint does not hide what the build finds. `needs` holds it until they
  passed; otherwise it is `skipped`. All others start at once: the pool decides how many heavy children run. A step that failed stops nothing else.
- **A judge** (`judge: (more) => ...`) is a step that decides from what others came to. It starts no process and writes no source; what must run it hands to `more`, as often as it needs. A step it
  asked for that `failed` fails it, unless it answers `{ ok: true }` itself, as one does that ran the work another way. One that was only `measured`, `stopped` or `lost`
  makes it that, whatever it answers.
- **The results** come in the order the steps were named, and a step that failed is a result, not an error. A plan with an unknown command, a wrong argument, an unknown id or a cycle is refused
  before anything starts, `ORCHESTRATE_PLAN_WRONG`, with everything wrong in it named; a wrong plan given to `more` fails its judge.
- **One row of `runs`**, a coordinator, is the parent of all it starts. So a verb that orchestrates is not in `profileOf` (`cli/src/shared/orchestrate/call.ts`), or it has two.
- **Ctrl+C** ends the tree of every child, takes what waits out of the queue, ends each row as `stopped` with the reason `interrupted`, and refuses `RUN_INTERRUPTED`, exit 130. A
  second one exits at once.

### Harness runs and the orphan reaper

A run the harness starts for a caller (`lane lock`, `lane gate`, an install, `test shoot`, `test look`, `app check`) records itself in
`<lanes>/_runs/<pid>.json` with its launchers, the two processes above it, each with its start (`shared/state/runs.ts` `registerRun`). A run whose
launcher is gone has nobody to report to: `starci lane reap --execute` stamps when it first saw that, and once the stamp
is `reap.graceMinutes` (.config.example/lanes.yaml) old it stops the run's whole process tree (the server and browser of a shoot, the app check of a gate) and
logs it in `<lanes>/_reap.log`. A process the harness did not record is never touched, nor the reaper and its ancestors.
`starci lane reap --temp [--temp-minutes <n>] [--execute]` sweeps stale OS temporary files older than `--temp-minutes` (dry run first; `--execute` deletes).

### Locks

A lock keeps two commands from doing one thing at once; it counts nothing and limits no number (`shared/state/locks.ts`). There are three, one row each in `lane_locks` of the host store, the same
for every folder of the host:

| Lock | Held by | Excludes |
| --- | --- | --- |
| `install:<folder>` | `npm ci`, `npm install`, the install of `lane gate`, for the install | two installs in one folder; two worktrees never wait for each other |
| `gate:<lane>` | `lane gate`, for the check and the push | two gates of one lane: a newer one ends the older (`command/lane/supersede.ts`) |
| `stack` | `starci lane lock stack -- <command>`, for that command | two users of the host's shared stack |

One landing per repository at a time is the dev push's own lock file (`<lanes>/_dev-push*.lock`).

A row names the lane, the one process it lives as long as (`pid` with its OS start `pid_start`), the command, the boot and, once spawned, the child at work. It goes the moment that work ends, fails
or is signalled. A process killed outright runs nothing: the next take drops its row, on evidence only (its pid is not alive, runs a process started at another time, or is of another boot). No age
ever takes a lock away. A lock taken again under its own holder is the same lock.

A command that waits, for a lock or for memory, names in its line the id of each row it waits for. `starci lane kill <id>` is the last resort: it ends the process tree of that one row (a heavy
command, or the holder of a lock) and drops the row, dry until `--execute`; it refuses `LANE_KILL_REUSED` when the pid now runs a process started at another time and `LANE_KILL_UNPROVEN` when its
start cannot be matched. Every take, release, reclaim and kill is a row of `slot_events` with who did it and the evidence. No command lists any of this: read the tables, as
[contexts/work/lane.md](../contexts/work/lane.md) says, or the machine page of the Monitor.

### Browser walks (`starci test uat`)

A walk is a plain `.mjs` that does its work at top level and ends; the verb runs it in the pinned Playwright image
([machine actions](../AGENTS.md)). The script stands in a scratch folder, outside the app's source; a relative path it
writes lands in the folder of the run, `uat/<project>/<journey>/<time>/` beside the host store, where the verb leaves `result.yaml`
([what a walk leaves behind](../contexts/machine/computer.md)) and drops the older runs of that journey. `--journey` names the file of
`.starcistacks/uat/` it walks: its steps stand in the result, and the variables of its account are handed over as `--pass-env` does; the password `fe/gallery/look.json` seals for the
seeded account is opened for a dev unit when the shell does not set it, by the same function as in `test look` (`command/test/account.ts`). `--env` names the unit (default `dev`). `--forward` names the host ports the browser reaches on
`127.0.0.1`; on a Linux Docker engine the host service listens where the Docker gateway reaches it. `--pass-env A,B` passes variables of the
calling shell by name only, and their values are taken out of all the walk prints and of the files it leaves (`[redacted:custody]`), so what is no secret is an argument. Arguments after `--` are the script's `process.argv`, and `STARCI_UAT_*` names are the harness's own.
Before the container starts, the checkout gets its install and the workspace packages its app imports, so serve the app from that
checkout. Refusals: `UAT_SCRIPT_MISSING`, `UAT_JOURNEY_UNKNOWN`, `UAT_JOURNEY_INVALID`, `UAT_RUN_EXISTS`, `UAT_PATH_UNMOUNTABLE`, `UAT_ENV_MISSING`,
`ACCOUNT_DEV_ONLY` (the sealed account of staging or prod), `CUSTODY_KEY_MISSING`, `CUSTODY_UNREADABLE`, `UAT_PROD_REFUSED`, `UAT_APP_SETUP_FAILED`, and
`UAT_APP_UNSERVED` (every page the walk opened answered 5xx: an environment failure, never a finding; no run is kept).

### Integration, e2e and contract runs (`starci test integration|e2e|contract`)

Run these suites locally on request (`e2e-in-automatic-gate`). Map each risk to the case that verifies its expected effect (`code/be/test/scenarios`).
Group the affected files of one kind in one invocation. Repeat `--spec` with app-relative paths to avoid ambiguous matches.

```sh
starci test integration --spec be/src/tests/integration/users/create.integration-spec.ts --spec be/src/tests/integration/users/delete.integration-spec.ts
starci test e2e --spec be/src/tests/e2e/signup/signup.e2e-spec.ts
starci test contract --spec be/src/tests/contract/pay/charge.contract-spec.ts
```

Omitting `--spec` requests that whole kind. The app's `npm run test:<kind>` typechecks tests before Jest runs the selected files.
The preset executes them anew, on the app's declared slots or with `--workers <n>`. Exclusive files run alone.
The CLI reads the runner's temporary `STARCI_TEST_REPORT` and prints per-file durations and totals (`lines`, `ran`, `failed`, `skipped`).
A missing selection, failed typecheck, retry-only pass or unavailable sandbox leaves the run incomplete and the command exits with failure.
Use `starci test live` separately for an authorised live provider run.

### Custody into a live suite

A live suite using `useSandbox(...)` reads its declared keys from sealed members under `.starcistacks/<env>/<stack>/secrets`
in the checkout the suite runs in. The CLI uses the same decryption code as `app secret materialize`
and the age identity found from the app's main checkout in the order of `contexts/app/secret.md`, and
hands them to that test run's child environment alone (`command/test/custody.ts`): never a file, an argument or a log, and
every handed value is scrubbed from the run's output before it becomes evidence. The keys are read from each
`useSandbox(...)` call's options with the TypeScript compiler (the app's, else the CLI's): a literal array of strings, or
a `const` holding one in the spec or in a relative module it imports it from (`as const`, a type annotation or
`ReadonlyArray` alike), spreads included; an object element (`{ alias, resolve }`, a pool key the spec resolves itself)
is no custody name. A declared key no member holds, or holds empty or blank, refuses `CUSTODY_KEY_MISSING` ("custody lacks
OPENROUTER_API_KEY in dev"), one custody cannot open here `CUSTODY_UNREADABLE`, and a call whose keys reduce to anything
but string literals `CUSTODY_KEYS_UNRESOLVED` naming its `spec:line` before the suite runs.

### npm and docker

`starci npm` and `starci docker` (`command/npm/`, `command/docker/`) each run one npm or docker command, handed over without a shell. What protects the machine or
the data stays inside them, since a caller can forget it: the memory pool, the record of the run, and the refusals below. Everything after `--` is the command's own.

| command | does |
|---|---|
| `starci npm ci` | installs the lockfile from scratch, from the host's shared install cache when it holds that lockfile; `--ignore-scripts` runs no lifecycle script and leaves the cache alone |
| `starci npm install <package>... [--dev]` | adds registry packages at exact versions |
| `starci npm run <script> [-- <args>]` | runs one script of the package |
| `starci npm exec -- <program> [args]` | runs one program of `node_modules/.bin`, never fetching it, or `node <file>` directly |
| `starci docker build -- <options> <context>` | builds one image; it never publishes it |
| `starci docker up [-- <options> <services>]` | `docker compose up`, always detached |
| `starci docker down [-- <options> <services>]` | `docker compose down`; it takes no place in the pool, because it gives memory back |

- **Kind.** `build`, `test`, `lint` and `typecheck`, and the programs tsc, eslint, stylelint, jest, vitest, `next build` and `vite build`, say what they are; docker is `appBuild`.
  Anything else needs `--kind` (`RUN_KIND_REQUIRED` lists them). Only a command that says its own kind, writes no source (`--fix`, `-u`, a generator, read through the scripts it calls) and starts no test world
  may be stopped part way to be measured; the first run of any other is measured whole. `--smoke` is the caller's own word that it may be stopped.
- **An install changes no other checkout.** `npm ci` and `npm install` hold the lock of the folder they install. A `node_modules` that is a link, or was made from a cache, is set aside before npm runs, so npm never
- **A replaced install leaves the package.** `npm ci`, `npm install` and `lane pull` move what they replaced into `.starci-trash`, beside the highest folder above the checkout that has a `package.json` (same drive, so the move is a rename), and delete it there: a file a process holds would otherwise keep a copy inside the package, where the linter walks it. What stays is cleared by the next of those three commands on a checkout beside it, and for the lanes folder by `starci lane prune-installs --execute`; only an entry whose process is gone is deleted (`shared/packages/install-trash.ts`).
  writes through it; it is deleted when the install succeeds and put back, with the manifest and lockfile, when it fails (`command/npm/detach.ts`). A `node_modules` another worktree links to is refused (`NPM_INSTALL_SHARED`).
- **No data is deleted.** `docker` takes a closed list of options. One that deletes volumes or images, in any spelling, is `DOCKER_DELETES_DATA`; one it does not know is a usage error (`command/docker/words.ts`).
- **Memory of `up`.** It is read from the project's containers once they stop growing. A container that is gone or stopped, a read that failed, or an `up` that may build an image gives no figure at all
  (`command/docker/peak.ts`). `docker build` never has one: BuildKit works in the daemon.

The work is a function beside each verb (`npmRun`, `npmExec`, `dockerUp`), which returns the result with its output and prints nothing; the verb parses and prints. They call no other verb.

### Package sources

An app pins npm versions of its `@starci` packages in committed files, and the lockfile resolves every one from npm. An unreleased
package edit reaches an app one way, the npm registry on this machine (`starci npm publish-local`, then `starci npm install-local`), the
mechanism in the doc comment of `shared/packages/packages.ts`; nothing is linked or copied into `node_modules`. Every checkout of the app
runs the packages its lockfile names.
The push gate is
`judgePush` (`shared/packages/push-gate.ts`), run by `app check --push-refs` (the app pre-push hook of
`@starci/hfs`), `release promote` and an executed `app release`.
Use a [worktree of the harness](../contexts/work/lane.md) for a package fix and the package's own `npm test` for its checks.
A package build installs only a stale install: one whose npm record (`node_modules/.package-lock.json`, read through a junction too) lacks a package of the lockfile at its locked version (`installSatisfies`), so a worktree that links a cached install builds against it however new its lockfile is. A stale install behind a `node_modules` junction or symlink is refused
`DEPS_INSTALL_LINKED` before npm changes it (`shared/packages/packages.ts`):
materialize a private install, or unlink the link itself and install that checkout's lockfile, preserving its shared target; a real
`node_modules` another worktree of the repository links to is refused `DEPS_INSTALL_SHARED` the same way. Both hazards are the install
guard's (`shared/packages/install-guard.ts`, contexts/machine/computer.md), which `host guard <line>` applies to any shell
command line (every npm, pnpm or yarn command that writes `node_modules`, chained, in the background or wrapped; exit 1 on a deny) and
`host guard --hook` to a host's pre-tool hook input on stdin, answering its deny decision (`command/host/guard.ts`). 
#### CI verdict and publication

`release publish` judges the whole plan before anything reaches npm: a due package requiring a sibling at another version than the
sibling's folder holds (`RELEASE_DEPENDENCY_SKEW`) or a private sibling (`RELEASE_DEPENDENCY_UNPUBLISHED`), a peer range that excludes
the version a sibling is pinned at (`RELEASE_PEER_RANGE_EXCLUDES_PIN`), a CLI that requires a `@starci` package off its pin
(`CLI_PIN_SKEW`) and changed content under a version npm already serves (`RELEASE_VERSION_NOT_BUMPED`, naming the next version) are
refused. A new version with the content of the newest is not published (`RELEASE_UNCHANGED_UNDER_NEW_VERSION`, a finding), and
`PUBLISH_NOT_CONFIRMED` means the registry does not show the version read back yet.

The require-ci gate (`shared/check/ci.ts`) reads a commit's verdict from `gh run list --commit <sha>` and from the runs of `publish.yml` named `publish <sha>`
(GitHub files a `workflow_run` run under main's head, not under the commit it publishes, so only that name links it; `publishRunsOf`). The
verdict is `pending` while any of those runs is not completed, `red` when any concluded in anything but success, skipped or cancelled (a failed `ci`
and a failed `publish` alike), `cancelled` when the only blemish is a cancelled run (a `ci` superseded by a newer push, a `publish` replaced in its
queue), `green` otherwise, `none` without a run and `unreadable` when GitHub cannot be asked; only `green` exits 0, so `requireCi` actions never act on
a commit that was cancelled, still publishing or failed to publish. CI's plan measures from the head of the last `ci` run on main
whose conclusion is `success` (the `base` step of ci.yml): a cancelled run never counts, so the next run diffs from the last tested commit and
`release publish` plans every version not yet on npm, however many runs were cancelled between. `release publish --tarballs <dir>` publishes
the `npm pack` tarballs a CI job packed after its tests (`name-version.tgz`, stamped with the commit's source digest and `gitHead`, never rebuilt;
a package without one is packed in place), up to four `npm publish` at a time (`pooled`), and reads them back together; `--execute` accepts a
commit on the remote main or the one cli-follow commit directly above its tip (`onMainOrFollowsIt`). `release affected` plans nothing for a diff that is a cli-follow
commit whose CLI version npm serves (`isDoneFollow`).

One run judges a commit for main (`shared/release/judged-run.ts`): the dispatched `ci` of dev, planned with `release affected --every`. Its jobs call
`check job <node>` (`command/check/job.ts`), the part of the harness gate one job takes: the gate's own steps and recorder over one package, the CLI, or `packages`
for `check esm-dist`, with the spec files or a part of them; a green job writes the records of its node, and of the builds it stood on, to `--records`, and believes none of the commit it
judges. `check --release --ci-run <id>` refuses a run that is not green, finished, dispatched, of this repository's dev, of HEAD and whole (`CI_RUN_SHA_MISMATCH`,
`CI_RUN_WORKFLOW`, `CI_NOT_GREEN`, `CI_RUN_UNREADABLE`) and a work tree that differs from HEAD (`HARNESS_GATE_NOT_CLEAN`); then it leaves out the light gates, which were jobs of that run, and runs each
step neither a committed record nor one of the run proves. `release affected --judged` is main's side: when such a run judged HEAD, or the commit below it and only
`.cache/check` records lie between, it plans no job and names the run, whose jobs and tarballs publish.yml goes by; else it says why and plans every job.

`release promote` (`command/release/promote.ts`) is the harness's train, run by `.github/workflows/promote.yml` after a green dispatched `ci` of dev
(`gh workflow run ci.yml --ref dev`; a push of dev starts no CI) in a checkout of that run's commit (`--sha`): a dev that moved past it releases nothing (`moved`); a main dev lacks is brought back first through
`backMergeSettled` (`back-merged`); a dev holding nothing main lacks beyond `.cache` records releases nothing (`even`); else `check --release --ci-run <id>` on HEAD, `<id>` being that run
(red refuses `RELEASE_PROMOTE_RED` and pushes nothing), the records it wrote committed as `check: release record for <sha>`, and `pushJudged`
(`command/release/push.ts`, the push gate) pushes HEAD to main, never forced. HEAD must be dev's tip (`RELEASE_PROMOTE_NOT_AT_DEV`).
Dry until `--execute`. `release back-merge` tries a push dev refused because it moved meanwhile again, `BACK_MERGE_TRIES` times (`backMergeSettled`), and
publish.yml's back-merge job runs it after every publish run of main that was not cancelled.

`app auto-release` (`command/app/auto-release.ts`) is an app's release with no human step, which `lane ci-watch` runs once the verdict of the dev commit a
landing pushed is green (`afterGreen` of `shared/lane/dev-ci-watch.ts`, `releaseAfterGreen`, said and never thrown; the harness is skipped, it releases
through promote.yml). It fetches origin with its tags and reads dev's `package.json` version and the declaration's `release.tagPrefix` (`releaseTag`):
a dev that moved past `--sha` releases nothing (`moved`), a version whose tag exists is released already (`released-already`), and another release of
the app holding `<lanes>/_app-release-<repo>.lock` is `busy`. Else `inAppWorktree` of `command/lane/promote.ts` (a detached worktree at dev's tip, installed
and prepared as a lane is, under the gate lock of its name, removed after; `lane promote`'s push from a worktree runs in it too) runs the app's own CLI for
`app check --release --execute`, then `app release push --execute` (`RELEASE_STEPS`). A red step refuses `APP_RELEASE_AUTO_RED` and writes
`starci/app-release-failure` to `<lanes>/_land-status/_release/<repo>-<sha>.json`, which `command/host/release-notices.ts` turns into a `release` notice of the
owner's channel (`hostReleaseNoticesOf`, keyed by tag and commit). Dry until `--execute`.

An app whose repository switch is `land.unchecked` starts no CI and no release on a landing (`startDevCiWatch` writes the verdict `skipped`; with the
switch of the computer alone nothing is dispatched and a run GitHub started is followed). `app auto-release --prepare-main` (`command/app/prepare-main.ts`)
is its release: `ci.yml` of dev's tip is started or followed (`ensureCiRun`, `watchDevCi`); green, and while dev owes a full check, `app check --env prod`
judged as main runs in a worktree at the tip and, green, commits the records with `Full-check: green <tree>` and pushes that commit to dev with
`app push` under the dev lock; then the release above runs for the new tip. A red CI refuses `APP_RELEASE_AUTO_CI` with the advice of that very answer (a
cancelled run is started again once), a red check or one that throws `APP_RELEASE_AUTO_RED` or its own code, recorded like a red release step, and neither
pushes anything. A dev that moves meanwhile refuses `APP_RELEASE_AUTO_MOVED` and records nothing; `<lanes>/_app-prepare-<repo>.lock` lets one run at a
time (`APP_RELEASE_AUTO_BUSY`). Dry it reads only: the debt, the run of dev's tip and whether one would be started, and the release it would make. Only a successful `ci` run counts (`skipped`, `neutral` and `stale` prove nothing). After the settlement a debt still standing is `APP_RELEASE_AUTO_OWED`, and a version already tagged on another commit is `APP_RELEASE_AUTO_TAKEN`.

#### A local registry

`starci npm publish-local` publishes a package edit to an npm registry on this machine and `starci npm install-local` installs it into an app like npm, with no worktree of the package and no copy (`command/npm/publish-local.ts`, `install-local.ts`, `local-registry.ts`, `lock-integrity.ts`). The registry is a Verdaccio container `starci-local-registry` declared as the compose service of [infra/host/stack/registry.yaml](../infra/host/stack/registry.yaml), a file of the host stack `starci` (image pinned by digest, published on 127.0.0.1:4873 only, its config in `infra/host/stack/registry.config.yaml`), with no login, its storage in the named volume `starci-local-registry-storage`, and npmjs as the uplink, so every package not published locally resolves as usual. The port is fixed. It runs only as the host service `local-registry` of infra/host/services.yaml: `host up local-registry` starts it, `host doctor` judges it, `host down local-registry` stops it (its storage stays), and an executed `starci npm publish-local` calls that same `host up` (`ensureRegistry`) when the registry does not answer, so a registry that answers is left as it is.

`starci npm publish-local` is dry until `--execute`. It publishes the packages the checkout changed since the base of its branch (`branchBase` and `changedFiles` of `shared/git.ts`), or those `--package` names (their build prerequisites are built, not published), building in the order `release affected` gives (a sibling a package installs or builds against first). A package of the harness keeps `X.Y.Z` in its `package.json` and is published as `X.Y.Z-dev.N`, a number the command chooses: one past the highest the registry lists of that release (a committed `-dev.N` counts as its release; `devVersion`, `nextDevNumber` and `releaseOf` of `shared/release/dev-publish.ts`), claimed by an exclusive file under `local-registry/numbers` of the shared state base (`claimNumber`), so two publishes never hold one number and neither waits. Such a copy is never replaced: when the registry refuses a number another publish took, the next is claimed and the copy packed again, and `PUBLISH_LOCAL_NUMBER_TAKEN` ends it after five or when a copy of the same run already pins the taken one. Its copy pins the siblings of the batch at their dev versions, ranges too; a sibling outside the batch whose committed release neither npm nor the registry serves is pinned at the newest `-dev.N` the registry lists of it, and with none a `warning:` line names it. Each copy carries `gitHead`, and the report prints `name@version from <branch> at <commit>`, with `uncommitted changes` when the folders it is built from have any. An app's own package is published under the version committed in its folder. The package is packed in its folder (`npm pack`, its lifecycle scripts run there) and its tarball's manifest gets `starciSource`, the digest of the package's tracked source files (`shared/packages/pack-stamped.ts`, `packStamped`; a work-tree file that differs from git is named by its bytes), the way `release publish` packs and stamps every package it publishes, so the local build and the npm build of one commit carry one digest and the check cache keys on it ([invalidated-by](../contexts/work/lane.md)). Two contents never share a version: `judgeVersion` asks npm for the version (`npmCopy` of `shared/packages/npm-copy.ts`, pinned to npmjs), publishes a release npm does not serve, publishes one npm serves only when npm's `starciSource` equals this source's, and otherwise refuses `PUBLISH_LOCAL_VERSION_TAKEN` (a copy npm serves without a digest cannot be shown equal, so it is refused too), in the plan and again on the source as built. A rebuild of an app package's version the registry lists replaces its copy: `npm unpublish name@version --force`, then the publish. The CLI is published last, and only when its packed copy works: `assertCliLoads` of `shared/packages/pack-loads.ts` installs the tarball in an empty folder from that registry, with the siblings its manifest pins there, runs `starci explain` and imports every `@starci` module the CLI loads late, else refuses `CLI_PACK_BROKEN`; `npm publish-dev` and `release publish` ask the same. The plan and the publish judge the peer line (`judgePeerLine` of `command/npm/peer-line.ts`, the registry's packument of every workspace package read by `registryPeerLine`): a published version a workspace sibling peers, when no release of that sibling the registry lists or this run publishes admits it, or a sibling published with it whose range excludes it, is refused `PUBLISH_LOCAL_PEER_ORPHAN` by `--execute` (listed in the plan), since every app on it fails `npm ci` with ERESOLVE; a published range excluding the newest plain release the registry lists of the workspace package it peers prints `warning PUBLISH_LOCAL_PEER_LINE`. A sibling the registry does not list is left alone. The row schema is `starci/npm-publish-local` (`peerLine: { refused, warned }`). The publish carries the dist-tag `local` (which `install-local` reads) and refuses `DEPS_REGISTRY_UNREACHABLE` when npm cannot answer. This is not a release: CONTRIBUTING.md stands, nothing reaches npm.

`starci npm install-local <package>...` is dry until `--execute`. For each named package (`grammar`, `@starci/grammar`, or `starci-harness`, the one unscoped package of the harness, named by the CLI's own manifest; either with `@<version>` the registry lists) it takes the version its `local` dist-tag names (the last publish) and refuses `INSTALL_LOCAL_NONE` when there is none. It raises every requirement of the package in the app's tracked manifests (any dependency field, `overrides` included) to that version, adding an `overrides` entry to the root manifest for a package no manifest requires, writing the pin alone, and saying so, in a manifest no lockfile carries (outside the workspaces, with no lockfile of its own), drops the package's entries from `package-lock.json` (npm keeps a locked version that satisfies the pin, and with it the other build's resolved URL and integrity; `withoutLocked` of `shared/packages/lockfile.ts`), and runs `npm install --prefer-online` per command with `--@starci:registry=http://127.0.0.1:4873/ --replace-registry-host=never` and, when `starci-harness` is among the packages (npm routes an unscoped name only by `--registry`), `--registry=http://127.0.0.1:4873/` too (`installFlags`): the registry is never npm's default, a `resolved` already locked to npmjs stays there, and no `.npmrc` changes. A failed install writes the manifests and the lockfile back, and a package whose lock entry did not resolve from the registry refuses `INSTALL_LOCAL_NOT_RESOLVED` and does the same. `install-local.json` in the untracked tool cache of the checkout (`toolCacheDir` of `@starci/hfs`, slot `app.tool-cache`, beside the check journal; an app holds no `.starcistacks` there) records each package, its version and the specs it replaced.

`starci npm install-local --restore` is the one way back to npm's builds: it puts each recorded pin that still holds its version back (an entry it added is removed; a pin changed since is left and named), drops every lockfile entry resolved on this machine, runs `npm install --prefer-online` with `NPMJS_FLAGS` (npmjs named for the registry and for `@starci` on the command), so the lockfile's `resolved` and `integrity` are npm's even for a version the local build shared, refuses `INSTALL_LOCAL_RESTORE_INCOMPLETE` while the lockfile still names the registry or holds a harness package whose integrity is not npm's, and deletes the record. With no record and a lockfile naming the registry it refuses `INSTALL_LOCAL_NO_RECORD`. Nothing local may be committed: `judgePush` runs `judgeLocalRegistry` (`shared/local-refs.ts`) and `judgeLockIntegrity` (`shared/packages/lock-integrity.ts`) first. The first refuses `DEPS_LOCAL_REGISTRY_COMMITTED` for a `package-lock.json`, `npm-shrinkwrap.json` or `.npmrc` committed with a loopback registry, including compact lockfiles with several `resolved` URLs on one line and JSON-escaped URLs; the second refuses `DEPS_LOCK_INTEGRITY` for a committed lockfile that holds a `@starci` package or `starci-harness` at a version npm serves with another integrity (a version npm does not serve is judged by the pin gates and the release plan). A committed pin only the registry holds is `DEPS_PIN_UNPUBLISHED`. Every `npm view`, `npm pack` and `npm publish` of the push gate and `release publish` carries `NPMJS_FLAGS` so a registry set in the environment never makes an unpublished pin look installable.

### The host

[infra/host/services.yaml](../infra/host/services.yaml) declares each service, its check, startup and installation procedure. `shared/services/host.ts` runs each command
without a shell. The owner runs `host install --execute` once: on Windows each schedule is a `StarCi <name>` scheduled task whose
action is `wscript //B <state base>/host/<service>.vbs`, which runs the `.cmd` beside it with its window hidden (changing
to the runtime root, setting the service's environment, appending its output to its log, every token quoted), so the
scheduler's command line carries one quoted path; without `--execute` it prints that argv and both files and writes nothing (and so does
`host uninstall`), and other platforms are refused. `host doctor` judges each service up, down or not
installed with its evidence, and lists every other StarCi-named task (a disabled one as legacy) without changing it;
`host up` starts what is down in `requires` order; `host uninstall` removes only the schedules infra/host/services.yaml declares.

The `starci` host stack includes the native `monitor` when its `whenInstalled` file exists. Bulk commands omit missing optional services.
With an explicit id, `host doctor` reports a missing installation and `host up monitor` is blocked until installed.
The monitor runs detached through Node. Its `check`, `run` and `stop` commands are independent of Docker.

One Compose project supplies the shared SonarQube, its public tunnel, the local npm registry and the gate and tunnel of
the host's embedding model. Its files are one folder, [infra/host/stack/](../infra/host/stack/) (`sonar.yaml`, `tunnel.yaml`, `registry.yaml` and the
registry's `registry.config.yaml`, `embeddings.yaml` with its `embeddings.Caddyfile` and `embeddings-tunnel.yml`), one Compose project, and each
container of it is a service of infra/host/services.yaml with `stack: starci`: `sonar-postgres`, `sonar`, `sonar-bootstrap`, `sonar-tunnel`, `local-registry`,
`embeddings-gate` and `embeddings-tunnel` (the last two behind `embeddings`, the host's native Ollama, which no container replaces; what they
serve, their auth and their limits are `contexts/machine/server.md`). `starci host up --stack starci` brings the whole stack up (idempotent: what is up is left alone), `host doctor`
reports it and `host down --stack starci` stops it. An unknown stack gives `HOST_UNKNOWN_STACK`. The containers depend
on `docker`. A check is an `argv` or an `http` URL (a status, and with `json` a body value): `sonar` is up when
`GET 127.0.0.1:9010/api/system/status` says `UP`, `sonar-tunnel` when `https://sonar.starci.org/api/server/version` answers 200,
`embeddings` when `127.0.0.1:11434/api/tags` lists `qwen3-embedding:4b` (a `json.includes` over `models.*.name`, any position), `embeddings-gate` and `embeddings-tunnel` when
`GET /v1/models` without the token answers 401 on `127.0.0.1:11435` and on `https://embed.starci.org`, `sonar-postgres` when its container is healthy, `sonar-bootstrap` when its one-shot container exited 0, `local-registry` when
`127.0.0.1:4873/-/ping` answers. `host up` runs `docker compose up -d --no-recreate <service>` only for a service whose check is
down, so the running `starci` containers are adopted (same project name, container names and named volumes) and never
recreated, and no volume is touched; the registry starts like them, `docker compose up -d --no-recreate local-registry` of infra/host/stack/registry.yaml (a file of its own, so it starts without the SonarQube secrets; its storage is the named volume `starci-local-registry-storage`, so what was published survives a removed or recreated container; its healthcheck is the same ping), and is the container `starci npm publish-local --execute` also ensures through `host up local-registry`; `host doctor` judges it by its ping. `host down <service>...` stops a
service and what requires it, dependents first, with the declared command (a service with no `stop`, the bootstrap job among them, is
left alone); it never runs `compose down` and removes no container or volume, and it refuses to run with no service named
(`HOST_DOWN_NEEDS_SERVICE`). A service's `start.secrets` (`SONARQUBE_DB_PASSWORD`, `SONARQUBE_ADMIN_PASSWORD`,
`CLOUDFLARE_TUNNEL_TOKEN`, `EMBEDDINGS_API_KEY`, `HOST_SERVICES_TUNNEL_TOKEN`, all in cli/data/security.yaml `secretKeys`) are resolved by the loader below into the environment of the
one compose process, never argv, a file, output or evidence; an unset one is `HOST_SECRET_MISSING`, naming the key. These
services register no schedule: Docker's `restart: unless-stopped` brings the containers back with Docker Desktop. Never `down -v`.

`starci host exec --script <file> [--cwd <dir>] [--stdin-env A,B] [--timeout <s>] [--execute]` (`roles: ["owner"]`) is the local-host
counterpart to `starci vps exec` for host operations no CLI primitive covers (`contexts/machine/computer.md`).
A dry run prints the detected runtime, the script's sha256, and the script body without running anything; `--execute` enforces
`install-guard` (`shared/packages/install-guard.ts`), passes `--stdin-env` values from stdin into the process environment without printing
them, streams redacted output, and appends an audit record to `.runtime/os-exec.log`.

### Roles and machines

The first `starci vps add` or `starci host config set` writes `.config/settings.yaml`. A server's file is copied to `.config/vps/<id>.yaml`, and `starci vps plan <id>` checks it.
`starci vps plan <id> --app <checkout> --app <checkout>` checks the shared platform graph and repository requests offline.
Include outside reservations once via `--reserved cpus,memoryGiB,diskGiB`. The plan never deploys or grants access.
See `contexts/machine/server.md` for the contract and scope.

`starci vps up <name>` and `starci host doctor --host <name>` work on a machine of this host's settings.yaml (`.config/settings.yaml`, never pushed,
written by `starci vps add` and `starci host config set`; `local` always there) and the union of the services its roles turn on
([infra/roles.yaml](../infra/roles.yaml): `app-host`, `starci`, `monitor`, `ci`, `edge`, `dev`, `backup`; `cli/src/shared/infra/host-roles.ts`,
`machines.ts`, `host-machine.ts`, `shared/services/machine.ts`). `host doctor --host` judges each one running, adopted (found by its image under another
name), partial, missing, unsupported or unbuilt, with its drift, and lists in `--json` `data.endpoints` every served model's endpoints in
router order (local first). `vps up` is a dry run that observes the machine; `--execute` adopts (recorded, never redeployed or restarted),
deploys only what is missing through its deployer (`host up` of infra/host/services.yaml here, its own step on a server, a
host-compose adapter of `shared/services/host-compose.ts`), waits for its health and rolls it back when it never turns healthy (`--no-rollback`
keeps it), under a local lock and a lock on the server (`HOST_BUSY`); no app stack is touched. `doctor [--host <name>]` (default `local`) is a pure read-only service and embedding-parity probe: it makes one real call per running
service, compares the embed vectors of every machine serving `starci.embed` (`HOST_EMBED_MISMATCH`), and reports config and image drift
without changing anything. Codes: `HOST_MACHINE_UNKNOWN`,
`HOST_MACHINE_EXISTS`, `HOST_MACHINE_LOCAL`, `HOST_ROLE_UNKNOWN`, `HOST_ROLES_EMPTY`, `HOST_SERVICE_UNKNOWN`, `HOST_SERVICE_UNBUILT`,
`HOST_UNREACHABLE`, `HOST_BUSY`, `HOST_EMBED_MISMATCH`, `HOST_JOB_NO_ROAD`, `HOST_IMPORT_INVALID`, `HOST_SSH_KEY_MISSING`, `MACHINES_INVALID`. `starci host backup [status|run|login]` is the
role `backup` of this machine: weekly copies of the apps' encrypted database dumps (contexts/machine/server.md); `vps up local
--execute` installs its job and removes it once the role is gone. Codes: `BACKUP_ROLE_OFF`, `BACKUP_SETTINGS_INVALID`, `BACKUP_APP_UNKNOWN`, `BACKUP_NOT_READY`,
`BACKUP_LOGIN_MISSING`, `BACKUP_LOGIN_EMPTY`, `BACKUP_LOGIN_REFUSED`, `BACKUP_FOLDER`. An app
environment's `hostServices` (contexts/machine/server.md) is judged before `app check --env prod` and `app stack deploy`:
`HOST_SERVICE_MISSING`, `HOST_ROLE_MISSING`, `HOST_MACHINE_UNKNOWN`, `HOST_NEEDS_INVALID`; a host with no settings.yaml does not judge.

### Host secrets

`shared/config/secret-env.ts` is the one reader of a credential: `lookupSecret(key)` returns the key from the
process environment, else from `.config/secret.env` at the harness root (the root of the harness checkout; the private, git-ignored
`.config/` beside settings.yaml, the one place: a `secret.env` at the root is not read), parsing dotenv lines (`KEY=VALUE`, `export`, quotes, `#` comments) and
keeping no other key. It reads only the keys [cli/data/security.yaml](../cli/data/security.yaml) `secretKeys` lists and refuses any
other `SECRET_KEY_UNLISTED` before it opens the file; no message, envelope or evidence carries a value. A host service
(`telegram-bridge`) reads the file itself, so a key `host up` strips from its environment still arrives. A compose service's `start.secrets` name keys the loader hands to that one start (`startEnv` in `shared/services/host.ts`).
[.config.example/secret.env.example](../.config.example/secret.env.example) names every key the host's `.config/secret.env` holds. A provider key the owner sets once
for several apps (`OPENROUTER_API_KEY`) reaches each app's sealed custody through `app secret set --env <env> <member> <KEY>
--from-host <HOST_KEY>` (`command/app/secret.ts`): the CLI reads HOST_KEY through the loader and hands the value to @starci/hfs as
the stdin `set` reads, so no shell, argument, output, error or evidence carries it; an unlisted key is `SECRET_KEY_UNLISTED`,
a listed one the host lacks `HOST_SECRET_MISSING`, and `--from-host` names exactly one key. Without it, `app secret set --env <env>
<member> <KEY>...` prompts on a terminal for each key with masked input and reads redirected stdin otherwise (the whole of it
for one key, one `KEY=value` line per key for several), sealing every key in one write. `SOPS_AGE_KEY` is one of
`secretKeys`: every `app` verb (`runHfs`) and `command/test/custody.ts` hand @starci/hfs the loader's reader of it
(`hostAgeIdentity`), read only when neither the environment nor the app's own `.claude/secret.env` selects an identity. It looks in
this CLI's own `.config/secret.env`, then in the harness home's (`harnessHomeOf` of the verb's directory: the nearest ancestor that is a
harness checkout or whose `.claude` is one), then in the main checkout of the git repository this CLI is a linked worktree of
(`mainCheckoutOf`, read from the files git keeps, no git process), so a CLI an app installs, which carries no `.config/secret.env`, and a
lane-built CLI in `<lanes>/<lane>` both find the host's key without a copy of it. An app keeps its custody in `.starcistacks/<env>/<stack>/secrets/<member>.enc.yaml`
under the app's `.sops.yaml`. Another shared key is one line in `secretKeys`, its entry in
`.config.example/secret.env.example` and one `set --from-host` per app.

### Telegram release alerts

The Telegram bridge uses [.config.example/telegram.yaml](../.config.example/telegram.yaml) for release failure alerts.
It reads the bot token by name. Keep the value in the installation's secret store.
The bridge checks the configured GitHub release workflows and local automatic release status.
Use `starci host telegram bridge status` to check liveness.
