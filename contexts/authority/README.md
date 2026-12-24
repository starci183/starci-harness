# Authority

This folder defines edit, commit, merge, push and publication authority. The check tiers apply to every role.

| file | holds |
|---|---|
| [lanes.md](lanes.md) | a lane of many on one host: its name, the machine-wide slots and their evidence-only reclaim, the shared stack, gate and land, shots, processes; the verbs a lane brief names |
| [packages.md](packages.md) | package edits by apps, and Grammar edits as content only |

## Three tiers of checks

| tier | file | when | runs |
|---|---|---|---|
| 1, branch | [branch.md](branch.md) | every edit on any branch or worktree, by any role | at most a fast typecheck or lint of exactly the touched files |
| 2, wave | [wave.md](wave.md) | once a batch lands on one tree, before it moves to main | one scoped round on the merged tree, its scope written first |
| 3, CI | [ci.md](ci.md) | after the push | the full suite; on the harness, after a green dev, the train to main, then the npm publish of new package versions and the back-merge |

Package and Grammar edits follow [packages.md](packages.md). Heavy work runs once, as late as it can and on the most
merged tree there is: a check a later tier runs anyway is not run earlier, and running everything by default is a defect.

## Roles

| role | edit | commit | merge to main | push | publish | tiers it runs |
|---|---|---|---|---|---|---|
| Owner | anything | yes | yes | yes | yes, through a push CI publishes | none required; CI judges |
| CI (the harness's promote.yml and publish.yml, as `HARNESS_BOT_TOKEN`) | the release record (`.cache/check`) and the cli-follow commit only | those two | main of the harness: dev's tip after a green dev `ci` and a green `starci check --release`, by fast-forward (`release promote`) | main (the train, cli-follow) and dev (the back-merge), never forced | yes: every version main's green `ci` tested ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20) | 3; the train runs the full harness check itself |
| Debug | harness settings (`config set`); code through its own lanes | merge commits of what it lands | dev: its lanes, a package edit branch; main moves by the train CI runs, and `release push --execute` stays Debug's when CI cannot | main (`release push --execute`, routine once green) | through CI, which publishes what the train moved to main; `release publish --execute` only as the fallback with the owner's yes (rules.md rule 5) | 2 after merging, once per batch it lands |
| app session (a chat session working in a product repository) | the product, on its branch or worktree; a `@starci` package only on a package edit branch | yes, on its own branch | the product's main, for its own branch, through the full gate (promoting `dev` to main is that step, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1) | the product's main (`release push --execute`; the dev CI watcher releases a green dev's untagged version by itself, `starci app auto-release`, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1 item 6) | no: a package edit lands in its harness lane | 1 while editing; 2 before it pushes |

The CLI records each verb's `roles` and `effect` under [the verb standard](../../cli/README.md#the-verb-standard).

## Worktrees

**A lane or agent worktree is removed only by `starci lane remove <worktree-path> [--discard] [--execute]`** (`cli/src/core/worktree/worktree-remove.ts`;
a dry run is the default). Never `git worktree remove --force`, `rmdir /S`, `robocopy` or a recursive delete on one by hand: on Windows npm
makes directory junctions (`node_modules/@scope/pkg` to a workspace folder, a node_modules to another install) that git, robocopy and
`rmdir /S` follow, so one such removal can empty another lane's node_modules and delete tracked files elsewhere. The verb
refuses the main checkout, an unregistered folder and tracked changes (`--discard` throws them away, named), takes a removal lock that
`starci npm`, every heavy install or build command and the install cache respect (`WORKTREE_REMOVING`), lists every junction and symlink at
any depth with lstat without entering one, unlinks each as a link and verifies its target survived, refuses if one remains, then runs
`git worktree remove --force`, `git worktree prune` and a lstat-checked delete of what is left. It also refuses, `--discard` or not, while another
worktree of the repository links its `node_modules` or `dist` (the root's or a package's) into this one, and names each (`WORKTREE_BORROWED`): the removal
would leave that lane without an install. That lane unlinks the link itself and runs `npm ci`, or is removed first. The branch is kept. A lane that lands with
`lane gate --push --land` is removed this way by the verb itself once dev is pushed (`--keep` skips it; [lanes.md](lanes.md) "Gate and land" step 5).

The CLI runs `git worktree add`, `remove` and `prune` one at a time per repository (`cli/src/core/worktree/worktree-turn.ts`), because git fails on a worktree
folder another git is still writing or deleting. The lock lies in the git common dir and is held only while the git command runs; the lock of a process that is
gone is taken over, and a wait past 10 minutes fails with `WORKTREE_TURN_BUSY` and the holder's pid. A git typed by hand takes no lock.

## Not enforced yet

The CLI holds part of this folder. Until the code below lands, the rest is held by review:

- A wave's typecheck runs one `tsc` per tsconfig the changed files reach and its lint the changed files, not their reverse
  imports; its scope decision names the diff, the changed files and the commands, not the reach
  (`cli/src/core/check/scope.ts`).
- A package under `policy/quality.yaml` `runtime.compilerLint` (none today: `packages/grammar` keeps the config that refuses a
  literal, [packages.md](packages.md)) is linted by the compiler, `tsc --noEmit --noUnusedLocals --noUnusedParameters` over every
  `tsconfig*.json` it holds; a package with source and neither an ESLint config nor that entry is red `LINT_CONFIG_MISSING`,
  and one whose TypeScript sits under no tsconfig is red `TYPECHECK_CONFIG_MISSING` (`cli/src/core/check/scope.ts`).
- The checks before a push and `release push` run `starci check run`, which reuses every green row whose inputs did not change
  (`cli/src/core/testing/check-reuse.ts`).
