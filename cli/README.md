# The starci CLI

The npm package `starci-harness` is the `starci` command (its bins `starci` and `starci-harness` are one entry,
`dist/main.js`): one TypeScript source on `commander`, built with `tsc` into `dist/`, which git never tracks. `npm ci`
in a checkout builds it (`prepare`, which builds nothing where no `src/` is, as in an installed package);
`prepublishOnly` gates on typecheck and lint. `npm pack` and `npm publish` build in `prepack` instead (their `prepare`
builds nothing, as it would run after the copies and index them), which then copies the runtime's `ops/`, `policy/`,
`contexts/`, `skills/starci/`, the harness documents and `LICENSE` into the package (`files` of
[package.json](package.json)), with the repository's README as the package's own and this file as `cli/README.md`; `postpack` puts this README back and removes the copies. A published CLI therefore carries its data,
resolves every `harness:` context file of the op files from itself, and holds the very corpus its search index was
built from, so `contexts search` (its dry run, the index check) is green in an installed package too. The checks a change must pass are in
[CONTRIBUTING.md](../CONTRIBUTING.md); publishing is CI's, on every push to main (CONTRIB-20). The CLI runs the
`@starci` packages its lockfile installs, so `check pins` (`core/check/cli-pins.ts`, a CI gate) and `release publish`
refuse a CLI whose requirement or locked copy of one differs from its pin in `contexts/stack/pins.yaml` (`CLI_PIN_SKEW`). `check publish-shape` (`core/release/publish-shape.ts`, a CI and gate check) refuses a publishable package whose `dependencies`/`peerDependencies` hold a `file:`/`link:`/`workspace:` specifier or a private sibling (`RELEASE_PUBLISH_SHAPE`), and `release publish` refuses a run that leaves out a sibling it requires that npm does not serve yet (`RELEASE_SIBLING_NOT_IN_TRAIN`).

`check esm-dist` (`core/check/esm-dist.ts`, a light gate of `check --release`, which builds every package first) loads each back-end `@starci` package from its built `dist` through a jest run under `@starci/jest-preset` (RELEASE_ESM_DIST): the proof that a package a back end imports is transformable, which a manifest alone cannot give.

**Which CLI judges an app.** `starci app ...` runs the `@starci/hfs` of the CLI that carries it, so the templates, rules and pins it writes and demands
are that CLI's version's. An app pins its CLI (`starci-harness` in its `package.json`), and its hooks run that copy (`npx --no-install starci`, `node node_modules/starci-harness/dist/main.js`);
a PATH copy, another worktree's build or a lane whose `node_modules` is stale is another version, and `sync`, `app check` and the pre-push gate then disagree. When the CLI's version is not the app's
exact pin, or the `@starci/hfs` it loaded is not the one it requires, `starci app check|sync|audit|coverage|emit|release|ci` prints `HFS_CLI_HFS_SKEW` (`core/app/skew.ts`) and
refuses the writes (`sync --execute`, `check --fix`) with exit 2 unless `STARCI_ALLOW_CLI_SKEW=1`; the cure is `npm ci` and `npx --no-install starci <verb>` from the app.

## Source layout

```text
src/
  main.ts                 builds the commander program for the tree of the working directory; prints the envelope
  registry.ts             every verb, core first; which verbs a tree offers
  shared/                 verb, errors, output, tree, exec, git, role, secrets, workspace
  harness/                ledger and host store, contracts, tasks, settle, router, workflow graph, seats, liveness, uat, settings, secret loader
  core/<group>/<verb>.ts  the verbs (the harness verbs among them)
```

## The verb standard

- **One definition.** A verb is one `defineVerb({...})` in its own file, listed in `registry.ts`: path, summary,
  effect (`read`, `local-write`, `host`, `remote`, `publish`), roles, json schema, typed flags and the
  handler. Help (`starci <verb> --help`) and `starci explain` are generated from it, every flag with its help line; no
  YAML or table restates it.
- **One flag dictionary.** A meaning has one spelling in every verb of both layers, the harness verbs and the app verbs
  @starci/hfs parses:

  | meaning | flag |
  |---|---|
  | do it for real | `--execute`. Every effect is dry by default: a generator's write (`app sync`, `contexts anatomy`) and a remote write (`app ci secret set`, `app ci var set`, `app secret recipients --add/--remove`) included. A generator's dry run reports drift and exits 1 on it, so no verb has a `--check` mode |
  | machine output | `--json`; `--format` only where a second, non-JSON format exists |
  | seconds to wait | `--timeout <s>`. Every duration is in seconds; `--wait <s>` is only a block-until loop, `--retry <s>` a retry interval |
  | an exact commit | `--sha <sha>`; `--base <ref>` is a comparison base, `--ref <name>` a ref name |
  | a unit `<env>/<stack>` of `.starcistacks` (environment dev, staging or prod; a bare environment when it holds one stack) | `--env <env>/<stack>`, required by every effect verb |
  | the variable holding a database URL | `--db-url-env <NAME>` |
  | the app or checkout folder | `--cwd <dir>`; `--project <name\|key>` is a registered project |
  | an output path | `--out <path>`; `--backup-out` is a deploy's second output |
  | a GitHub repository | `--repo <owner/name>` |
  | a git remote | `--remote <name>` |
  | a justification | `--reason "<text>"`; `--note` is free content (a task result, a package handoff) |
  | a status filter | `--status`; `--all` widens a list |
  | a list of values | a repeatable flag or a comma list, both accepted |
  | `app check`'s gates | `--gate <name>`, repeatable; with none every family runs; `--env local|prod` (default `local`) says whether the findings only a local-registry loop causes are report-only or block ([check-cache.md](../contexts/project/check-cache.md) owns the cache flags and the environments); the CLI forwards the arguments to `@starci/hfs` |

  `--json` and `--cwd` are the CLI's own: a verb that declares a `cwd` flag receives the folder as typed and runs in the
  caller's directory, every other verb runs as if started there.
- **One parser behaviour.** Every verb of both layers reads `--x v` and `--x=v`, a boolean also as `--x=true|false`; a value
  never starts with `--`; a repeated single-value flag is refused, and so is a flag the action does not take, never ignored
  (a read-only action refuses `--execute`); an unknown verb or flag fails with one message and code. A spelling outside the
  dictionary is unknown, and help is generated from the parser tables, so it cannot drift.
- **One name, one object.** A verb name appears twice only where the object differs, which its help says once: `release push`
  (the harness repository) and `app release push` (an app); `check lint` and `app check --gate lint` (`check *` judges the
  harness repository and its packages, `app check` a product app); `stack backup` (volumes) and `db dump` (the database);
  `stack prune` (Swarm objects) and `stack retire` (old compose projects); `stack standby` (a Swarm stack quiet, routes off, resumed by `stack resume`) and `stack down` (a dev environment); `stack volume copy` (one volume into another, for a rename: PROJECT-STACKS-18) and `stack backup` (encrypted archives); the stop verbs at five granularities (`task
  cancel`, `seat stop`, `supervisor reject`, `workflow stop`, `project park`); `secret migrate`, `recipients` and `server-key`
  (three recipient jobs); `doctor`, `host status` and `supervisor status` (three liveness views).
- **Which verbs a tree sees.** `locateTree` reads the nearest `hfs.json`. An app sees every verb but the
  runtime's own; the runtime and a folder outside any StarCi tree see every verb.
- **Output.** With `--json` every verb prints one envelope, `{schema, ok, data}`, or
  `{schema: "starci/refusal", ok: false, code, message}`. Exit 0 is done, 1 is refused, red or drift (nothing moved),
  2 is bad usage (an unknown verb or flag included), 3 an effect not armed (a database mutation without its approval). A
  refusal is thrown as `Refusal(code, message)`.
- **The app commands.** `core/app/hfs.ts` runs the `starci app` verbs that `@starci/hfs` implements in-process in the
  app's directory. Such a verb is `forward: true` with one `rest` flag: `main.ts` hands it every argument after its path
  as typed, `--help` included, once the CLI's own `--json` and `--cwd` are taken out, and @starci/hfs owns its flags, their
  parsing and its help. The CLI still does what is its own before it forwards: the role and the harness (its version,
  the caller's role, the ticket queue of a back-fill, the age identity), `STARCI_PROFILE_BRANCHES` and `STARCI_PROFILE_GATES` from `branchProfiles` of policy/loosening.yaml (after the app's own overlay),
  the green-CI or urgent-record gate of an executed production `app stack deploy`, the install judgement of an executed
  `app release`, and `app secret set --from-host`, which it takes out and resolves. `runHfs` streams hfs's output in human mode (the verb's message is empty) or, under `--json`, passes `--json` to a verb
  that prints a report and carries it in the envelope; the exit code is hfs's, 3 included (a database mutation not
  armed). `core/app/input-bounds.ts` is the package export `starci-harness/input-bounds` an app's codegen loads.
- **Roles.** A verb lists the roles that may run it. They are enforced when `STARCI_ROLE` names the caller's role: a
  role the verb does not list refuses `ROLE_REFUSED`, a value that is no role is usage (`ROLE_UNKNOWN`), and unset
  means not enforced. Orca's `worker-start` cannot set a worker's environment, so the rendered brief names the role
  (`supervisor`, `kernel`, `worker` for Orca seats, `agent` for an inline task) and tells the agent to set it.
- **Context search.** `build` (and `prepack`) ends with `core/contexts/search-build.ts`, which chunks the corpus and
  writes `dist/contexts-search.json`, embedding it on CPU with the pinned model of `core/contexts/search-embed.ts`
  (optional dependency `@huggingface/transformers`, weights downloaded once into `.runtime/models` and hash-checked;
  `STARCI_SEARCH_MODEL=off` builds BM25 only) for `contexts search`, which fuses BM25 and cosine, falls back to BM25
  when the model is absent, fuses the rankings of further phrasings given with `--also`, with no question judges the index (stale exits 1; `--execute`
  rebuilds it) and measures `--eval` on `core/contexts/search-eval.json`, whose questions carrying `miss` are the record of
  the rules agents missed ([contexts/README.md](../contexts/README.md) "When a rule was missed").
- **Host processes** run without a shell (`shared/exec.ts`; npm through the running Node), so no quoting breaks on
  Windows; git goes through `shared/git.ts`.

## The harness inside the CLI

### Ledgers

