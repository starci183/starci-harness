# Authority

Who may edit, commit, merge to main, push and publish, and which checks each role runs. This folder is the one owner of
those facts; every brief, role table and op file points here and restates none of it. The rules hold the same under both
runners of [harness/axes.md](../harness/axes.md), `inline` and `orca`, and the same for Debug's own lanes, the
Supervisor's workers and an app session: a mode or a role changes who acts, never which tier a step runs.

## Three tiers of checks

| tier | file | when | runs |
|---|---|---|---|
| 1, branch | [branch.md](branch.md) | every edit on any branch or worktree, by any role | at most a fast typecheck or lint of exactly the touched files |
| 2, wave | [wave.md](wave.md) | once a batch lands on one tree, before it moves to main or a workflow finishes | one scoped round on the merged tree, its scope written first |
| 3, CI | [ci.md](ci.md) | after the push | the full suite; on the harness, after a green dev, the train to main, then the npm publish of new package versions and the back-merge |

Package and Grammar edits follow [packages.md](packages.md). Heavy work runs once, as late as it can and on the most
merged tree there is: a check a later tier runs anyway is not run earlier, and running everything by default is a defect.

## Roles

| role | edit | commit | merge to main | push | publish | tiers it runs |
|---|---|---|---|---|---|---|
| Owner | anything | yes | yes | yes | yes, through a push CI publishes | none required; CI judges |
| CI (the harness's promote.yml and publish.yml, as `HARNESS_BOT_TOKEN`) | the release record (`.cache/check`) and the cli-follow commit only | those two | main of the harness: dev's tip after a green dev `ci` and a green `starci check --release`, by fast-forward (`release promote`) | main (the train, cli-follow) and dev (the back-merge), never forced | yes: every version main's green `ci` tested ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20) | 3; the train runs the full harness check itself |
| Debug | harness settings (`config set`); code through its own lanes | merge commits of what it lands | dev: its lanes, a workflow's or `[Worker]`'s branch, a package edit branch; main moves by the train CI runs, and `release push --execute` stays Debug's when CI cannot | main (`release push --execute`, routine once green) | through CI, which publishes what the train moved to main; `release publish --execute` only as the fallback with the owner's yes (rules.md rule 5) | 2 after merging, once per batch it lands |
| Supervisor | nothing: it dispatches a `[Worker]` for any edit, a package edit included | no | no | no | no | none of its own: `supervisor accept` runs the worker's tier 1 verify |
| Kernel (an orca workflow's seat) | contracts and the workflow file; never product code | no: the harness commits a green task | no | no | no | 2 when a batch of tasks lands and before its handoff |
| Worker (an Op under a Kernel, a `[Worker]` under the Supervisor) | its contract's `allowPaths`, or a `@starci` package on its package edit branch | only on that package branch; the harness commits a green task (a `[Worker]`'s on `starci/<worker>`) | no | no | no | 1 |
| inline agent (the chat session that is Kernel and worker of an `inline` workflow) | its task's `allowPaths`, one task at a time | no: the harness commits a green task | no | no | no | 1 per task; 2 when a batch lands and before the workflow finishes |
| app session (a chat session working in a product repository outside a workflow) | the product, on its branch or worktree; a `@starci` package only on a package edit branch | yes, on its own branch | the product's main, for its own branch, through the full gate (promoting `dev` to main is that step, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1) | the product's main (`release push --execute`; the dev CI watcher releases a green dev's untagged version by itself, `starci app auto-release`, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1 item 6) | no: the package edit goes to Debug | 1 while editing; 2 before it pushes |

`inline` and `orca` follow the same tiers: the inline agent holds the worker's tier 1 and the Kernel's tier 2, and a
Kernel seat holds tier 2 for the Ops it coordinates. Mail, Op worktrees and the harness commit are
[harness/roles.md](../harness/roles.md)'s; a verb's own `roles` and `effect` ([cli/README.md](../../cli/README.md) "The
verb standard") are how the CLI holds this table where it holds it.

## Worktrees

**A lane or agent worktree is removed only by `starci lane remove <worktree-path> [--discard] [--execute]`** (`cli/src/harness/worktree-remove.ts`;
a dry run is the default). Never `git worktree remove --force`, `rmdir /S`, `robocopy` or a recursive delete on one by hand: on Windows npm
makes directory junctions (`node_modules/@scope/pkg` to a workspace folder, a node_modules to another install) that git, robocopy and
`rmdir /S` follow, so one such removal can empty another lane's node_modules and delete tracked files elsewhere. The verb
refuses the main checkout, an unregistered folder and tracked changes (`--discard` throws them away, named), takes a removal lock that
`slot run npm`, every heavy install or build command and the install cache respect (`WORKTREE_REMOVING`), lists every junction and symlink at
any depth with lstat without entering one, unlinks each as a link and verifies its target survived, refuses if one remains, then runs
`git worktree remove --force`, `git worktree prune` and a lstat-checked delete of what is left. The branch is kept. A lane that lands with
`lane gate --push --land` is removed this way by the verb itself once dev is pushed (`--keep` skips it; [lanes.md](lanes.md) "Gate and land" step 5). The rules below are the
harness's own collector's, which unlinks through `unlinkInstallLinks` the same way.

Every worktree the harness creates is removed by the harness when its work ends, under `inline` and `orca` alike; no role
removes one by hand or keeps one alive past its owner. Before removing a Git checkout the collector preserves its binary tracked and index
patches, tracked working bytes, untracked and ignored files by opaque copies, file and link metadata, and a durable HEAD ref in the project's
`preserved/` (`cli/src/harness/worktree-preserve.ts`); reproducible install and compiler/test cache folders are excluded by
that owner. A failed copy, a changed checkout or a nested repository refuses removal. A reviewed Git-less remnant is
quarantined whole instead: `quarantineRemnant` atomically moves a canonical real direct child of this registered project's
runtime `worktrees/` into its `preserved/gc-*/checkout`, records all metadata without opening file contents, and retains every
regular byte including real installs and caches. It unlinks dependency links through `unlinkInstallLinks`, never their targets,
and verifies the regular tree and link receipt before reporting complete custody; a held link or changed tree stays explicitly
incomplete. No HEAD or Git reference is inferred. Unselected Git-less folders remain refused. A Git checkout is reaped: every Orca terminal
whose worktree it is is closed, its install links (each `node_modules` junction or symlink) are unlinked as links (never
`git worktree remove` or a recursive delete through one, which empties the install it points at, never `robocopy /MIR`), Orca forgets it, and the processes the harness started in it or that work inside it are ended and seen
gone (by pid, never by name, never the caller or Orca: `cli/src/harness/reap.ts`); then it is removed and git prunes. An
Op's worktree waits for its attempt's settle (MERGE, DISCARD, or a KEEP or REPAIR whose one patch is saved first) and goes
with its branch ([cli/README.md](../../cli/README.md) "Settling an attempt"); any other branch is kept. A folder the host still holds (EBUSY, EPERM) is left busy with its holder
recorded and never fails or blocks the settle that asked for it: the collector reaps and retries it with backoff and
tickets it for Debug at the cap (`cli/src/harness/worktree-busy.ts`).

| worktree | made by | removed when |
|---|---|---|
| an Op's (`<workflow>.ops/<task>`) | its seat start or inline step | its task settles: landed green, failed, cancelled, fenced or stalled |
| a workflow's (the Kernel's) | `kernel start` | the workflow is done or stopped and its Kernel closed; its branch stays for landing |
| a Supervisor's `[Worker]` | `supervisor dispatch` | the Supervisor accepts or rejects the worker; its branch stays for landing |
| a package edit (`pkg branch`) | `pkg branch` | Debug landed its handed-off head on main |
| a clean-verify checkout | `task verify` | its verdict is reached |
| any of the above of a retired project | its maker | `project retire`, which then detaches the repository from Orca |

The collector `starci worktree gc --execute` (run by every `supervisor tick`, and by `supervisor accept`, `reject` and a workflow step
of an ended workflow) finds every harness worktree whose owner ended, every orphan no ledger row owns, every busy one due again
and every one a retired project of the same canonical Git common directory still holds, and removes it as above; without
`--execute` it lists them (`cli/src/harness/worktree-gc.ts`). Package handoffs and busy records are scoped to that repository.
Repeated `--path <directory>` exclusively selects reviewed linked worktrees of that repository or proven Git-less direct-child
remnants of its runtime state: it sweeps nothing else, keeps existing branches and HEAD refs, and refuses primary/caller
checkouts, foreign or unproven paths, linked remnant roots, nested repositories, special files, live owners and live or ambiguous
process holders. The liveness inventory, provenance and snapshot are checked again before removal or quarantine;
`--now` bypasses no scope, preservation or liveness guard. No selected path is moved when the initial
selection contains a blocked path. Ignored custody and configuration copies remain local and are never printed.

## Not enforced yet

The CLI holds part of this folder. Until the code below lands, the rest is held by review:

- A wave's typecheck runs one `tsc` per tsconfig the changed files reach and its lint the changed files, not their reverse
  imports; its scope decision names the diff, the changed files and the commands, not the reach
  (`cli/src/harness/wave.ts`, `cli/src/core/check/scope.ts`).
- A package under `policy/quality.yaml` `runtime.compilerLint` (none today: `packages/grammar` keeps the config that refuses a
  literal, [packages.md](packages.md)) is linted by the compiler, `tsc --noEmit --noUnusedLocals --noUnusedParameters` over every
  `tsconfig*.json` it holds; a package with source and neither an ESLint config nor that entry is red `LINT_CONFIG_MISSING`,
  and one whose TypeScript sits under no tsconfig is red `TYPECHECK_CONFIG_MISSING` (`cli/src/core/check/scope.ts`).
- Debug's round after landing a `[Worker]` branch, an app session's round before it pushes, and `release push` itself run
  no wave verb: they run `starci check run`, which reuses every green row whose inputs did not change
  (`cli/src/harness/check-reuse.ts`).