[contexts/harness/state.md](../contexts/harness/state.md) says where the files are; `harness/ledger.ts` owns
every path. A project ledger (`runtime.sqlite`) holds `workflows`; `plan_nodes`, `edges` and `graph_versions` (each
graph version's nodes with contract hash, node hash, routing hints and retry round, and why the version was recorded);
`tasks`; `attempts` (one per dispatch, with the router's pick record); `results` (immutable, one per attempt);
`check_runs` (every check of every verify with its status, exit code and detail: the tail of its output, at most `EVIDENCE_LINES` of `shared/output.ts` per tool run, with every value `redactSecrets` of `shared/secrets.ts` recognises redacted, which `task status` prints for the red checks of the newest verify); `seats`; `messages`; `events` (append-only); `prior_work`, which indexes by workflow, plan key, contract hash,
attempt and sha256 the one patch a key keeps for its next attempt (a KEEP or REPAIR settle, "Settling an attempt") in the
project's `prior/<sha256>.patch` store, deleted when that attempt settles (`harness/prior.ts`); `check_rows`, the green
check steps by input digest (`harness/check-reuse.ts`); and `meta`. The host's `machine.sqlite` holds only host-wide state:
`ledgers` (the registry keyed by the git common dir), `provider_health`, `provider_events`, `pool_quota`,
`pool_concurrency`, `route_picks`, `budgets`, `budget_raises`, `host_events`, `owner_requests`, the heavy-command
governor's `heavy_slots`, `cpu_samples`, `managed_cpu_samples` and `heavy_meta` (`harness/heavy.ts`), `project_supervisors`, one live
Supervisor row per project key (`harness/machine.ts`, `harness/supervisor.ts`), `supervisor_workers`, each `[Worker]` a
Supervisor dispatched (`harness/project-workers.ts`), and the Telegram channel's
`telegram_channel`, `telegram_notices` and `telegram_inbound` (`harness/telegram.ts`) with the ticket cards' `telegram_files`,
`telegram_mutes` and `telegram_pending` (`harness/telegram-tickets.ts`), and `tickets` and `ticket_waiters`
("Tickets" below, `harness/tickets.ts`).
A Kernel is a `seats` row of its workflow (role `kernel`); every seat holds a TTL lease (`lease_until`); `commands`
and `decisions` hold the coordinator protocol; `workflows.worktree` names a workflow's worktree and `tasks.worktree` a task's
own checkout. Seats stay in the project ledger.
Additive migrations bump the corresponding machine schema version or `LEDGER_VERSION`; migrations never drop. Every
store is opened through one function (`connect` in `harness/ledger.ts`), which reads its header first: a file that is
no SQLite database or a damaged one is refused `LEDGER_CORRUPT`, naming the file and its recovery, and is never written.

### Task states

`TRANSITIONS` in `harness/tasks.ts` is the one state machine, changed only through `setStatus`, a
compare-and-swap on the status it read (the loser of a race is refused `TASK_STATUS_RACE`):
`queued → running → reported → verifying → done | failed | awaiting_owner | cancelled`, plus `effect_unknown` (a
launch Orca could not confirm or deny, or a running task whose worker Orca reported gone). A launch that certainly
failed returns the task to `queued`; a red wave verify returns a `done` task to `failed`, and a wave whose deferred live
suite lacks a custody key, or declares keys the harness cannot read, leaves it `awaiting_owner` (its only ways out; it holds nothing either way); a verify with no verdict returns it to `reported` with no try spent, until one
result has reached no verdict `settleNoVerdictMax` times ([ops/liveness.yaml](../ops/liveness.yaml)): then the failure is
persistent and the task ends `awaiting_owner` with the last reason (`noVerdict` in `core/task/verify.ts`). A command
with side effects claims an intent on the task first: `cancelling` before a cancel stops seats or resets paths (a
verify or result arriving later is refused `TASK_INTENT_HELD`; a cancel refused half-way keeps it and resumes when run
again), `repair` when a preserve saved the work but could not put every path back (a held file on Windows); a task
with an intent keeps its worktree, and `task verify --recover` finishes the reset from the preserve's `manifest.json`.
Each task records its checkout (its Op worktree, else the one it was sent from), and verify, cancel and a failed result
act there whatever checkout the caller is in.

### Op worktrees

Every task of a workflow, under either runner, works in a git worktree of its own,
`<project state>/worktrees/<workflow>.ops/<task>` on branch `starci/<workflow>.ops/<task>`, cut when its seat starts (or
its inline step hands it out) from the head of the branch its workflow's worktree has checked out (an inline workflow
without one: the checkout it runs in), once that head declares the opt-in patterns its `allowPaths` need ("Opt-in patterns"), beside that worktree rather than inside it, since git keeps no branch below another
branch's name and a nested checkout would sit in the workflow's tree. It gets the product's hooks and, for each
node_modules folder of that checkout and each lockfile folder of its own, an install without npm: from the install cache
(below) when it holds the key of that folder's install inputs, else a link to the checkout's own folder when it has one (a
junction on Windows) (`ensureOpWorktree` and `linkInstall` in `harness/land.ts`).
Before the Op's work is checked (at seat start, once its prior work is applied, and in the worker's dry replay `task verify
--contract`), `refreshOpInstall` replaces every install that no longer satisfies the worktree's own lockfile (a task that
added a dependency) by the install of its own inputs, from the cache or by `npm ci` (below), recorded `op-install-refreshed`.
No path is held while a task works: two tasks may write the same file at once. Under the orca
runner the worktree is listed in Orca under the workflow's worktree as `[Op] <workflow>: <task>`, and the workflow's
worktree under the project's main checkout as `[Kernel] <workflow>` (`orca worktree set --parent-worktree`), so
Orca's worktree tree shows Supervisor, Kernel and Op whichever worktree each terminal runs in. A start sets it whether its
launch ends ready or unknown, and every `supervisor tick` lists each repository's worktrees in Orca once and re-applies the
lineage of any harness worktree of an orca workflow listed without its parent, recording `orca-lineage-set`, or Orca's
refusal with its reason as `orca-lineage-refused` once per reason (`reconcileLineage` in `harness/orca/lineage.ts`).
Concurrent starts of one task make its Op worktree one at a time, under a ledger lock per task. Every worktree the
harness made is removed once its owner's work ends ([contexts/authority/README.md](../contexts/authority/README.md)
"Worktrees"): an Op's by verify, cancel and a failed result at once, and by every `workflow step` for a task a fence,
a stall or a crash ended (`sweepOpWorktrees`); every other kind, and any orphan, by the collector `worktree gc`, which
`supervisor tick`, `supervisor accept` and `reject`, and a workflow step of a done or stopped workflow run
(`harness/worktree-gc.ts`). The collector is scoped to the repository's canonical Git common directory, including package
handoffs, retired projects and busy records. `worktree gc --path <directory> [--path <directory> ...]` exclusively selects
reviewed linked worktrees of that repository or canonical real direct-child Git-less remnants of its registered runtime
`worktrees/`. It refuses primary/caller checkouts, foreign or unproven paths, linked remnant roots, nested repositories,
special files, live owners and live or ambiguous holders, and performs no incidental host sweep. For Git checkouts,
preservation (`harness/worktree-preserve.ts`) keeps named branches, a durable HEAD ref, binary tracked/index patches,
opaque tracked, untracked and ignored file copies, and link metadata, excluding reproducible install and compiler/test
cache folders. A reviewed Git-less remnant instead moves atomically into the same project's `preserved/gc-*/checkout`,
retaining every regular byte including real `node_modules` and caches without reading contents or inferring a HEAD.
Its manifest records all links; `unlinkInstallLinks` unlinks dependency links only, with tree identity verified before and
after the rename and unlink. `quarantined` means complete custody; `custody-held` or `custody-changed` retains the capsule
for review and returns a red result. Unselected Git-less folders remain refused. Selection, provenance and liveness are
checked again before mutation. A Git checkout's removal then reaps it
(`removeWorktreeFolder` in `harness/land.ts`, `reapWorktree` in `harness/reap.ts`), in this order: it reads the process
table, closes every Orca terminal working there (each tab, then Orca's forced close `orca terminal close --worktree
path:<folder> --all`, which also stops a terminal no list shows), unlinks the install links with a plain unlink (never a
recursive delete through a link), has Orca forget the worktree when the run is an orca one or Orca lists it (`orca worktree
rm`, waited for until Orca no longer lists it or records the removal failed, since Orca's own watcher and terminal host hold a
workspace it lists), and then, for a folder under the harness's state, ends the processes that are the harness's there:
those it recorded starting in the Op worktree (`op_processes` of the host store: every run, detached and served program
the CLI starts there, git aside, through the spawn observer of `shared/exec.ts`, and the seat's shell and agent found working
in the folder right after Orca starts the seat, since Orca names no pid for a terminal), the heavy commands working there
(`heavy_slots`), every process whose working folder lies inside it (read from the process itself: its PEB on Windows,
`/proc` or `lsof` elsewhere, `harness/process-table.ts`) and every process under one of those, each hop started after its
parent so a reused pid never makes a stranger a child. Each is ended by pid (`taskkill /F`, or SIGTERM then SIGKILL after
a grace), a second read ends what the first kill left or started, and the reap is recorded `worktree-reaped`. Nothing is
chosen by its name; this process, its ancestors and Orca are never ended. Orca forgets a removal it could not finish once the
processes are gone, git removes what is left and prunes, and a removed worktree Orca still lists (a "Delete failed") is
dropped from Orca's list. A folder still held is never a failure of the settle: it is recorded `worktree-held` with its
holder (the processes still working in it, Orca still listing it, a handle tool's answer, or what was tried), retried by
`worktree gc` with backoff and reaped again each time, ticketed for Debug at the attempt cap (`harness/worktree-busy.ts`),
and listed by `worktree gc` and `host load`. An Op's worktree and its branch go together, only after its attempt is
settled ("Settling an attempt"), whatever the branch carries; every other branch is kept.

### Settling

`task verify` first stops the task's worker seats (refused `VERIFY_WORKER_LIVE`, nothing changed, when
Orca cannot confirm the stop), then builds a candidate from HEAD of the task's checkout plus its work under its
`allowPaths`, rebases it onto the head of the branch it lands on without a work tree (`git merge-tree --write-tree` with
the candidate's parent as the base, `rebaseCandidate` in `harness/land.ts`), and replays every check on a clean checkout
of that rebased commit, never in the worker's environment (a workflow task's heavy checks wait for its wave, below), so
what is verified is what lands; what the candidate misses
is read against the same staged snapshot. A textual conflict is never resolved by the harness: no check runs, the work
is preserved, the attempt ends `conflict` and the task fails without a verdict, and the Kernel gets a `conflict`
decision to amend the node on the new head, whose retry starts from the preserved work when the Kernel settles it `repair`. A task working in a checkout it
shares (one sent from the owner's checkout) records its checkout's tree as its baseline when its work begins
(`beginWork` in `harness/baseline.ts`), and a dirty file unchanged since then is left out of its candidate, its
`paths-only` stray files, the lint and typecheck of its `check run --task`, and its preserve and reset; an Op worktree
holds only its task's work and records none. Every candidate also meets the `lands` check, red when work under its `allowPaths` would not land
through the harness (a dirty file missing from the candidate, a commit without the `Starci-Task:` trailer made under
them while the task ran, as a worker that commits itself leaves, or a result naming files under them while the candidate
changes none, as a worker that wrote outside its checkout leaves; a worker's brief names its Op worktree as its repository,
`renderBrief` in `harness/brief.ts`), and the `secrets` and `loosening` gates of the
project's runtime tier ([policy/quality.yaml](../policy/quality.yaml)) on the files it changes, whatever its contract
says (`harness/clean-verify.ts`). Its scoped `starci check` runs over what the candidate changes, or, when it changes
nothing, over the tracked files under the `allowPaths` (`runScopedCheck` in `harness/run-checks.ts`), red when no step
ran; `check run` first builds the workspace dependencies whose entries the clean checkout lacks, or restores them from
the build cache (`core/check/workspace-deps.ts`, cache path in `harness/ledger.ts`), as
[contexts/project/lint.md](../contexts/project/lint.md) states. Green commits only those paths (never pushed; a candidate that changes nothing commits nothing and its result hash
reads the tree of its `allowPaths` at the head it settled on) and makes the task done and records its settle commit
(`tasks.settle_commit`) in one transaction; red preserves and resets its paths and fails it, but a red that names an opt-in slot
of a pattern the branch lacks is the harness's ("Opt-in patterns"): it declares the pattern and verifies again on the new head; either way the task's Op
worktree is removed once its attempt is settled ("Settling an attempt"). Every ending of an Op's task, under the land lock, also
clears the checkout it lands on, so the fast-forward never meets a dirty path and the task's work never stays beside the
branch: a red or conflict ending preserves whatever sits dirty under its `allowPaths` there as the task's work, which its retry
starts from, and puts it back (`land-escaped`, `preserveEscaped` in `core/task/verify.ts`); a green one clears every dirty path
the fast-forward writes or its `allowPaths` hold (modified, staged, a line-ending-only difference `git diff` hides, or
untracked), dropping one whose work-tree and index content are the head's or the candidate's and preserving the rest first
into `preserved/land-<task>`, which no settle deletes, all named in one `land-stale` event (`clearStale` in
`harness/preserve.ts`, run by `settle` in `harness/settle.ts`). A preserve that fails reaches no verdict and spends no try. A done task an older verify settled with
nothing while its result names files is returned by `task verify --recover`: its work is preserved from that checkout and
it fails `land-orphaned`, a harness cause (below), reopening its workflow when that had ended done. A verify holds its task's verifier lock throughout, and the land lock of the branch it lands on
(one per branch, `landLockKey` in `harness/land.ts`) only while its verified commit is integrated: an Op's lands by
`git merge --ff-only` in the target checkout, which moves branch, index and work tree together over the paths the
settle cleared, a task in the checkout it lands on by moving the ref. Verifies of one workflow run side by side;
when another task landed between a verify's rebase and its landing, it verifies again on the new head under the land
lock, so each lands on the head the previous one left. A lock's holder stamps a heartbeat, so a dead holder whose pid
Windows reused is taken over once the beat goes stale (`withSettleLock` in `harness/settle.ts`), and holds a lock at most
`verifyDeadlineMinutes` ([ops/liveness.yaml](../ops/liveness.yaml)), counted over the time its heavy commands ran and never
the time they waited in the heavy queue (`queuedSince` of `harness/heavy.ts`, which the beat stamps as `queuedMs`): at the deadline the holder gives it up itself
(`VERIFY_DEADLINE`, no verdict, back to reported, and work that resumes later lands nothing), and a holder still listed
past it counts as gone though it beats. A tool run ends at most a few seconds after its process exited or was killed even
when a grandchild keeps its output pipes open (`shared/exec.ts`). Git is the authority for landed: a task left verifying
by a verifier that no longer holds its verifier lock (dead, its beat stale, or past the deadline) is reconciled by `task
verify --recover`, which the settling half of every `workflow step` (`settleWorkflow`, so `kernel next`) runs on such a
task before it settles, and which `supervisor tick` and `supervisor next` run for every workflow the Supervisor
coordinates, so a filed result is verified and its worker's seat closed with no Kernel turn: done when the branch it lands on carries the settle commit (its message and `Starci-Task:` trailer after the head
the verify started from), else back to `reported`, which the same step verifies. Git runs through one runner (`captureGit` in
`shared/git.ts`) with `core.quotePath` off and `core.longpaths` on, and every path listing the harness parses is
NUL-separated (`-z`), so a non-ASCII or deep path is never quoted or cut.

### Settling an attempt

An Op reports, the harness verifies, and each ended attempt is settled once in its status by one of four decisions
(`settleDue` and `settleWork` in `harness/prior.ts`, recorded `op-settled`): MERGE,
a green verify that landed it; KEEP, a stop the harness owes a continuation (custody's `awaiting_owner`, a cause
`harnessCause` of `harness/revive.ts` names, a verify the host held, a waiter parked on a shared need); and, for a red the
task caused, its Kernel's decision, the `settle` of the command answering its red, question or conflict
decision: `discard` (the default) or `repair` (`recordSettles` in `core/kernel/driver.ts`; refused `COMMAND_INVALID` on a
command that answers no such decision, or holds it). A task with no Kernel (outside a workflow), or cancelled with no harness
cause, is DISCARD, and one whose Kernel answered nothing is DISCARD once its workflow ended or its key went on to a later
task. Until its decision nothing of the attempt is removed: its preserve folder, Op worktree and branch stay
(`removeOpWorktree` in `harness/land.ts` and `worktree gc` wait for it). KEEP and REPAIR store one patch for the key, the
attempt's newest preserve (with the commits its Op branch carried past its fork) under its `allowPaths`, and drop every
other patch of the key; MERGE and DISCARD drop the key's patch, since the attempt that applied it settled. Every settle then
deletes the attempt's preserve folders, so no partial work stays beside the store, and its Op worktree and branch go. The
next attempt of the key first settles any earlier one whose decision is due, then applies the kept patch at launch
(`applyPriorWork`, through `beginWork` in `harness/baseline.ts`), and its own settle deletes it: a key keeps at most one
patch, for one attempt. A cancel of a task whose worktree is already gone (removed out of band) has nothing to preserve: it
is cancelled at once, recorded `task-discarded`, and spends no try (`tryAfter` in `harness/tasks.ts`). `worktree gc`
drops every stored patch that is not its key's one kept patch (`pruneUnkeptPrior`, a `prior-dropped` event per row).

### Wave verify

The tiers are [contexts/authority/](../contexts/authority/README.md)'s; policy/quality.yaml `verify.tier`
picks where a workflow task's heavy checks run. In `wave` (the default) `task verify` splits the contract's checks
(`splitChecks` in `harness/wave.ts`): the heavy ones, a scoped `starci check` verb or any command check (typecheck, lint,
tests, a suite), are left to the wave and recorded `wave-due` when the task settles; the rest run in its own verify, and
a task left with no tool-running check gets no install or setup at all. A Supervisor's `[Worker]` leaves them the same way,
to Debug's round after it lands the worker's branch; a task sent alone (`task send`), or the `task` tier, runs every check
itself. `workflow step` (so `kernel next`, inline and orca alike) runs the wave (`runWave`) once the
batch in flight has landed (no task of the workflow live) and nothing more can be dispatched without it (no ready node,
or every ready node depends on a task of the wave); a ready node depending on a due task waits for it, and a workflow is
never done while a wave is due (`derivedStatus` of `harness/workflow.ts`). The wave writes its scope decision first
(`wave-scope`: the diff from the oldest settle parent of its tasks to HEAD, the changed files, the commands, what it
skips), then, on one clean checkout of the workflow's HEAD, prepares one install and every contract's setup, runs each
scoped check once over the union and each command once per cwd and argv (per task when it reads the task's result or
coverage). A red that names an opt-in slot of a pattern the branch lacks is the harness's: it declares the pattern and judges
the wave again on the new head ("Opt-in patterns"). Any other red check belongs to the tasks whose landed files its output names (every task that left it when it names
none): those tasks go `done → failed` with the red rows on their attempt (`wave-returned`), back to the Kernel like any
red verify, and every task of the wave is judged (`wave-judged`, `wave-verified`). `workflow wave <id>` runs a due wave by
hand, and `workflow wave <id> --final` a due final verify. A coordinator's turn (`kernel next`, `kernel submit`, `supervisor
next`, `supervisor tick`: `refuseHeavyWaits` of `harness/heavy.ts`) never runs heavy work itself: its step starts the due
wave, the verify of a reported task whose own checks run a tool (`verifyIsHeavy`) and the final verify as detached jobs
(`starci workflow wave`, `starci task verify`, `starci workflow wave --final`), one per job row (`harness/jobs.ts`: a job is
busy while its lock is held or its process lives), and a later step reads their verdicts.

### Install cache

A clean checkout and an Op worktree never run their own `npm ci` when the shared install exists: `cachedInstall`
(`harness/install-cache.ts`) keys an install by its inputs (`installKey`: the path and bytes of the lockfile, manifest and
.npmrc of the install folder and of each workspace member its lockfile names), Node's version and npm's
(`<state base>/cache/installs/<key>`, path in `harness/ledger.ts`), so a candidate whose lockfile or any manifest changed is
never served the base's entry. A miss runs `npm ci` in the checkout under a heavy-command slot, one fill per key across the
host, and copies its
node_modules into the cache (staged, then renamed into place), recording the links npm made to the checkout's own folders
(workspace members) relative to the install folder; a hit gives the checkout a real node_modules whose every package is a
link into the cache (a junction on Windows), those workspace links re-made to the checkout, and a marker. Before a checkout is removed, and when a leftover
one is pruned, every install link it holds (a node_modules that is itself a link, and every link inside a real one) is removed with a
plain unlink (`unlinkInstallLinks`), never a recursive delete through it.

### Heavy-command governor

The rule, the owner's, in one sentence: the host has one slot unit per `heavy.gbPerSlot` GB of its physical RAM (at least one; 64 GB at 4 GB a unit is
16), and each heavy command holds its full weight in units, for as long as it runs, so a gate or `app check` that runs several in turn takes each
step's units as it starts and lets them go when the step ends, and a running web or api server takes none.

The reservation is fixed before the request enters the queue. It takes all its units together or waits. The per-kind coefficients in
`heavy.workload` and the `host.resources` overrides drive `estimateMb`. Let F be the number of indexed JS and TS files below the command
working directory, K their indexed bytes divided by `bytesPerLine` and 1000, and L the lockfile size in MiB for installs.
Use `ceil(max(capMb, baseMb + perFileMb × F + perKlocMb × K + perLockMiB × L) / (gbPerSlot × 1024))`.
Each local command records a `heavy-memory` event in the host ledger. `starci host load --json` shows the latest 12 in `data.memory`,
including indexed file and byte counts, lockfile bytes, worker count, estimated and reserved MiB, units, observed peak, duration, exit
and signed error `100 × (peak - estimate) / estimate`. Each tree-rss sample sums the working sets of the root process and its descendants in one host snapshot. The peak is the maximum of these sums. samples and processesAtPeak report coverage. Shared pages may count twice, short spikes can be missed and Docker daemon workloads are external. The UAT wrapper reads cgroup v2 memory.peak for the container and reports the host Docker client separately. Missing peaks are null. Compare successful runs of the same workload and
measurement type before changing the coefficients. A failed or partial run is unsuitable for lowering a reservation.

A missing coefficient contributes zero. `starci host load` previews the weight for the current folder. The index omits generated, untracked and unstaged content. Recalibrate these estimates against measured
peaks. `test` uses the parent and the requested worker pool instead. The caps below are the minimum charges (4 GiB per unit, 28 cores).

| kind | what runs as it | planned | units |
|---|---|---|---|
| `install` | `npm ci`, `npm install` (measured 0.2 to 2.3 GB) | 3 GB | 1 |
| `build` | a package or CLI build, codegen, `build:modules`, `npm pack`, `npm publish`, `prepare` | 4 GB | 1 |
| `uat` | a uat container | 4 GB | 1 |
| `tsc` | a typecheck | 8 GB | 2 |
| `eslint` | one ESLint chunk of an app check | 8 GB | 2 |
| `appBuild` | a `build` @starci/hfs asks for: the api and web builds of `app stack` (`next build`), a compose build, pull or up, the CI-parity build of `app check`, the Sonar scan | 12 GB | 3 |
| `test` | a test or suite run: the jest parent and its workers | 2 GB + workers x 1.5 GB | 6 at 14 workers (1 for one worker) |

`appBuild`'s 12 GB is an estimate of a Next.js production build of an app the size of NIVO with its build workers, not a measurement; the CI-parity
build of `app check` prints the measured peak of its run, the number its cap takes once read. A row another CLI copy wrote without a weight holds
its kind's weight.

Every heavy command the harness spawns (tsc, eslint, a command check, a workspace or package build, `npm ci` or `npm install`, a contract's setup, a test
run, a uat container) runs through `withHeavySlot` of `harness/heavy.ts`: a row of one queue per host (`heavy_slots` in the host store, machine.sqlite,
`machinePath` of `harness/ledger.ts`: one file per host that every checkout, worktree and installed CLI copy resolves alike, see "Machine-wide slots"),
whose admissions the store's lock serialises. The row maps 1-1 to the work: `pid` and `pid_start` name the CLI process holding it, `child_pid` and
`child_start` the heavy command once spawned, and it is deleted the moment the command ends (its exit, an error or a signal; a holder killed outright leaves a
row whose pid is dead, dropped at the next admission or listing and logged in `slot_events`). A live row of an older CLI copy's own
`%LOCALAPPDATA%/starci/governor.sqlite` is foreign: read only, its units count against the cap until its command ends (`legacyHeavyRows`). `admission`
checks the head of the queue against the disk floor, the host command limit and the budget of `memoryBudget`. In units of
`heavy.gbPerSlot` GiB, let R be the free physical memory after the RAM reserve and startup promises, C the remaining commit
after its reserve and the same promises, and P the page budget. Round each down and clamp it at zero. The free units are
`max(0, min(physicalCapacity + P - used, R + max(0, P - borrowed), C))`. Without a commit reading P is zero and C is unbounded.
A process borrows the excess of its weight over R. The transaction writes this to its row and releasing that row returns the credit.
This limits admission. The operating system decides which pages reside on disk. A command just started counts against both
readings for `heavy.commitRampSeconds`, before all its pages appear in the samples. CLI and project tests size workers to the
available budget at dispatch. A command waiting for a slot holds no units.

The disk floor is the machine's, set in ONE place every CLI copy reads: `host.diskFloorMb` of settings.yaml (`harness/host-settings.ts`,
[contexts/harness/host.md](../contexts/harness/host.md) "Host settings"); `heavy.diskFloorMb` of ops/liveness.yaml is only the default of a host
that sets none. A waiting command reads the rules again at every admission attempt (`currentHeavyRules`), so a floor or a cap changed while it
waits reaches it without a restart. A command that does not fit waits in a first come, first served queue (`servingOrder`), holding nothing; only the
head may start, so a light command behind a heavy head waits with it even when it would fit, and the heavy one is never starved; every minute it prints its
place, why it waits ("9 of 16 slot units in use; next build needs 3") and who runs with the units each holds (`waitLine`). `starci host load` prints
the units in use and free, the weight of every kind, and the units of each running and queued command. A row whose process is gone is dropped at the next admission (`pidAlive`). A heavy command a running one starts (a
`starci check run` inside a command check) is admitted on its own: every child inherits `STARCI_HEAVY_PARENTS`, and an admission leaves those
ancestors' rows out of its count, since they wait on it. `starci app check` holds no row: each heavy child of its steps (a tsc program, an ESLint chunk,
the jest run, a CI build step, the boot proof, the contract compiler, the Sonar scanner) is admitted on its own the moment its step starts it
(`hfsNodeRunner` and `hfsCommandRunner` of `core/app/hfs.ts`); the room it hands @starci/hfs for its parallel children (`heavyRoomMb`) is how many eslint
children the free units admit, at least one, times the eslint cap, so it starts as many as can be admitted at once. `starci app check --release` reaches `hfsCommandRunner` the same way. A CI
runner (`CI` set) keeps no queue and no lock: its one job runs at once.

Process limits, never admission: each child runs below normal priority, a node tool under `--max-old-space-size` of its kind's `heavy.caps` (`heapFor`), a
uat container under `--memory`, a test run's parent under `heavy.testRun.parentMb` and min(`heavy.testWorkers` of the cores, cores - 1, the caller's
`workers`) workers (`testRunSizing`), jest and vitest as `--maxWorkers`, any other runner from `STARCI_TEST_WORKERS`, each worker held to
`heavy.testRun.workerMb` by `--workerIdleMemoryLimit` and a heap cap a preload gives every fork. A command that runs out of memory names the heap cap it
hit and the RAM free at its admission (`oomNote`). A command's timeout starts at its admission. A command not admitted records a `heavy-wait` host
event; waiting never fails it: a coordinator's turn is refused `HEAVY_DEFERRED` at once instead of waiting, and a command of `task verify` (or a process
it started) still in the queue at the verify's timeout, its contract budget (`withHeavyBound`), is refused `HOST_HELD` (exit 75): a host-held verify
reached no verdict and records `verify-host-held` on the task's attempt; the settling one returns its task to reported with no try spent and no count
toward `settleNoVerdictMax`, and the next step verifies it again. An attempt whose verify the host held and whose worker then filed blocked or failed
is harness-held (`hostHeldAttempt` of `harness/tasks.ts`): its retry spends no try and the decision on it no route of [ops/routes.yaml](../ops/routes.yaml).
A verify or wave stopped by the harness reaches no verdict (VERIFY_INFRA, `assertNoInfraFailure` of `harness/clean-verify.ts`): an install or setup out
of time, or an install red although the work changed no file an install reads, which also opens one harness-defect ticket (`INSTALL_RED_HARNESS`). Heavy
commands run through starci verbs: a raw `npx eslint`, `tsc` or `jest` takes no slot. `check heavy-sites` (a CI gate) is red for a spawn site in
`cli/src` that runs a heavy command outside the governor. The numbers are the `heavy` block of [ops/liveness.yaml](../ops/liveness.yaml).

### Harness runs and the orphan reaper

A run the harness starts for a caller (`slot run`, `lane gate`, `gallery shoot`, `app look`, each under its slot, and `app check`) records itself in
`<slot root>/_runs/<pid>.json` with its launchers, the two processes above it, each with its start (`harness/runs.ts` `registerRun`). A run whose
launcher is gone has nobody to report to: `starci ops reap --execute` stamps when it first saw that, and once the stamp
is `reap.graceMinutes` (ops/slots.yaml) old it stops the run's whole process tree (the server and browser of a shoot, the app check of a gate) and
logs it in `<slot root>/_reap.log`. A process the harness did not record is never touched, nor the reaper and its ancestors.
`starci ops reap --temp [--temp-minutes <n>] [--execute]` sweeps stale OS temporary files older than `--temp-minutes` (dry run first; `--execute` deletes).
`seat start` refuses `SEAT_RAM_LOW` while free memory is under the seat floor, which `workflow step` reports as a wait, and
records the hold (`seat_holds`: since when, on what memory) until the task launches or the floor admits again.
`workflow status` names why a node stands still instead of a bare state: a queued task the floor holds ("held: free RAM
2.6 GB below seat floor 6 GB (since 21:02Z)"), a verify waiting for a heavy slot ("held: heavy-command slot for test, 4 heavy
command(s) run, at the cap of 4 (since …)"), a task awaiting the owner with the reason its verify recorded.
`host load` prints the slots and how many run, the disk floor when it holds, the slots in use with each child's pid and RSS, the queue with how long each command waited
and why, the seat holds, and who holds the memory (`harness/host-holders.ts`): the top processes by working set, managed
(a recorded heavy command or seat, a process under one, or one working in the harness's state folder) or unmanaged (other
node, WSL and Docker, IDEs, agents, the rest), each command line clipped and redacted. Another app's `starci app` run is
unmanaged: the CLI alone makes nothing the harness's. When heavy admission or a seat launch has been held without a break
for more than `heavy.starvedTicketMinutes`, `supervisor tick` opens one `harness-defect` ticket per episode
(`HOST_STARVED`, `harness/starvation.ts`) naming how long each was held and the top unmanaged holders, for Debug; it is
never an owner question and the governor's rules do not change for it.
On Windows `host load` also reads the CPU of Defender's real-time scan (MsMpEng) and, at `scannerCpuPercent` or more,
prints the owner's `Add-MpPreference -ExclusionPath` command for the state base and every registered repository, which the
harness never runs.

### Machine-wide slots

Every slot of the host is a row of ONE store, machine.sqlite (`machinePath` of `harness/ledger.ts`, `machineStoreOf`): `STARCI_LOCAL_ROOT/machine.sqlite`
for a spec, else the file the host pointer `%LOCALAPPDATA%/starci/machine-store` (`~/.local/state/starci/machine-store` elsewhere) names, else, for a CLI
running from the harness checkout or any worktree of it, `<main checkout>/.runtime/machine.sqlite`, which it records in the pointer so a CLI installed in an
app's node_modules reaches the same file. No working folder, lanes folder or CLI copy splits it; under `node --test` without `STARCI_LOCAL_ROOT` a spec uses
its checkout's own store and never the host's. The heavy governor's `heavy_slots` (above) and the lane slots of `harness/slots.ts` live there, one table each:
`lane_slots` coordinates the lanes themselves (one gate of a lane at a time, the shared stack, shots, installs; ops/slots.yaml: each kind's count, burst,
free-RAM floor, poll and `warnMinutes`) for `slot take|release|list|run|kill`, `lane gate` (a fresh worktree's install is hard-linked from the per-repository
install cache, `harness/shared-install.ts`, and the gate prints its phase timings), `gallery shoot` and `app look`; `slot_events` logs every take, release,
reclaim and kill with who did it and the evidence (`harness/slot-store.ts`).

A lane slot maps 1-1 to a process: its row (`kind`, `n`) names the lane, the ONE process it lives as long as (`pid` with its OS `pid_start`; a take without
them is refused `SLOT_PID_REQUIRED`, `SLOT_START_UNKNOWN`), the command, the host's boot and, once spawned, the child running the work (`child_pid`). It is
inserted inside one transaction, so no two takers get one number, and deleted the moment its process lets it go (`withSlot`: the work's end, an error,
SIGINT, SIGBREAK, SIGHUP, SIGTERM or `process.exit`). A holder is reclaimed only on evidence (`judgeHolder`): a pid not alive (at once, inside the take), a
pid whose process started at another time, or a slot taken before this boot. Age is never evidence: past `warnMinutes` a slot is `old` and only listed. One
slot per lane and kind: a take returns the lane's slot when its process is the taker or one the taker runs under, and waits while another live process of the
lane holds it. A lock FILE in a lanes folder (`<root>/<kind.file>`, written by an older CLI copy or by a script itself) is foreign: never written, read in the
lanes folder named (`--dir`, `STARCI_LANES_DIR`, `slots.root`), in `<shared state>/slots` and in every lanes folder any CLI copy of the host was named before
(`slot_lock_folders`), it holds its number for every taker while its holder is not
proven gone (a line with no pid once its lane is proven gone, `proveLaneGone`) and is reclaimed, renamed aside first, on that proof. `slot kill <kind> <n>` and
`slot kill heavy <id>` are the last resort: they kill the process tree of the one process the slot maps to (a lane slot's holder; a heavy row's command,
else its holder) and free the slot, logging what they killed, and refuse `SLOT_KILL_REUSED` when the pid now runs a process started at another time and
`SLOT_KILL_UNPROVEN` when no recorded start matches. `slot list` shows every lane and heavy slot with its pid, child, age and command from any folder. The
rules a lane follows are [contexts/authority/lanes.md](../contexts/authority/lanes.md).

### Integration and e2e runs (`starci test integration|e2e`)

`starci test integration` and `starci test e2e` (`core/test/world.ts`) are a person's run of the world suites, on request only (R12): the app's own
`npm run test:<kind>` (the typecheck of the tests, then jest on that one project) under a heavy-command slot, with the switches the verb puts in the
child's environment. The suite runs on the world slots the app declares (`tests: { integration: { workers: n }, e2e: { workers: n } }` in `.starcistacks/application-stacks.yaml`, one file at a time when absent), the specs that declare `exclusive: true` alone after the parallel ones, and through the result cache of `@starci/jest-preset`: a spec file whose
inputs are unchanged since its last green run is skipped and reported `cached`; a new, changed or previously red file runs. `--full` sets
`STARCI_TEST_CACHE=off` (every file runs, the green ones are recorded), `--spec <path>` (repeatable) names the files to run whatever the cache says, and
`--workers <n>` sets `STARCI_TEST_WORLD_WORKERS=<n>` (n files at once on n slots, instead of the declared workers). The runner writes its report to the file `STARCI_TEST_REPORT` names;
the verb prints one line per spec file with its time, the counts and the time the cache saved, and answers them as json (`lines`, `ran`, `cached`,
`failed`). Red (exit 1) when a spec or the typecheck fails. The records are the app's, `.starcistacks/cache/test/<kind>/` (contexts/code/be/test.md
BE-TEST-17). Before it starts jest the verb asks the preset's `preflight` (`@starci/jest-preset/world-cache`, 2.11.0 and later); when every spec file of the kind is cached (and neither `--full` nor `--spec` is given) it reports them and starts nothing, no typecheck and no world, whose globalSetup would run before any runner could skip a file. A live-provider spec is still run through `starci test live`, which names its specs and so bypasses the cache.

### Custody into a live suite

A command check whose scoped jest run holds an opt-in live suite (a spec calling `useSandbox(...)` or
`useSandbox<Client>(...)`, named by the task's command or its own changed spec), and a worker's own run of one through `starci test live <spec...> [--run
<suite>]` (`core/test/live.ts`, made by the same `prepareSuite` of `harness/run-checks.ts` under a heavy-command slot,
the worker seeing only key names), reads the keys the suite's world declares from the app's
custody, the sealed members of `.starcistacks/<env>/<stack>/secrets` (the one `dev` unit, else the one unit that has secrets) in the
checkout the run executes (a wave's branch head, a verify's candidate, the worker's worktree), so a member sealed on a
workflow's branch is found before it reaches main, opened with the @starci/hfs code `app secret materialize` decrypts with
and the age identity found from the app's main checkout in the order of PROJECT-STACKS-5, and
hands them to that test run's child environment alone (`harness/custody.ts`): never a file, an argument or a log, and
every handed value is scrubbed from the run's output before it becomes evidence. The keys are read from each
`useSandbox(...)` call's options with the TypeScript compiler (the app's, else the CLI's): a literal array of strings, or
a `const` holding one in the spec or in a relative module it imports it from (`as const`, a type annotation or
`ReadonlyArray` alike), spreads included; an object element (`{ alias, resolve }`, a pool key the spec resolves itself)
is no custody name. A declared key no member holds, or holds empty or blank, refuses `CUSTODY_KEY_MISSING` ("custody lacks
OPENROUTER_API_KEY in dev"), one custody cannot open here `CUSTODY_UNREADABLE`, and a call whose keys reduce to anything
but string literals `CUSTODY_KEYS_UNRESOLVED` naming its `spec:line`, before the suite runs; each ends the task
`awaiting_owner` (from `verifying` in its verify, from `done` in the wave that runs its deferred tests), never red, its
try unspent, and the tick files it as the owner's blocking `question:business` on credentials, an unresolved declaration
as one blocking `harness-defect` (code `CUSTODY_KEYS_UNRESOLVED`) every such task waits on. A failed test run that still
reports keys as `TEST_WORLD_NOT_DECLARED` is never the task's red either (`assertKeysHanded`): a key custody holds is the
harness's failure, `VERIFY_INFRA`, no verdict and no try, and one blocking `harness-defect` ticket deduped by
`CUSTODY_KEY_NOT_HANDED`; keys custody holds none of refuse `CUSTODY_KEY_MISSING` naming them and end the task
`awaiting_owner` as a declared one does.
A worker's report is never the verdict of a run custody stopped: a `failed` or `blocked` result (no `--needs`) whose
output shows `TEST_WORLD_NOT_DECLARED` or a custody refusal (`custodyEvidence`) leaves the task `reported`, its work kept,
with a `custody-recheck` event on its attempt (`core/task/result.ts`); its node stays `reported`, not returned, so the
next step verifies it, and the verify runs the contract's checks with custody as above, the result's verdict keys set
aside (`recheckOf`, `ResultSource.setAside`): the suite's own exit is the verdict, in the task's verify and in the wave
alike. Green settles it, a genuine red fails it, and a key custody lacks ends it `awaiting_owner` as above.

### Skeleton parity reads the pinned hfs

An app is judged against the skeleton of the @starci/hfs version it pins and installs, never the CLI's own: a skeleton
change reaches an app only when the app raises its hfs and runs `starci app sync`, never through a check or a relay. A
command check that names a path inside the CLI's own hfs (the harness checkout's `packages/hfs`, or the copy the CLI
installs), as a contract spells a skeleton parity with `git diff --no-index --exit-code <harness>/packages/hfs/templates/be/skeleton/<dir> be/<dir>`,
reads that path inside the app's pinned hfs (`toPinnedHfs`, `harness/pinned-hfs.ts`): the version the checkout's lockfile
resolves for `node_modules/@starci/hfs` (else an exact package.json pin), from an installed copy at that version or else the
exact published version unpacked once into `<state base>/cache/hfs/<version>`. A checkout whose pin cannot be read makes the
check red, naming why; the check's detail names the version and copy it read. R253 (`HFS_CANON_COPY_DRIFT`) holds the
same law inside @starci/hfs.

### Result reuse

`check run` keys each typecheck and lint step by the digest of its inputs (`checkDigest` in
`harness/check-reuse.ts`: the gate, the judged files, the content of the package and the workspace packages it reaches
and of the repository's root files, dirty files hashed as they stand, Node's version and the tool's) and keeps green
steps in the project ledger's `check_rows`; a step whose digest has a green row is that row, reused and never rerun, in a
wave, in Debug's scoped round and before a push alike.

### Workflow graph

A workflow file (`starci/workflow`) is recorded as graph versions (`harness/graph.ts`) built for
a goal version (`harness/goal.ts`): goal text, acceptance ids and a scope ceiling (path prefixes, max tasks). Goal 1 is
the file's; `workflow amend --goal` (the owner or a Supervisor) records goal n+1 from a `starci/goal-change` file, based on goal n
(`STALE` otherwise) and idempotent by its cmdId. A node's hash is its contract hash and retry round; its dependencies
enter through early cutoff instead (`harness/reconcile.ts`): each dispatched task records the dependency tasks it ran
on, and a done task's settled result hash is the git tree of its allowPaths at its settle commit plus its output hash,
so a retry or edit upstream that lands the same result invalidates nothing below it. A node is ready when every
dependency is done; its ledger task is created only then, whatever paths other live tasks write. A workflow is done when every
node is done and, when a task names its composer (`composedBy`), its final verify is green: once per graph version
`workflow step` runs `check run --workflow`, which judges every deferred module in full, records the verdict
(`workflow-final-verify`) and blocks the workflow on a red one (`derivedStatus` in `harness/workflow.ts`). A replan is
`workflow amend --desired <workflow file> --based-on <graph version>` (the Kernel's whole desired graph, reconciled by
task key) or `--change <starci/workflow-change file>` (add, edit, remove, retry, accept); it records graph n+1
atomically (`STALE` on a moved graph, idempotent by `--cmd-id`) and is refused `WORKFLOW_INVALID` for an unfit contract, the
context budget judged only on a contract it adds or edits (a contract the current graph holds, done, unchanged or retried, is
admitted and keeps the budget it passed then: `buildGraph`, the admission rule of `context.budget` in
[ops/ops/README.md](../ops/ops/README.md)), `SCOPE_EXCEEDED` past the goal's
ceiling, and `GOAL_SHRUNK` when it drops a key of a graph planned under the current goal version that no key it adds
takes over (`assertDeliverables` in `harness/goal.ts`): only the first replan after a goal change may drop one. Define
and every replan are refused `TASK_NOT_SPLIT` while one task of a `perRecord` label works several Work records
([ops/ops/README.md](../ops/ops/README.md)), and `FLOW_INCOMPLETE` while a Work record a task is over has a step of its lane
([ops/lanes.yaml](../ops/lanes.yaml)) that is neither satisfied by evidence nor carried by a task of its label over it,
in the lane's order (`assertFlow` in `harness/lanes.ts`), judged on the workflow branch's head (its worktree, `flowCheckoutOf`)
where its records are written, whichever checkout asks; `kernel next` digests each record's lane, read on the same tree, as `lanes`. Each key is classified keep, continue, stale (a dependency's result changed: the Kernel accepts or retries it,
nothing is cancelled), rework (done and its contract changed: a new attempt from its previous commit with the contract
diff), redo-live (live and changed: cancelled through task cancel, which settles it discard, and relaunched), redo, add or
drop (live: cancelled; done: a generated `revert.<key>` node undoes the commits it landed, verified like any task,
unless the removal says `keepEffect`); the generated `relay.<need>.r<round>` node is a shared need's ("Shared needs"). `plan diff` prints the classification without applying it, and
`workflowActions` gives the step and `kernel next` the same per-key actions for the current graph. A red or stuck task
blocks its dependents and the workflow, naming the red checks; independent tasks keep going. A task the harness ended with no
red of its own (`harnessCause` in `harness/revive.ts`: a wave red not proven its own, a launch Orca fenced or one whose worker
never started its turn, a verify the harness stopped (VERIFY_INFRA) or its lock's deadline stopped, a done task returned
`land-orphaned`, an attempt whose walk met no app, every page it opened answering 5xx: `walk-unserved`, filed by `task result`)
carries its node no more, so the node is ready and its next dispatch retries it at the same try, its last included (`tryAfter` in
`harness/tasks.ts`, a `task-revived` event), up to `reviveMax` of [ops/liveness.yaml](../ops/liveness.yaml) per node, past
which its red names the cause. A retry past its contract's `budget.tries` is refused `TRIES_EXHAUSTED` (`retryOfNode` in
`harness/workflow.ts`) until `budget raise <workflow> --task <key> --tries <n>` raises that one node's tries (a `tries-raised`
event; by its Kernel, the Supervisor or the owner), the route out of a harness-caused exhaustion; a workflow-wide raise
changes only the workflow's ceiling. A workflow with tasks left is `near` its ceiling (`budget show`, `budgetOutlooks` in
`harness/budget-warn.ts`) once its minutes or tries reach `budgets.nearPercent` of [ops/routing.yaml](../ops/routing.yaml) or
fewer tries are left than tasks to run; `supervisor tick` then asks the owner one `question:business` ticket per ceiling (deduped
by `keyedFingerprint`, each later tick a repeat) proposing a raise sized to those tasks at the done tasks' pace, opened as the
Supervisor's so the answer wakes it, and the workflow-wide `budget raise` answers it. Every other retry is the Kernel's amend: the red or question decision carries its
one legal route of [ops/routes.yaml](../ops/routes.yaml), and `kernel submit` refuses `ROUTE_ILLEGAL` for a change off it (`harness/routes.ts`). A worker never changes its own checks; the Kernel amends them. `WORKFLOW_TRANSITIONS` in `harness/workflow.ts` is the one rule for workflow status
moves.

### Shared needs

A worker that finds a shared thing missing never builds it: it files `task result --status blocked
--needs <key> [--rule <id>] [--paths <p>...] [--note <text>]`, or a `needs` list in its output (keys, or `{key, rule, paths,
note}`). A key is `<kind>:<target>`, kind `capability`, `package` or `config`; a capability or config target is lowercase
dotted segments (`/` and `\` read as dots), a package target an npm name (`normalizeNeedKey`, `NEED_KEY_INVALID`). A reported
path under a shared root of [ops/needs.yaml](../ops/needs.yaml) names the key (`platform/http/x.ts` is
`capability:platform.http`), so two spellings of one need meet; `needs merge <into> <from>` folds the rest (`harness/needs.ts`).
The host store keeps one row per (project, key) in `shared_needs` and one per reporting task in `shared_need_waiters`: a need
opens once, every later report of its key attaches a waiter, and a report of a need that ended reopens it in a new round. Every
step of a workflow (`settleWorkflow`, so `workflow step`, `kernel next`, `supervisor next` and `supervisor tick`, inline and orca
alike) tends the needs its tasks wait on, own or resolve (`core/needs/tend.ts`): a task returned with needs is parked (`task
cancel`: its work preserved, its slot freed; no `question` is raised for it) and the need is routed by scope. Waiters of one
workflow with no path under a shared root reach that workflow's Kernel as one `shared-need` decision; waiters of two or more
workflows, a shared path or a `config` key reach the Supervisor as one `shared-need`; a `package:@starci/*` key reaches the
Supervisor as a package edit (`route: package`). Partition is the rule: exactly one owner per need, every other workflow waits
on it, a cross-workflow dependency recorded as its waiter rows, and no workflow copies another's landed code: define and every
replan refuse `NEEDS_REQUIRED`, with this route as guidance, a new task whose input names another workflow's branch
(`starci/<workflow>`, its Op branches included) or a commit another workflow's task landed (`harness/foreign-source.ts`). A Kernel answers with a `workflow-change` whose `need` is
`{key, resolver: <task key>}` (a task it adds or one its graph holds) or `{key, reject: <why>}`, or with an `escalation`, which
hands the need to the Supervisor (a `resolver` may list several task keys); the Supervisor answers with a `need-owner` command
(`workflow` the owner, whose Kernel then gets the `shared-need`; with `need.resolver`, the task keys that workflow holds, landed or
not, resolve it at once; or `need.reject`) or `supervisor dispatch --need <key>` (a `[Worker]` owns it; a package need fills
`--input package`, so its contract reads the package contexts and carries the `package-specs` check, and its worker's `pkg handoff` is linked to the need). A wrong answer (another key, an unknown or waiting
resolver, a resolver from the Supervisor, a need that moved on) is refused `NEED_ANSWER_INVALID` with how to answer, and the
decision stays open (`harness/need-answer.ts`, `core/needs/answer.ts`). A need routed past `needs.ownerDeadlineMinutes` of
[ops/liveness.yaml](../ops/liveness.yaml), or whose decision was answered with no owner, climbs one router: Kernel, Supervisor,
then an `escalation` of kind `owner` (`harness` for a package). The resolver is judged on every step: its tasks landed resolve the
need, recording every commit its keys landed, each attempt and round of each key in the order the branch holds them (each
carries its `Starci-Task` trailer: `keyCommits`), so a relay never carries a commit without the ones it stands on; a package edit resolves it once its
handed-off head is on harness main; a resolver failed, cancelled, removed or stopped, or one that closes a cycle (it waits,
through other needs, on a waiter of this one: `findCycle`), reopens it at its router in a new round with the reason named. A
need is resolved for a waiter only when its resolving commits are on the waiter's branch, so each waiting workflow's own step
first relays them (`relay`). The branch holds them when it holds their content: every file they change reads at its
head as at the last of them (`holdsFinal`), whatever older copy of those files it held. Else, under that branch's land lock,
every resolving commit that is not an ancestor of its head is replayed onto it in order by a three-way merge against the
commit's parent (`rebaseCandidate`, a cherry-pick with no work tree), only a commit whose merge changes nothing skipped (never
one judged by an equal patch in the branch's history), and the workflow's checkout fast-forwarded, once per need round and workflow, recorded as a `need-relayed` host event that `needs show` prints commit by
commit. A textual conflict moves nothing by itself and is never a dead end: it becomes work of the waiting workflow, one
generated relay node `relay.<need>.r<round>` (`relayTask` in `harness/reconcile.ts`, added by `amendWithRelays`) owned by its
Kernel like any task, built on the resolver's node (its label, inputs and checks), allowed the conflicting files and every file
the commits touch, whose contract is to apply exactly those commits preserving both sides' intent. That work is mechanical, so its
context is lean: its op's base, the conflicting files and the repository files the template reads (the Work records the
commits implement), with the need's evidence (each waiter's rules and note) in its details, never the template's pinned base or
its harness topic and canon files, and it is held to its op's context budget like any task; before its worker starts the
engine applies them up to the first that conflicts and leaves git's markers (`applyGenerated`). Its verify runs its label's
checks, a test run naming its source's test paths running the specs of every folder it relays too (every relayed file is a
changed file under its allowPaths, `scopedTests` in `harness/coverage-scope.ts`), and judges it as the transport of work the
source already settled: its first waiter (the first node that depends on
it, `composerOf` in `harness/graph.ts`) composes it, consuming what the commits export, so the composition rules on the relayed
files defer to that waiter, whose check and the workflow's final verify judge them in full; a context file its checkout lacks
(a Work record of the source's, on the source's branch alone) is read, by its brief, at the last relayed
commit as data (`relayHeadOf`), never copied onto the branch; and a finding its relayed files already held at that commit (the
same rule, file and message, whichever ESLint report printed it: a deferral's json findings print their message as the stylish
report does, `judgeDeferred` in `core/check/composition.ts`) is the source's baseline, judged there and kept as `baseline-findings` evidence, wherever `check run` judges them (as the node,
its composer or the final verify), a composition rule excepted (`core/check/relay-baseline.ts`); a red command check of the
node is run again, same argv and folder, in a clean checkout of that commit, and when it is red there with every finding the
node's run printed it is the source's red too: green, its detail saying so, the inherited findings a `baseline-findings` event
(`judgeAtRelayHead` in `harness/run-checks.ts`), while a finding the head lacks keeps it red. Every waiter of the need in
that workflow depends on it and stays parked with its work kept, spending no try, until it lands; the add is a `need-relay-conflict` event naming the node and the files, and the node's landing a `need-relayed` event
naming it. Like a revert node, a relay node's key and contract are the harness's own (no file adds or edits one), it is outside
the goal's scope paths, the Work records' lanes and the foreign-source rule, since it carries what another workflow's lane built.
Only a relay node its Kernel removed raises one Supervisor `escalation` of kind `conflict`, whose answer releases the waiters as
they stand. A waiter is released from each need on its own: its row of a need is marked released with that need's own relay,
and the waiter, once every need it waits on ended and the last of its rows is released, is retried in one amend, its new attempt starting from the one patch its park kept ("Settling an attempt") with a "Shared needs" section in its brief. A rejection
is taken back by `needs reopen <key> --reason <why>` (Supervisor, Debug; `NEED_NOT_REJECTED` for a need in another state): the
waiters the rejection released are parked again and a new round resolves through the newest task resolver a round recorded,
judged afresh, so the next step relays its commits; with none it opens at its router (`reopenRejected` in `harness/needs.ts`).
The relay is versioned (`RELAY_VERSION`, recorded as `relayVersion` on every relay event and waiter release, none reading as
1): a rejected need whose relay conflicted under an older version is reopened so by the router itself, once per version
(`relayReopenDue`), since that rejection ruled on the relay rather than on the need. Each reopen is a `need-reopened` event
naming who reopened it. `needs list` and `needs show <key>` read the store.

### Opt-in patterns

A slot of the hfs manifest that names a `pattern` is enabled only by `sides.<side>.patterns` of the app's
`hfs.json`, an app-root file every workflow shares and no task writes, so the harness owns those lists (`harness/hfs-patterns.ts`).
It reads which slots a task's paths lie in through @starci/hfs's own classifier (`starci app slot`) and declares each pattern
the branch lacks: before the task's Op worktree is cut (its `allowPaths`), before its verify (those and the files its result
names), and when a red of its verify or of its wave names an `HFS_SLOT_NOT_ENABLED` slot. The declaration adds the names to that
one list and keeps every other byte of `hfs.json` (`addToStringArray` in `shared/json-edit.ts`, proved by parsing the result), and
lands under the branch's land lock as a commit of its own (trailer `Starci-Harness: hfs-pattern`), the checkout fast-forwarded;
after a red the verify or the wave runs again on the new head, so the task spends no try on it. Each declaration is an
`hfs-pattern-enabled` ledger event (`hfs-pattern-refused` with the reason when it cannot land, a dirty `hfs.json` in the checkout
for one, and the task then meets the red as it stands) and lands as a shared need: `config:hfs.<side>.patterns.<name>`, resolved
by the first branch's commit, a declaration on another workflow's branch recorded as its relay (`needs show`). The commit belongs
to no task, so no task's diff carries `hfs.json`: no task is judged app-wide for a declaration, and what a pattern makes legal or red
is judged on the files a task lands in its slots. A task that changes `hfs.json` or another app-wide configuration file itself
widens its scoped check to whole packages, and that run is judged against the same run at its base: a finding already there is
the base's, recorded as a `baseline-findings` event and never the task's red, so it spends no try
([contexts/project/lint.md](../contexts/project/lint.md), `core/check/base-findings.ts`).
`contract check` names the patterns a contract's `allowPaths` need that the app does not declare yet.

**Seat launch.** The claim comes first, in one transaction: the queued task goes to running and an attempt and a
`starting` seat carrying the launch record are opened; only then is Orca called, so two starts never both launch.
Orca's `run-create` and `worker-start` run under retry-request ids derived from the attempt. The brief, the contract
copy and the worker's output file live in the project's state folder, and the spec only points at the brief (the
Windows argv cap). The effective agent and model are attested from `worker-show`; a mismatch closes the worker and
requeues the task. A certain failure is explained before the worker is released (`explainLaunchFailure` in
`harness/launch-failure.ts`, for an Op's and a Kernel's launch alike): at Orca's `agent_readiness` stage the agent terminal
its receipt names is read once, a screen at one of `blockedPrompts` ([ops/routing.yaml](../ops/routing.yaml)) is a
`blocked-prompt`, anything else takes its `failureSignals` kind; the seat keeps the explanation (`seats.failure_json`,
shown by `seat list`). An unknown outcome leaves the task `effect_unknown` with its worktree and seat open, and
`seat start <task> --resume --execute` replays the same requests.

### Package sources

An app pins npm versions of its `@starci` packages in committed files, and the lockfile resolves every one from npm. An unreleased
package edit reaches an app one way, the npm registry on this machine (`deps publish-local`, then `deps install-local`), the
mechanism in the doc comment of `core/deps/packages.ts`; nothing is linked or copied into `node_modules`. Every checkout of the app
(a worker's, a clean verify's, a wave's, a walk's over its install through `installCheckout` in `harness/install-cache.ts`, which
`uat run` calls through `prepareWorkspace` for each install its checkout holds) therefore runs the packages its lockfile names.
The push gate is
`judgePush` (`core/deps/push-gate.ts`), run by `deps check` (the app pre-push hook of
`@starci/hfs`), `release push`, `release cut` and an executed `app release`. A package is fixed on a package edit branch
(`core/pkg/edit.ts`): `pkg branch` cuts it into a worktree of the harness with a push guard, `pkg test <package>`
(`core/pkg/test.ts`) runs the package's typecheck and lint scripts its `test` does not run already, then `npm test`, in
`packages/<name>` of the newest package edit worktree of the app that changes it, each under a heavy-command slot, and
is the `package-specs` check preset, `pkg handoff` records it in the host store's `package_handoffs` for Debug, and `release push` and `release publish` refuse it to every role but
debug and owner (`PKG_EDIT_PUSH_REFUSED`). A package build installs only a stale install: one whose npm record (`node_modules/.package-lock.json`, read through a junction too) lacks a package of the lockfile at its locked version (`installSatisfies`), so a worktree that links a cached install builds against it however new its lockfile is. A stale install behind a `node_modules` junction or symlink is refused
`DEPS_INSTALL_LINKED` before npm changes it (`core/deps/packages.ts`):
materialize a private install, or unlink the link itself and install that checkout's lockfile, preserving its shared target; a real
`node_modules` another worktree of the repository links to is refused `DEPS_INSTALL_SHARED` the same way. Both hazards are the install
guard's (`harness/install-guard.ts`, contexts/harness/host.md "Dependencies through a link"), which `host guard <line>` applies to any shell
command line (every npm, pnpm or yarn command that writes `node_modules`, chained, in the background or wrapped; exit 1 on a deny) and
`host guard --hook` to a host's pre-tool hook input on stdin, answering its deny decision (`core/host/guard.ts`).

#### CI verdict and publication

`check ci` (`core/check/ci.ts`) reads a commit's verdict from `gh run list --commit <sha>` and from the runs of `publish.yml` named `publish <sha>`
(GitHub files a `workflow_run` run under main's head, not under the commit it publishes, so only that name links it; `publishRunsOf`). The
verdict is `pending` while any of those runs is not completed, `red` when any concluded in anything but success, skipped or cancelled (a failed `ci`
and a failed `publish` alike), `cancelled` when the only blemish is a cancelled run (a `ci` superseded by a newer push, a `publish` replaced in its
queue), `green` otherwise, `none` without a run and `unreadable` when GitHub cannot be asked; only `green` exits 0, so `requireCi` actions never act on
a commit that was cancelled, still publishing or failed to publish. `release push` and CI's plan measure from the head of the last `ci` run on main
whose conclusion is `success` (`ciBase`, the `base` step of ci.yml): a cancelled run never counts, so the next run diffs from the last tested commit and
`release publish` plans every version not yet on npm, however many runs were cancelled between. `release publish --tarballs <dir>` publishes
the `npm pack` tarballs a CI job packed after its tests (`name-version.tgz`, stamped with the commit's source digest and `gitHead`, never rebuilt;
a package without one is packed in place), up to four `npm publish` at a time (`pooled`), and reads them back together; `--execute` accepts a
commit on the remote main or the one cli-follow commit directly above its tip (`onMainOrFollowsIt`). `release affected` plans nothing for a diff that is a cli-follow
commit whose CLI version npm serves (`isDoneFollow`).

`release promote` (`core/release/promote.ts`) is the harness's train with no human step, run by `.github/workflows/promote.yml` after a green `ci` of dev
in a checkout of that run's commit (`--sha`): a dev that moved past it releases nothing (`moved`); a main dev lacks is brought back first through
`backMergeSettled` (`back-merged`); a dev holding nothing main lacks beyond `.cache` records releases nothing (`even`); else `check --release` on HEAD
(red refuses `RELEASE_PROMOTE_RED` and pushes nothing), the records it wrote committed as `check: release record for <sha>`, and `pushJudged`
(`core/release/push.ts`, the judgements `release push` makes) pushes HEAD to main, never forced. HEAD must be dev's tip (`RELEASE_PROMOTE_NOT_AT_DEV`).
Dry until `--execute`. `release back-merge` tries a push dev refused because it moved meanwhile again, `BACK_MERGE_TRIES` times (`backMergeSettled`), and
publish.yml's back-merge job runs it after every publish run of main that was not cancelled.

`app auto-release` (`core/app/release-auto.ts`) is an app's release with no human step, which `lane ci-watch` runs once the verdict of the dev commit a
landing pushed is green (`afterGreen` of `harness/dev-ci-watch.ts`, `releaseAfterGreen`, said and never thrown; the harness is skipped, it releases
through promote.yml). It fetches origin with its tags and reads dev's `package.json` version and the declaration's `release.tagPrefix` (`releaseTag`):
a dev that moved past `--sha` releases nothing (`moved`), a version whose tag exists is released already (`released-already`), and another release of
the app holding `<lanes>/_app-release-<repo>.lock` is `busy`. Else `inAppWorktree` of `core/dev/promote.ts` (a detached worktree at dev's tip, installed
and prepared as a lane is, under a gate slot, removed after; `dev promote`'s push from a worktree runs in it too) runs the app's own CLI for
`app check --release --execute`, then `app release push --execute` (`RELEASE_STEPS`). A red step refuses `APP_RELEASE_AUTO_RED` and writes
`starci/app-release-failure` to `<lanes>/_land-status/_release/<repo>-<sha>.json`, which `harness/release-notices.ts` turns into a `release` notice of the
owner's channel (`hostReleaseNoticesOf`, keyed by tag and commit). Dry until `--execute`.

#### A local registry

`deps publish-local` publishes a package edit to an npm registry on this machine and `deps install-local` installs it into an app like npm, with no worktree of the package and no copy (`core/deps/publish-local.ts`, `install-local.ts`, `local-registry.ts`, `lock-integrity.ts`). The registry is a Verdaccio container `starci-local-registry` declared as the compose service of [ops/host/stack/registry.yaml](../ops/host/stack/registry.yaml), a file of the host stack `starci` (image pinned by digest, published on 127.0.0.1:4873 only, its config in `ops/host/stack/registry.config.yaml`), with no login, its storage in the named volume `starci-local-registry-storage`, and npmjs as the uplink, so every package not published locally resolves as usual. The port is fixed. It runs only as the host service `local-registry` of ops/host.yaml: `host up local-registry` starts it, `host status` reports it, `host down local-registry` stops it (its storage stays), and an executed `deps publish-local` calls that same `host up` (`ensureRegistry`) when the registry does not answer, so a registry that answers is left as it is.

`deps publish-local` is dry until `--execute`. It publishes the packages the checkout changed since the base of its branch (`branchBase` and `changedFiles` of `shared/git.ts`), or those `--package` names (their build prerequisites are built, not published), building in the order `release affected` gives (a sibling a package installs or builds against first). Each package is published under the version committed in its folder, so the pins, the peer ranges (a canon's `~6.2.0` of `@starci/hfs`) and the check cache keys are the ones the npm build has. The package is packed in its folder (`npm pack`, its lifecycle scripts run there) and its tarball's manifest gets `starciSource`, the digest of the package's tracked source files (`core/deps/pack-stamped.ts`, `packStamped`; a work-tree file that differs from git is named by its bytes), the way `release publish` packs and stamps every package it publishes, so the local build and the npm build of one commit carry one digest and the check cache keys on it ([check-cache.md](../contexts/project/check-cache.md) "The fingerprint"). Two contents never share a version: `judgeVersion` asks npm for the version (`npmCopy` of `core/deps/npm-copy.ts`, pinned to npmjs), publishes one npm does not serve, publishes one npm serves only when npm's `starciSource` equals this source's, and otherwise refuses `PUBLISH_LOCAL_VERSION_TAKEN` (a copy npm serves without a digest cannot be shown equal, so it is refused too), in the plan and again on the source as built. A rebuild of a version the registry lists replaces its copy: `npm unpublish name@version --force`, then the publish. The plan and the publish judge the peer line (`judgePeerLine` of `core/deps/peer-line.ts`, the registry's packument of every workspace package read by `registryPeerLine`): a published version a workspace sibling peers, when no release of that sibling the registry lists or this run publishes admits it, or a sibling published with it whose range excludes it, is refused `PUBLISH_LOCAL_PEER_ORPHAN` by `--execute` (listed in the plan), since every app on it fails `npm ci` with ERESOLVE; a published range excluding the newest plain release the registry lists of the workspace package it peers prints `warning PUBLISH_LOCAL_PEER_LINE`. A sibling the registry does not list is left alone. The row schema is `starci/deps-publish-local` (`peerLine: { refused, warned }`). The publish carries the dist-tag `local` (which `install-local` reads) and refuses `DEPS_REGISTRY_UNREACHABLE` when npm cannot answer. This is not a release: CONTRIB-20 stands, nothing reaches npm.

`deps install-local <package>...` is dry until `--execute`. For each named package (`grammar`, `@starci/grammar`, or `starci-harness`, the one unscoped package of the harness, named by the CLI's own manifest; either with `@<version>` the registry lists) it takes the version its `local` dist-tag names (the last publish) and refuses `INSTALL_LOCAL_NONE` when there is none. It raises every requirement of the package in the app's tracked manifests (any dependency field, `overrides` included) to that version, adding an `overrides` entry to the root manifest for a package no manifest requires, drops the package's entries from `package-lock.json` (npm keeps a locked version that satisfies the pin, and with it the other build's resolved URL and integrity; `withoutLocked` of `core/deps/lockfile.ts`), and runs `npm install --prefer-online` per command with `--@starci:registry=http://127.0.0.1:4873/ --replace-registry-host=never` and, when `starci-harness` is among the packages (npm routes an unscoped name only by `--registry`), `--registry=http://127.0.0.1:4873/` too (`installFlags`): the registry is never npm's default, a `resolved` already locked to npmjs stays there, and no `.npmrc` changes. A failed install writes the manifests and the lockfile back, and a package whose lock entry did not resolve from the registry refuses `INSTALL_LOCAL_NOT_RESOLVED` and does the same. `install-local.json` in the untracked tool cache of the checkout (`toolCacheDir` of `@starci/hfs`, slot `app.tool-cache`, beside the check journal; an app holds no `.starciwork` there) records each package, its version and the specs it replaced.

`deps install-local --restore` is the one way back to npm's builds: it puts each recorded pin that still holds its version back (an entry it added is removed; a pin changed since is left and named), drops every lockfile entry resolved on this machine, runs `npm install --prefer-online` with `NPMJS_FLAGS` (npmjs named for the registry and for `@starci` on the command), so the lockfile's `resolved` and `integrity` are npm's even for a version the local build shared, refuses `INSTALL_LOCAL_RESTORE_INCOMPLETE` while the lockfile still names the registry or holds a harness package whose integrity is not npm's, and deletes the record. With no record and a lockfile naming the registry it refuses `INSTALL_LOCAL_NO_RECORD`. Nothing local may be committed: `judgePush` runs `judgeLocalRegistry` (`core/deps/local-refs.ts`) and `judgeLockIntegrity` (`core/deps/lock-integrity.ts`) first. The first refuses `DEPS_LOCAL_REGISTRY_COMMITTED` for a `package-lock.json`, `npm-shrinkwrap.json` or `.npmrc` committed with a loopback registry, including compact lockfiles with several `resolved` URLs on one line and JSON-escaped URLs; the second refuses `DEPS_LOCK_INTEGRITY` for a committed lockfile that holds a `@starci` package or `starci-harness` at a version npm serves with another integrity (a version npm does not serve is judged by the pin gates and the release plan). A committed pin only the registry holds is `DEPS_PIN_UNPUBLISHED`. Every `npm view`, `npm pack` and `npm publish` of the push gate and `release publish` carries `NPMJS_FLAGS` so a registry set in the environment never makes an unpublished pin look installable.

### Seats as a tree

`[Supervisor] <project>` (one per project, [state.md](../contexts/harness/state.md) "How a project is
found") > `[Kernel] <workflow>` (one per running orca workflow) > `[Op] <label> (<task id>) - <summary>` (one per attempt),
and `[Supervisor] <project>` > `[Worker] <project>: <topic>` (one per job the Supervisor hands out), each a real Orca agent, so
Orca lists a project's main checkout with its Supervisor, each workflow worktree under it with its Kernel, each Op worktree under that ("Op worktrees" above) with its Op, and each worker's
worktree with its worker. Every `supervisor` verb takes its project from the working directory (any checkout or worktree of the
project's repositories) or `--project <path>`. The owner runs `supervisor start` once per project: it reserves the
project's one Supervisor in machine.sqlite (`project_supervisors`, keyed by the Work-root repository's ledger id) and
launches the router's coordinator member (`orca agent launch --worktree path:<main checkout>`, terminal surface) in the
project's main checkout with a prompt naming its brief in the project's state folder (rendered from `ops/coordinators/`).
Its first command, `supervisor attach`, binds its terminal as coordinator of a new Run with a `[Supervisor] <project>`
task. `supervisor status` reads a project's liveness from Orca (with no `--project`, every live Supervisor's; one Orca lists
whose lease expired is `stalled (lease expired at ...)`, never alive),
`supervisor stop` closes its tab (the agent in it goes with it) and retires its row, and `supervisor ensure` starts one only
when Orca says it is gone (or replays a launch whose answer was lost), closing the old tab first; the host driver below does
the same for every project on every tick.
`project park [--project] [--execute]` (a dry run without `--execute`) frees a project of every agent and keeps everything resumable (`core/project/park-engine.ts`):
it records a `project-parked` host event first, pauses each running, blocked or paused workflow with the reason `parked: was
<status>[: <reason>]`, stops each live worker seat (an Op's or a `[Worker]`'s), a working task cancelled with `task-parked` in
the cancel's own transaction so its work settles KEEP as the key's one patch and its node comes back at the same try (revive.ts
`harnessCause` `parked`, counted toward no `reviveMax`), a task past its work only having its seats closed; then it closes each
workflow's Kernel terminal (`workflow-parked`, worktree and graph untouched), stops the Supervisor (`ended_by` `parked`), and
closes every Orca terminal of the project still listed (one a seat, Kernel or Supervisor record names, one working in a
workflow, Op or worker worktree, or one titled for the project) and force-closes each of those worktrees (`closeFolderTerminals`
in `harness/reap.ts`), recording on the event what it closed and what Orca still lists (`left`, exit 1 unless empty). Orca
itself keeps running. While parked, `ensureSupervisor` starts nothing for the project and no sweep counts a parked workflow as
coordinated, so no tick relaunches its Supervisor, Kernels or seats. `project unpark [--project] [--wait <seconds>]` records
`project-unparked`, starts the Supervisor and, once it attached, relaunches each parked workflow's Kernel on its own worktree
and restores its status (a running or blocked one runs again and is stepped, whose dispatch re-sends the parked tasks from
their patches; a worker's parked task is retried and launched); a Supervisor not attached within the wait leaves the rest to
`supervisor tick`, which finishes it (`finishUnpark`).
`workflow pause` records who paused (`by` on the `workflow-status` event: STARCI_ROLE, else the coordinator whose terminal
runs it, else the owner; `actorOf` in `core/workflow/actor.ts`); `workflow resume` refuses `WORKFLOW_HELD` from a Supervisor or
Kernel while the owner or Debug paused it (`pausedBy` in `harness/workflow.ts`), and `WORKFLOW_PARKED` to anyone while the
workflow is parked.
`workflow start` of an orca workflow runs only in the terminal of the Supervisor of the workflow's project
(`SUPERVISOR_REQUIRED` elsewhere): it makes (or reuses) the workflow's one git worktree (`workflows.worktree`, default
`<project state>/worktrees/<workflow>` on branch `starci/<workflow>`, forked from the header's `base`, HEAD of the main checkout by default; a `base` that names no commit is refused `WORKFLOW_BASE_MISSING`) and launches the Kernel by `worker-start
--run/--parent/--from` into that Supervisor's Run, titled `[Kernel] <workflow>`; `kernel start` relaunches one Orca reports
gone (any Kernel with `--replace`), or adopts a running workflow, under the same rule. A start first retires every Kernel seat
of the workflow still open (stopped, released, its tab closed) and refuses while Orca does not settle one, so a workflow never
holds two open Kernel seats (`startKernel` in `harness/kernel.ts`). Either records the workflow's coordinator (`workflow-coordinator`
event, `coordinator: supervisor`, `coordinatorOf` in `harness/kernel.ts`): a Supervisor sweeps only the workflows it owns in
its own project's repositories, and submits only for them (`PROJECT_FOREIGN`), and neither it nor `kernel start` (`KERNEL_FOREIGN`) touches one still
driven from a Kernel terminal another session adopted that no Kernel seat ever held, until Orca reports that terminal gone. The Kernel's first command, `kernel attach`,
adopts its terminal as coordinator of the workflow's child Run (taken back with `run-use` after a relaunch) and its
`[Kernel] <workflow>` task; every Op launches into that Run (`--run/--parent/--from` of the Kernel) inside its own Op
worktree ("Op worktrees" above), and verify lands it on the workflow's branch, so a relaunched Kernel or a retried attempt
continues from the code already there. Orca attests a caller that runs in one of its terminals as that terminal and fences a
`--from` naming another (`consumer_fenced`), and only a Run's coordinator may start a worker in it, so the Supervisor cannot
launch an Op as itself either: an Op launches only from the Kernel's own terminal (its `kernel next`) or from a process
outside Orca (`mayActAs` in `harness/kernel.ts`). A step run anywhere else, `supervisor next`, `supervisor tick` and the
amend a released need runs among them, settles and queues, and leaves each queued Op a `wait` for the Kernel (`launchWaits`
in `core/workflow/engine.ts`); `seat start` refuses such a launch before claiming the task (`CONSUMER_NOT_CALLER`). A launch
Orca fences anyway is a harness error: its attempt ends `consumer-fenced`, which spends no try or minutes, marks no stall,
reports nothing to the provider circuit and is no step of the lineage, and the task is queued again (`CONSUMER_FENCED`, a
`wait`, never a problem the Kernel acts on).

### Coordinators and their drivers

Coordinators decide; deterministic drivers do the rest, and a coordinator never ends its turn while its driver is its own
(it loops on the blocking `next`). `kernel next <workflow>` is the Kernel's driver: it drains the Kernel Run's mail, steps
the workflow (dispatch, verify, close seats), runs the budget ladder on its Ops (an attempt past its contract's
budget.minutes with no result is asked once to wrap up and file, then fenced `budget.graceMinutes` later as a red verify ends
one, both clocks leaving out the time the task's heavy commands waited in the heavy queue, those its verifies ran (tagged with
the task by `withHeavyBound`, a baseline checkout included) and those run in its own checkout (`taskQueuedMs` of
`harness/heavy.ts`), so the host's queue never asks or fences a task: seats closed, dirty allowPaths preserved and reset, the task failed `over-budget` with its try spent, its leases
released; `sweepOpBudgets` in `core/kernel/driver.ts`, `fenceAttempt` in `harness/fence.ts`; `supervisor tick` runs it too),
runs the stall ladder on its Ops (below), resolves an effect_unknown
launch through `request-show` with its attempt's request id (completed with a dispatch: that dispatch is judged by worker-show,
adopted when its worker started, fenced and the task queued again with no try spent when it never started its turn past
`stall.startDeadlineMinutes`; completed with none: replayed; absent past the deadline: stuck), holds the workflow `paused(orca-down)` while
Orca does not answer, and returns only one decision — `red`, `stale`, `question`, `conflict`, `goal`, `goal-change`,
`escalation-answer`, `shared-need` or `done`, with its evidence and a ledger digest — or `idle` after its wait. `kernel submit <file>`
applies one command: `workflow-change` (a change file or the whole desired workflow, through `workflow amend`),
`escalation` {budget, scope, conflict, owner, harness} or `handoff` (a Supervisor decision naming the repository, plus a
wake-up mail, or when Orca refuses the mail the Supervisor's loop prompt typed into its terminal: `mailOrType` of
`harness/orca/client.ts`, which the Supervisor's mail to a Kernel uses too; an `owner` escalation names its `topic` of `OWNER_TOPICS` {scope, money, credentials, legal, product} and may
propose a `default` with its `reason`, refused `COMMAND_INVALID` otherwise, in `harness/coordinator-commands.ts`); a command whose content (all but its cmdId, with its change file) was refused `poisonRefusals` times
escalates to the Supervisor (kind harness), and every later submit of it is refused at once (`COMMAND_POISONED`).
`supervisor next` sweeps the workflows the Supervisor owns in its project's registered repositories: a Kernel whose lease lapsed with no
progress past its TTL (a relaunch is not progress) is relaunched on Orca's word (gone, or idle), and once the relaunch
limit came with no progress the next relaunch pauses the workflow and escalates to the owner instead; a Kernel launch Orca
never confirmed (`launch-unknown`, or still `starting`) is reconciled, never launched beside: its dispatch (the one the failed
worker-start named, else request-show's receipt, else a replay of worker-start under the same request id) is adopted when its
worker started, when the Kernel's own `kernel attach` came through from that dispatch's live terminal, or when that live
terminal printed after the launch (Orca may keep such a worker at `start_unknown`); while it waits, and before it is adopted on
its terminal's print (the paste itself prints), a dispatch left pasted in the agent's composer, its marker anywhere on a row or
wrapped over two, is submitted again with a bare Enter (routing.yaml `pendingComposer`, for Ops too, and before any stall nudge
of an idle Kernel or Op); a live terminal that stayed quiet is never
fenced (waited on past `stall.startDeadlineMinutes`, escalated past `effectUnknownDeadlineMinutes`); only a worker Orca reports
gone, or one never started past the deadline whose terminal Orca no longer lists, is fenced, closed `launch-failed` and
relaunched once, and only once the fence held (`resolveKernelLaunch` in `core/supervisor/driver.ts`); a live Kernel idle at
its prompt meets the stall ladder; every open `owner` escalation that is a `product` choice carrying a default is decided on that
default (`ruleDefaults`, by `defaultRuling` of `harness/coordinator-commands.ts`: the escalation answered by `default:<Supervisor>`,
its Kernel given an `escalation-answer` whose ruling is the default, an `escalation-defaulted` event keeping the reasoning), so the
owner never sees it; it returns the project's oldest `escalation`, `handoff`, `shared-need` or `kernel-undecided` (a decision its Kernel left undecided, below) the Supervisor rules, then the oldest `owner-request` (`supervisor ask` and the Telegram bridge record
it in the project's mailbox, machine.sqlite `owner_requests`, and mail the Supervisor's Run as `kernel submit` does, `askSupervisor` in
`harness/owner-ask.ts`), and only then, once each (a `decision-relayed` event), one awaiting an answer from outside: kind
`owner` with no default it may rule, which the owner answers, or `harness`, which Debug answers (`awaitsOwner` in
`harness/coordinator-commands.ts`); each is filed as its ticket first ("Tickets"). A `next` blocking on its wait renews its caller's lease every `nextPollSeconds`. `supervisor submit <file>` applies `goal`, `goal-change` (goal version n+1), `stop` or `need-owner` ("Shared needs"),
or a ruling in a Kernel's place, the Kernel's own `workflow-change` or `escalation` answering a `kernel-undecided` decision,
and its `answers` close decisions and owner requests (each recording the command's cmdId) (the escalating Kernel of another workflow gets an `escalation-answer`); a `stop` ends
every open decision of its workflow.

### Supervisor dispatch

The Supervisor works through workers (`core/supervisor/workers.ts`). `supervisor dispatch --brief <file|text> [--need <key>] [--label]
[--repo] [--allow]... [--input name=value]... [--check <preset>]...`, from its terminal, makes the worker's own worktree of `--repo` (default the
project's Work-root repository, or any other checkout; a `@starci` package fix stays in the app's repository with
`--input package=<name>`, and the worker cuts its own package edit branch, `pkg branch`, and hands it off) at `<project state>/worktrees/<worker>` on branch `starci/<worker>`, queues in that repository's ledger a task
whose contract is the brief on the label's op (default `code`; with no `--allow`, its one report file) plus its checks
(`workerContract`): each `--check` preset of ops/checks.yaml, its arguments taken from the `--input` of the same name (a
name no preset has is refused `CONTRACT_UNKNOWN_PRESET`), and for a package fix of a label that needs a behavioural check
the `package-specs` check of its package, with `side=package` filled where the op declares it, so
it reads the package contexts of ops/ops/code.md; a harness fix (`--input side=harness`) reads CONTRIBUTING.md, the
branch tier and the generated section index of this file (`contexts/harness/cli-sections.md`, `contexts anatomy` keeps it
fresh), never this whole file, and opens the sections it needs with `contexts anchor`; a contract still unfit is refused `CONTRACT_UNFIT`
with a `fix:` line per problem the dispatch can answer (the `--check` and `--input` that supply a behavioural check, the
package input that fits the context budget), before any worktree is made,
records the worker in `supervisor_workers`, and launches it as `seat start` does (`startSeat` with the Supervisor as
coordinator: `--run/--parent/--from` of the Supervisor, title `[Worker] <project>: <topic>`), routed by the label's worker
tier. Every `supervisor next` round from the Supervisor's terminal tends the project's workers (`tendWorkers`): it pings each
running one past its launch grace (Orca's word that it is gone makes it lost), closes the seat of one that reported, failed
or was lost, and launches the queued ones into free slots; then it returns, after the escalations and handoffs the
Supervisor rules and before owner requests, each worker completion once as kind `worker` (`nextWorkerEvent`). `supervisor
accept <worker>` settles one that reported done with `task verify` (green commits on its branch, red fails it), `supervisor
reject <worker>` cancels a live one, and `supervisor workers` lists them with their seat's liveness. A project runs at most
`projectMaxWorkers` worker seats at once (ops/routing.yaml), every open worker seat of its repositories' ledgers and its own
workers elsewhere counted together (`projectSlots` in `harness/project-workers.ts`): a dispatch past it waits queued, and a
Kernel's launch past it is a wait whose task stays queued (`launchTask` in `core/workflow/engine.ts`), before any route is
picked, so the cap never sends work to another provider.

### The host driver

The host driver keeps the tree alive with no LLM awake. `supervisor tick --execute` is one idempotent pass for a scheduler to run
every minute (without `--execute` it is a dry run; `--loop` repeats it in a foreground terminal, every `stall.watchSeconds`, and once a new build of the
CLI's dist stands it starts its replacement from that build, detached onto its own stdout and stderr, records a
`supervisor-watch-reloaded` host event and exits, so it never ticks with modules a build replaced and one loop process runs): first the terminal sweep
(`harness/terminal-sweep.ts`) closes the tab of every Orca terminal the harness made — its handle recorded by a seat of a
registered ledger or a Supervisor row, or its title `[Op] `, `[Kernel] `, `[Supervisor] `, `[Worker] ` (or Orca's `worker-task_` inside a
workflow worktree) — that Orca lists orphaned or that no open seat, open Kernel record or live Supervisor holds (an unrecorded
one only once quiet past `effectUnknownDeadlineMinutes`), and never touches any other terminal (the dry run reports what it
would close and does nothing else); then it records Orca's full terminal list, by which a pool count (`runningWorkers` in
`harness/machine.ts`) leaves out a seat whose terminal Orca no longer lists, and closes `launch-failed` every Kernel launch of
any registered ledger still unreconciled past `effectUnknownDeadlineMinutes` with nothing of it alive
(`harness/stale-launch.ts`), so an abandoned launch stops holding a slot; a ledger `project retire` retired is read by none of
it (retiring also removes the project's harness worktrees, their work preserved, and detaches the repository from Orca's
project list with `orca project setup-delete` once Orca lists no other worktree of it); then `ensureSupervisors` keeps
the Supervisor of every project that owns a running or blocked orca workflow (a paused one brings none back), or whose last Supervisor ended by anything but the
owner's `supervisor stop` or `project park` (started when Orca says it is gone; a parked project gets none); then, acting for each attached Supervisor (its terminal as
`--from`, its lease left to its own calls), it finishes a pending unpark of its project, then runs the Kernel sweep of that project's repositories with the Ops' stall
ladder and the ready-idle wake of each owned workflow (below), and that Supervisor's own ladder. A host store of version 2 kept one host Supervisor in its
`supervisors` table; a workflow whose Kernel was launched into that Supervisor's Run is adopted by its project's Supervisor
on the first tick (a `workflow-coordinator` event naming `adoptedFrom`), its Kernel left running there while Orca shows
that terminal, and relaunched into the project Supervisor's Run once the tick retires the host row (ended when Orca reports
its terminal gone, never deleted; `adoptFromHost` in `core/supervisor/driver.ts`). The scheduler that runs it is registered by the `host` verbs below.

### The desktop app's API

`starci ui` (`core/ui/`) serves the contract of the StarCi Harness desktop app
(`core/ui/contract.ts`, the one owner of the types, which the app in [app/](../app/README.md) imports) on 127.0.0.1 with a bearer token it prints beside its URL; CORS answers only
the Tauri origins and the app's dev server, and a Host that is not that loopback address is refused. Its reads go through the
readers behind the read verbs (`core/ui/read.ts`: the registry's repositories and projects, each ledger's workflows, graph,
seats, decisions and events, the host store's circuits, quota and Supervisors, the router's recorded pick or a dry run, the
lanes' flow, `config list`); the owner's inbox is the open Supervisor decisions `awaitsOwner` names. Every write runs its verb
in-process as the owner, one at a time (`core/ui/write.ts`): `workflow pause|resume|stop`, `config set`, a new goal and a
ruling. Both of the last are the `goal-change` a Supervisor relays (acceptance and scope kept; a ruling keeps the goal, carries
the ruling as its note and answers the escalation), written as an owner command file in the project's state folder and applied
by `supervisor submit`; each inbox decision carries that exact command. A task's answer carries the last rows its open seat's
terminal renders, read from Orca once per request (`terminalRead`), never polled. `/api/events` polls each ledger's newest event id, the host store's rows and the settings files every second while a
client listens and sends each change as a `data:` line, with a heartbeat comment every 15 seconds (`core/ui/live.ts`).

### The host

[ops/host.yaml](../ops/host.yaml) lists what a host runs for the harness (Orca, Docker, the Supervisors, the
scheduled tick, the Telegram bridge), each with its check, its start and how it is installed; `harness/host.ts` reads it and runs every argv
without a shell. The owner runs `host install --execute` once: on Windows each schedule is a `StarCi <name>` scheduled task whose
action is `wscript //B <state base>/host/<service>.vbs`, which runs the `.cmd` beside it with its window hidden (changing
to the runtime root, setting the service's environment, appending its output to its log, every token quoted), so the
scheduler's command line carries one quoted path; without `--execute` it prints that argv and both files and writes nothing (and so does
`host uninstall`), and other platforms are refused (`supervisor tick --loop --execute` in a terminal serves there). `host status` reports each service up, down or not
installed with its evidence, and lists every other StarCi-named task (a disabled one as legacy) without changing it;
`host up` starts what is down in `requires` order; `host uninstall` removes only the schedules ops/host.yaml declares.

A VPS an app owns is a host file, `.starcistacks/hosts/<host>.yaml`, read by `starci host plan <host>` (read-only over SSH: the difference between the file and the host), `host apply <host> --confirm` (runs that plan; nothing undeclared on a shared host is touched, `HOST_MEMORY_FLOOR` refuses a plan that would leave the host under its floor, an owner-only input missing holds its step as `needs-seal`) and `host status <host>` (health and usage against limits per platform, addon and component, and each domain's HTTPS answer); `--dir` names the app, `--file` a host file elsewhere. Its shape, codes, providers and gaps are [contexts/harness/host-config.md](../contexts/harness/host-config.md). A host file may `use:` the addon catalog of `ops/host-config/catalog` (13 categories, one ACTIVE tool each with its aliases, the others IDLE; `starci host catalog list`), and `starci host catalog test --id <id> | --all` installs entries in a throwaway docker:dind or rancher/k3s sandbox, never a real host.

The host also keeps one docker compose stack, `starci`: the shared SonarQube, its public tunnel, the local npm registry and the gate and tunnel of
the host's embedding model. Its files are one folder, [ops/host/stack/](../ops/host/stack/) (`sonar.yaml`, `tunnel.yaml`, `registry.yaml` and the
registry's `registry.config.yaml`, `embeddings.yaml` with its `embeddings.Caddyfile` and `embeddings-tunnel.yml`), one Compose project, and each
container of it is a service of ops/host.yaml with `stack: starci`: `sonar-postgres`, `sonar`, `sonar-bootstrap`, `sonar-tunnel`, `local-registry`,
`embeddings-gate` and `embeddings-tunnel` (the last two behind `embeddings`, the host's native Ollama, which no container replaces; what they
serve, their auth and their limits are [contexts/harness/host.md](../contexts/harness/host.md) "Host services"). `starci host up --stack starci` brings the whole stack up (idempotent: what is up is left alone), `host status --stack starci`
reports it and `host down --stack starci` stops it; a stack no service declares is `HOST_UNKNOWN_STACK`. The services are
each behind `docker`. A check is an `argv` or an `http` URL (a status, and with `json` a body value): `sonar` is up when
`GET 127.0.0.1:9010/api/system/status` says `UP`, `sonar-tunnel` when `https://sonar.starci.org/api/server/version` answers 200,
`embeddings` when `127.0.0.1:11434/api/tags` lists `qwen3-embedding:4b` (a `json.includes` over `models.*.name`, any position), `embeddings-gate` and `embeddings-tunnel` when
`GET /v1/models` without the token answers 401 on `127.0.0.1:11435` and on `https://embed.starci.org`, `sonar-postgres` when its container is healthy, `sonar-bootstrap` when its one-shot container exited 0, `local-registry` when
`127.0.0.1:4873/-/ping` answers. `host up` runs `docker compose up -d --no-recreate <service>` only for a service whose check is
down, so the running `starci` containers are adopted (same project name, container names and named volumes) and never
recreated, and no volume is touched; the registry starts like them, `docker compose up -d --no-recreate local-registry` of ops/host/stack/registry.yaml (a file of its own, so it starts without the SonarQube secrets; its storage is the named volume `starci-local-registry-storage`, so what was published survives a removed or recreated container; its healthcheck is the same ping), and is the container `deps publish-local --execute` also ensures through `host up local-registry`; `host status` reports it by its ping. `host down <service>...` stops a
service and what requires it, dependents first, with `docker stop` (a service with no `stop`, the bootstrap job among them, is
left alone); it never runs `compose down` and removes no container or volume, and it refuses to run with no service named
(`HOST_DOWN_NEEDS_SERVICE`). A service's `start.secrets` (`SONARQUBE_DB_PASSWORD`, `SONARQUBE_ADMIN_PASSWORD`,
`CLOUDFLARE_TUNNEL_TOKEN`, `EMBEDDINGS_API_KEY`, `HOST_SERVICES_TUNNEL_TOKEN`, all in policy/security.yaml `secretKeys`) are resolved by the loader below into the environment of the
one compose process, never argv, a file, output or evidence; an unset one is `HOST_SECRET_MISSING`, naming the key. These
services register no schedule: Docker's `restart: unless-stopped` brings the containers back with Docker Desktop. Never `down -v`.

`starci os exec --script <file> [--cwd <dir>] [--stdin-env A,B] [--timeout <s>] [--execute]` (`roles: ["owner"]`) is the local-host
counterpart to `starci vps exec` for host operations no CLI primitive covers ([contexts/harness/host.md](../contexts/harness/host.md#host-operations-facts-to-primitives)).
A dry run prints the detected runtime, the script's sha256, and the script body without running anything; `--execute` enforces
`install-guard` (`harness/install-guard.ts`), passes `--stdin-env` values from stdin into the process environment without printing
them, streams redacted output, and appends an audit record to `.runtime/os-exec.log`.

### Roles and machines

`starci config init` previews initialization of private `.config/settings.yaml` and `.config/vps/` without reading alternate paths. Apply with `--execute`. `starci vps import <id> --from <folder>` reads a reviewed
`<folder>/vps/<id>.yaml` and creates the file with `--execute`, refusing an overwrite. `starci vps schema` prints the editor schema.
`starci vps plan <id> --app <checkout> --app <checkout>` checks the shared platform graph and repository requests offline.
Include outside reservations once via `--reserved cpus,memoryGiB,diskGiB`. The plan never deploys or grants access.
See [Install from one file](../contexts/harness/managed-vps.md#install-from-one-file) for the contract and scope.

`starci host up|status|doctor --host <name>` work on a machine of this host's settings.yaml (`.config/settings.yaml`, never pushed,
written by `starci vps add|set|remove`; `local` always there) and the union of the services its roles turn on
([ops/host-roles.yaml](../ops/host-roles.yaml): `app-host`, `starci`, `monitor`, `ci`, `edge`, `dev`; `cli/src/harness/host-roles.ts`,
`machines.ts`, `host-machine.ts`, `core/host/machine.ts`). `status` judges each one running, adopted (found by its image under another
name), partial, missing, unsupported or unbuilt, with its drift, and lists in `--json` `data.endpoints` every served model's endpoints in
router order (local first). `up` is a dry run that observes the machine; `--execute` adopts (recorded, never redeployed or restarted),
deploys only what is missing through its deployer (`host up` of ops/host.yaml here, `vps service|monitor|ci|ui|edge up` on a server, a
host-compose adapter of `harness/host-compose.ts`), waits for its health and rolls it back when it never turns healthy (`--no-rollback`
keeps it), under a local lock and a lock on the server (`HOST_BUSY`); no app stack is touched. `doctor [--host <name>]` (default `local`) is a pure read-only service and embedding-parity probe: it makes one real call per running
service, compares the embed vectors of every machine serving `starci.embed` (`HOST_EMBED_MISMATCH`), and reports config and image drift
without changing anything. Codes: `HOST_MACHINE_UNKNOWN`,
`HOST_MACHINE_EXISTS`, `HOST_MACHINE_LOCAL`, `HOST_ROLE_UNKNOWN`, `HOST_ROLES_EMPTY`, `HOST_SERVICE_UNKNOWN`, `HOST_SERVICE_UNBUILT`,
`HOST_UNREACHABLE`, `HOST_BUSY`, `HOST_EMBED_MISMATCH`, `HOST_IMPORT_INVALID`, `HOST_SSH_KEY_MISSING`, `MACHINES_INVALID`. An app
environment's `hostServices` (contexts/harness/host.md "What an app needs") is judged before `app check --env prod` and `app stack deploy`:
`HOST_SERVICE_MISSING`, `HOST_ROLE_MISSING`, `HOST_MACHINE_UNKNOWN`, `HOST_NEEDS_INVALID`; a host with no settings.yaml does not judge.

### Host secrets

`harness/secret-env.ts` is the one reader of a credential: `lookupSecret(key)` returns the key from the
process environment, else from `.config/secret.env` at the harness root (the folder above policy/; the private, git-ignored
`.config/` beside settings.yaml, the one place: a `secret.env` at the root is not read), parsing dotenv lines (`KEY=VALUE`, `export`, quotes, `#` comments) and
keeping no other key. It reads only the keys [policy/security.yaml](../policy/security.yaml) `secretKeys` lists and refuses any
other `SECRET_KEY_UNLISTED` before it opens the file; no message, envelope or evidence carries a value. A host service
(`telegram-bridge`, `supervisor tick`) reads the file itself, so a key `host up` strips from its environment still arrives. A compose service's `start.secrets` name keys the loader hands to that one start (`startEnv` in `harness/host.ts`).
[.config.example/secret.env.example](../.config.example/secret.env.example) names every key the host's `.config/secret.env` holds. A provider key the owner sets once
for several apps (`OPENROUTER_API_KEY`) reaches each app's sealed custody through `app secret set --env <env> <member> <KEY>
--from-host <HOST_KEY>` (`core/app/secret.ts`): the CLI reads HOST_KEY through the loader and hands the value to @starci/hfs as
the stdin `set` reads, so no shell, argument, output, error or evidence carries it; an unlisted key is `SECRET_KEY_UNLISTED`,
a listed one the host lacks `HOST_SECRET_MISSING`, and `--from-host` names exactly one key. Without it, `app secret set --env <env>
<member> <KEY>...` prompts on a terminal for each key with masked input and reads redirected stdin otherwise (the whole of it
for one key, one `KEY=value` line per key for several), sealing every key in one write. `SOPS_AGE_KEY` is one of
`secretKeys`: every `app` verb (`runHfs`) and `harness/custody.ts` hand @starci/hfs the loader's reader of it
(`hostAgeIdentity`), read only when neither the environment nor the app's own `.claude/secret.env` selects an identity. It looks in
this CLI's own `.config/secret.env`, then in the harness home's (`harnessHomeOf` of the verb's directory: the nearest ancestor that is a
harness checkout or whose `.claude` is one), then in the main checkout of the git repository this CLI is a linked worktree of
(`mainCheckoutOf`, read from the files git keeps, no git process), so a CLI an app installs, which carries no `.config/secret.env`, and a
lane-built CLI in `<lanes>/<lane>` both find the host's key without a copy of it. An app keeps its custody in `.starcistacks/<env>/<stack>/secrets/<member>.enc.yaml`
under the app's `.sops.yaml`. Another shared key is one line in `secretKeys`, its entry in
`.config.example/secret.env.example` and one `set --from-host` per app.

### The owner's Telegram channel

The owner's channel is the Supervisor's terminal, the desktop app and Telegram
([ops/telegram.yaml](../ops/telegram.yaml), `harness/telegram.ts`, `harness/telegram-bridge.ts`). The bot token
(`tokenVariable`) comes from the secret loader above; a verb that would call the bot without it refuses
`TELEGRAM_NOT_CONFIGURED`, naming the key and where it is set, `connect telegram status` reports its `source` (never its value),
and every error text has the token replaced. `connect telegram discover-chat` reads the bot's updates once and stores the one private chat that wrote to
it (`--chat` picks among several) in machine.sqlite `telegram_channel`, never in a repository; no fact older than that moment
is sent. A notice sweep (`connect telegram notify`, every bridge cycle, and every `supervisor tick` once the token is set and the
chat stored, its failure reported and never failing the tick) sends, oldest first and at most `sendPerMinute`,
each fact not sent yet across every registered ledger, after filing every escalation the Supervisor cannot rule as its
ticket, of the kinds ops/telegram.yaml `notices` lists (by default `question` alone: only what needs the owner's decision): a
question ticket put to the owner (`question`, `ticket:<id>:ask`: project, workflow, topic, the question, the proposed default,
how to answer) and, while it stays live, its reminder every `reminderHours` after the card went out, a reply to the card with
its buttons keyed by the count of periods elapsed (`ticket:<id>:remind:<n>`), so at most one per period however often the
sweep runs; a defect ticket's opening and its close (`defect`), once per state and round, only when it is blocking or seen more
than `ticketOccurrences` times and while the owner has not muted them; an owner request a Supervisor command took up
(`request`); a workflow that is done, blocked or stopped (`workflow`), keyed by its status and a hash of its reason, never by
its goal or graph version, which a Kernel amending a blocked workflow bumps every minute (`workflowNoticeKey`); and a failed run of an automatic release
workflow of a registered repository (`release`, `harness/release-notices.ts`: the workflows `releaseWorkflows` names, read with `gh run list --status failure`
at most every `releasePollMinutes` per repository and workflow, keyed `release:<project>:<run id>`), told once per run as a failure to fix, never a question. A kind left out is
never read and never sent; it stays on `/tickets`, `/status`, `ticket list`, the harness UI and the monitor's report. A ticket's notice is its card
(`harness/telegram-tickets.ts`): the one banner of ops/telegram.yaml `banner`, uploaded once and then sent by the file id
Telegram keeps it under (machine.sqlite `telegram_files`, uploaded again when its content changes), its Vietnamese HTML
caption the ticket's facts (id, kind, severity, title, project, workflow, occurrences, what was tried; a question's proposed
default; an end's commit, reason or answer), and an inline keyboard whose callback data is `tk:<action>[:<ticket>[:<choice>]]`:
a defect's "Xem chi tiết", "Giao Debug" (`ticket take` for Debug), "Danh sách ticket" and "Tắt tiếng 1h" (defect notices wait
`muteMinutes`, `telegram_mutes`); a question's "Đồng ý mặc định", one button per `--option` its asker listed, and "Trả lời
khác…" (the owner's next text answers it, `telegram_pending`); a fix's "Xem commit" (`commitUrl`) and "Mở lại". Each fact is claimed in `telegram_notices` by its key before it is
sent, so it is sent once; a failed send is tried `sendTries` times. `connect telegram bridge run` holds the host's one
bridge seat (pid and beat; a second bridge exits while the first is alive) and loops a sweep and a `getUpdates` long poll;
each update is claimed once in `telegram_inbound`. A message of any chat but the owner's is ignored and logged by its chat
id, never its text; the owner's reply to a live question ticket's notice, or `/answer <ticket> <text>` (`default` accepts the
proposed default), answers that ticket as the owner's; any other reply to a notice, `/answer <id> <text>` or `/ask <project>
<text>` is recorded as an owner request of that project by the owner (`askSupervisor`, as `supervisor ask` does), which wakes
its Supervisor; the owner gets one short receipt either way (an answer's is `Answered <ticket>: <answer>`). `/status` sums up
the workflows of every registered ledger in one message: per project the count by status, each blocked workflow with its
reason and each running or paused one, then the questions awaiting the owner and the open defect tickets. `/tickets` lists the open tickets, blocking first, with a button per
ticket and "Đã đóng hôm nay"; `/ticket <id>` shows one in full, its evidence, waiters and red tail redacted. A button press
(`callback_query`) is acted on only from the owner's chat, through the ticket functions the verbs use, then answered
(`answerCallbackQuery`) and its card's keyboard edited to the new state (`editMessageReplyMarkup`); a press from any other
chat is ignored and logged by its chat id. `connect telegram bridge status` (alive, stale or absent) is the host service's check.

### Tickets

What the Supervisor cannot resolve within its authority is one ticket in machine.sqlite `tickets`
(`harness/tickets.ts`): a defect (`harness-defect`, `package`, `launch`, `verify`, `routing`, `other`) for Debug, or a question
(`question:business`, `question:code`, `question:spec`) for the owner, with its severity, evidence (task, attempt, seat,
decision, the red tail, redacted), what was tried, its proposed default, who opened it (role and Orca terminal) and every role
that reported it. A ticket is deduped by its fingerprint (a defect's kind, error code and module, else its normalized title;
a question's kind and normalized title): a repeat bumps `occurrences`, reopens a `fixed` defect for another round, and finds an
answered question answered. `supervisor next` from the Supervisor's terminal, every `supervisor tick` and every notice sweep
file each open `owner` escalation `awaitsOwner` holds, with or without a topic, as a `question:business` ticket (its topic,
its `default` as the proposed default), each `harness` escalation as a blocking `harness-defect` ticket, the escalation
waiting on it in `ticket_waiters` (`ticketEscalation`), and each task left `awaiting_owner` as a blocking `verify` ticket
naming its verify's last reason (one a custody block left as the owner's `question:business` on credentials, or as the
`harness-defect` of the harness module it names), the task
waiting on it (`ticketEscalations`); `supervisor next` sends the owner's Telegram
notices in the same round when it filed one (`tickNotices`), as the tick does; the Supervisor files anything else with `ticket open` (roles supervisor, owner, debug:
the monitor), whose `--task` and `--decision` wait on it and whose `--default` and `--option` are a question's answers. `ticket list [--status] [--kind] [--project]` is Debug's queue, blocking first,
then by occurrences; `ticket show` reads one; `ticket take` (debug, owner) marks a defect in-progress; `ticket close --fixed-by
<sha> | --wontfix --reason | --duplicate <id>` (debug, owner) ends it, a duplicate of a live ticket handing over its waiters;
`ticket answer --answer | --accept-default [--reason]` (the owner, and the bridge for a Telegram reply) answers a question. Owner
feedback is the kind `feedback` (`core/ticket/feedback.ts`, every writing role): `ticket open --kind feedback --title "<words>"`
records the owner's words verbatim with the day given, `ticket close <id> --kind feedback --target-kind <kind> --target <t>`
closes it on a target that resolves (kinds `grammar`, `cli`, `app`, `rule`, `context`, and `root-fix`: the commit that fixed the cause, a sha of the harness checkout or `<repo path>@<sha>` of another repository, verified with git in that path; a rule with no enforcer is held by review) or `--target-kind declined --reason <why>` (no target) when the owner or lead decided not to act, and `ticket list --kind feedback --status overdue` exits 1 on an item open past
`feedback.openMaxDays` of ops/liveness.yaml or a closed one whose target no longer resolves. An end is
recorded with who gave it and why, releases every waiter and wakes the Supervisor of each waiter's project (and of the
ticket's, when the Supervisor opened it) with an owner request by the closer naming the ticket, the fix or answer and what it
released (`wakeOnClose`); every later brief of the workflow lists it under "Answers" (`harness/brief.ts`).
The **stall ladder** (`harness/stall.ts`, thresholds in ops/liveness.yaml `stall`) reads no screen: a seat with work pending (a
Supervisor decision it rules, never an `owner` or `harness` escalation it waits on, or an owner request, or a Supervisor's
expired lease alone, its loop stopped; a Kernel decision or a node its driver acts on; an Op's unfiled running task) and no driver call (lease
renewal; an Op's output) for `idleMinutes` is stalled when Orca says its agent is idle at its prompt (`terminal wait --for
tui-idle`, or no output in `terminal list` and worker-show and no dispatch heartbeat for `quietMinutes`). It is nudged with its
role's loop prompt (`terminal send`, one claimed `stall-nudged` event per nudge, at most `nudgeMax`); a nudge unanswered past
`nudgeGraceMinutes`, or a stall after the last nudge, gives it up (`stall-gave-up`): its member records a `stalled` outcome and
its provider circuit the kind worker-show's failure words name by `failureSignals` (capacity, rate, quota, auth), and no circuit at all when they name none (a plain stall is the model's, judged by its outcomes);
an Op is fenced and its task failed `stalled` for the Kernel to retry, and a Kernel is relaunched and a Supervisor replaced
on the coordinator tier's listed order (another member only while the circuit or quota takes the first out, `decide` in
`harness/router.ts`); a member that gave up `coordinatorStallMax` plain stalls of the same seat within
`coordinatorStallWindowMinutes` raises a `harness` escalation. The Kernel relaunch limit escalates to the owner; a Supervisor replaced that many times
with the same decision waiting is left for the owner. A Kernel alive by Orca's word whose dispatching workflow holds ready or
queued tasks and no live Op since the later of its last progress and the seat's launch, while its project has a free worker
slot, meets the same ladder from the tick (`readyIdle` in `core/supervisor/driver.ts`): past `readyIdleMinutes` it is typed
`prompts.readyIdle` naming the ready tasks, once per seat and idle spell; past `readyStallMinutes` it is given up and relaunched
as remedy 2 does, once per seat (`ready-idle-woken` events). Work the Kernel leaves undecided meets the tick the same way
(`decisionIdle` in `core/supervisor/driver.ts`): an open Kernel decision, or a failed or returned task whose last decision
was answered without moving it while no escalation of that answer or of a Supervisor ruling on it is open, past
`decisionIdleMinutes` (from the later of that decision, the task's last change and the seat's launch) types the Kernel
`prompts.decisionIdle` naming each, once per seat and item; past `decisionStallMinutes` the item is handed to the Supervisor
as one `kernel-undecided` decision per item and clock (`handUndecided`), carrying the Kernel decision in full and the task's
evidence (label, state, try, result, output, red checks, routes and gate, the tasks it holds up), and none is ticketed; one
whose item the Kernel decides meanwhile is superseded. Neither relaunches the Kernel (`decision-idle` events). The Supervisor
rules it in the Kernel's place with the Kernel's own `workflow-change` or `escalation` answering the `kernel-undecided`
decision (`RULING_COMMANDS` in `harness/coordinator-commands.ts`): admitted under the Kernel's route and need checks on the open
Kernel decision it rules (`rulingAsKernel`), applied as the Kernel's command (`applyKernel` in `core/kernel/driver.ts`), the
Kernel decision answered by its cmdId and a `ruled-by-supervisor` event recorded (`recordRuling`), which `kernel next` returns
in its `rulings` once to the Kernel seat (`supervisor-ruling-told`). A ruling escalation is only of kind `owner` or `harness`
(`RULING_WITHIN_AUTHORITY` otherwise, and for a product choice that carries a default), so it alone becomes a ticket: a
question to the owner or a defect for Debug. A route a ruling takes counts toward its limit as the Kernel's does. Nudges,
wakes, give-ups and a ruling told are never progress.

### Coordinator commands

A command is a `starci/command` file (json or yaml): `cmdId`, `kind`, `workflow`, `basedOn` {graph, goal}, `answers`
(decision ids), and its kind's field (`change`, `goal`, `escalation`, `handoff`, `mode`, `need`, `hold`; `project` for the Supervisor),
plus `settle` (`discard` or `repair`) on a Kernel's answer to a decision on a task ("Settling an attempt").
A `workflow-change` that answers a red, question or conflict decision on a task with no change and no need holds
the task where it stands, and names the one condition that releases it (`hold`: `ticket`, `commit` on harness main, `need` or
`time`; `tasks` names, by plan key, the tasks a hold keeps beside those whose decisions it answers, and with `tasks` a hold
needs no open decision at all, so a Kernel holds a key on an open ticket alone) and is admitted off the decision's route (`assertHold` in `harness/holds.ts`); the hold is a `task-held` event, the
task leaves `decisionIdle` while it holds, nothing runs it again meanwhile (a shared need's release leaves a held waiter, or
one a live ticket's `task:<id>` waiter holds, parked: `holdOf`, `ticketHoldingTask`, core/needs/tend.ts), and `releaseHolds` (every `settleWorkflow`, so every tick and step, and
`wakeOnClose` for a ticket's close or answer) releases it once the condition is met (`hold-released`): a task the harness ended
comes back to ready at the same try (`hold-revived`, past `reviveMax` too), any other has its Kernel decision reopened. It is
admitted before any side effect into `commands` with its sha256 (an `applying` intent row): a known cmdId replays its
outcome, other bytes refuse `CMD_CONFLICT`, a stale `basedOn` refuses `STALE`. Decisions are raised once per fact into
`decisions` and closed by the command that answers them, or superseded when the ledger moves past them. Mail (`orca
orchestration send|check`) only wakes: an Op mails only its Kernel, a Kernel only its project's Supervisor and its Ops, a
Supervisor only the owner. A Kernel stays the Dispatch of the Supervisor Run that launched it, so every mail to the Supervisor
(`wakeSupervisor`: an escalation, question or handoff, and an owner request) picks its sender at send time, the caller's
terminal when its seat's Run is the current Supervisor's, else the Supervisor's own terminal, which Orca accepts where it
refuses a Dispatch of a replaced Supervisor's Run (`dispatch_run_mismatch`); a mail Orca still refuses is replaced by the
Supervisor's loop prompt typed into its terminal (`mailOrType`). A Kernel takes a question only from a sender of its Run tree (its own Ops' terminals or its
project's Supervisor's); any other sender's mail is a `mail-impostor` event and is dropped. A repository Orca does not know is registered by its main checkout (`orca repo add`), so a workflow worktree is listed under its repository, and the call retried once. A
seat's terminal lives exactly as long as the seat: its tab is closed right after Orca fenced its worker (released, or ended and
retained), and the tick's sweep closes one that outlived it (`closeWorker` in `harness/orca/client.ts`). Inline workflows touch nothing in Orca: the chat agent is
their Kernel, and `kernel next` returns `idle` naming its next task.

### Routing and liveness

Routing and liveness are data: [ops/routing.yaml](../ops/routing.yaml) (tiers, pools, balance, quota, Orca usage,
provider circuit and its half-open probe, outcomes, qualification, scoring, AIMD concurrency, the workflow and project
parallel caps, workflow budgets, and the
`coordinators` tiers: a Supervisor or Kernel is routed through the same circuit, quota, probe, scoring and balance as an
Op; the router's steps are [ops/README.md](../ops/README.md)'s) and
[ops/liveness.yaml](../ops/liveness.yaml) (thresholds, the Orca answers that prove a worker gone — anything else is
unknown, never dead — the `coordinators` block: seat lease, Kernel and Supervisor TTLs, relaunch limit,
effect-unknown deadline, conflict wait, poisoned-command refusals, and how long `next` waits — and the `stall` block of the
stall ladder and the host driver). `starci route show --label <label>` prints a pick step by step; a
label naming a coordinator (`supervisor`, `kernel`) explains that seat's pick through `pickCoordinator`.
