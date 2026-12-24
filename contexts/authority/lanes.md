# Lanes

A lane is one session working one branch `lane/<lane>` in its own worktree of an app, cut from the
app's integration branch (`dev`, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1, or the branch its lanes land into, PROJECT-BRANCH-4). Many lanes share one host and one
lanes folder. A lane brief is this file plus the task: read it, then call the verbs below. A lane never writes its own lock,
slot or landing script; every step that coordinates with other lanes is a verb.

## The lane's name and its folder

- **Name.** Set `STARCI_LANE=<lane>`, or work on the branch `lane/<lane>`; every verb below reads it from there (`--lane` overrides).
  A verb that cannot tell the lane refuses `LANE_UNSET`, so no lock names a lane that does not exist.
- **The lanes folder** (land status, the dev lock and run records): `--dir`, else `STARCI_LANES_DIR`, else
  `root` in `.config/lanes.yaml` ([defaults](../../.config.example/lanes.yaml)), else `<harness state>/lanes`. The coordinator sets it once per host
  with `starci config set lanes.root <dir>`. The locks and the pool are rows of the host store, the same from every folder.
- **The CLI** is the worktree's own, `node_modules/.bin/starci` after its install, so the judge is the harness the app pins. A
  global or another checkout's CLI reports false pin drift. `HFS_CLI_HFS_SKEW` refuses that run: reinstall, and use the app's own. A harness
  lane is gated by the CLI build the coordinator names (a `_cli-<sha>` worktree of the harness); `lane gate` warns at its start when that build
  lacks commits of dev that change cli/, ops/ or policy/, since it would judge by rules dev no longer holds.
- **The hooks** of a new worktree are missing: `git worktree add` leaves out what git ignores, and the folder `core.hooksPath` names (husky's `.husky/_`) is
  generated. Git then skips every hook without a word, so a commit goes in unjudged. Run `starci lane hooks` right after `git worktree add`; it needs no
  install. `npm run`, `npm exec`, `lane lock`, `app check` and `lane gate` say in one line when the folder is missing. They do not refuse: the landing gate judges the lane anyway.

## Locks

The owner's rules, in the owner's words:

> "Ko có giới hạn cho từng heavys, kể cả số gate. Chỉ có trần ram hoi."

> "phải nhả slot khi xong việc, phải mapping 1-1 để kill process nếu cần biện pháp mạnh tay"

**The only ceiling is memory.** Every compiler, linter, test run, build, install and container books its memory in one pool ([cli/README.md](../../cli/README.md) "Heavy-command governor") from
what it took before, and starts when that much is free. No number holds one back: any number of lanes install, gate and shoot at once. The host sets the pool and its floors in `.config/heavy.yaml`
([defaults](../../.config.example/heavy.yaml)). The gate itself books nothing; its steps do as they start. Early in each `lane gate`, a low disk warning lists removable landed worktrees and their
removal commands and deletes nothing (`cli/src/core/resources/disk-warning.ts`).

**A lock excludes, it never counts** ([cli/README.md](../../cli/README.md) "Locks"): one install per folder, one gate per lane, one user of the shared stack, one landing per repository.

| command | does |
|---|---|
| `starci lane lock stack -- <command...>` | holds the lock of the shared stack for exactly the command's life; it goes when the command ends or dies |
| `starci lane kill <id> [--execute]` | the last resort: ends the process tree of one row, a heavy command or the holder of a lock, and drops the row |

- **The other locks are not taken by hand.** `npm ci`, `npm install` and `lane gate` take theirs. A script of an app calls `starci npm ci`, `npm install`, `npm run` or `npm exec`
  ([cli/README.md](../../cli/README.md) "npm and docker").
- **A lock lives as long as its process**, and maps 1-1 to it. A holder that ended, failed or was signalled let it go; one that was killed outright is dropped by the next command, on evidence that
  its process is gone. Age is no evidence, and there is nothing to prune or to release by hand.
- **Read natively.** What runs and waits is `heavy_slots`, the locks are `lane_locks`, what happened to either is `slot_events`, all in the host store, the `.runtime/host-*.sqlite` of the main checkout of the harness that was written last; the
  Monitor's Máy page shows the same:
  `sqlite3 -readonly host-<8 hex>.sqlite "SELECT id, state, label, weight, taken_mb, pid, child_pid, at FROM heavy_slots; SELECT id, lane, pid, command, taken_at FROM lane_locks"`.
- **Kill by id, as a last resort.** A waiting command names the id of each row it waits for. `lane kill` prints what it would end; `--execute` ends it and logs the pid, the command and the evidence. It
  refuses a pid that now runs another program (`LANE_KILL_REUSED`) and one whose start cannot be matched (`LANE_KILL_UNPROVEN`). Kill only work that must stop; never that of a live lane you were not
  asked to stop.
- **A lane lets go of its locks.** `starci lane remove` drops every lock held for the lane as part of the removal (its dry run lists them).
- **Never hold the stack while you wait** for a review, an audit or another lane.

## The shared stack

The shared stack of an app (its dev database, its running api, its main checkout) belongs to the coordinator and the dev refresh.
A lane never runs `stack up`, never applies a migration to the shared database, never edits or installs the main checkout, and
never starts a second api against the shared database. The one exception is a coordinator hotfix ("Hotfix" below), which edits the main checkout in place
while it holds the dev lock. Whoever is allowed to touch it holds the lock `stack` for the whole of it
(`starci lane lock stack -- <command>`), leaves the main checkout fast-forwarded to the remote integration branch, never to an
unpushed lane commit, and releases. A migration a lane adds is additive and applied by the refresh once landed.

## Gate and land

The gate judges the tree once per push, never the branch while a lane works, and a newer push cancels the older run.

A lane lands on dev, so every gate of this section is the FAST level, `app check --env prod --level dev`, once per push. The levels split by cost
([project/cicd.md](../project/cicd.md) "Gate levels"): every static gate runs at the fast level as it runs at the main cut (the hfs rules without their heavy parts,
the plaintext secret scan, the managed-file sync, the declaration schemas, the docs paths, format, db), then the deps gate (local-registry pins allowed where hfs.json
declares `deps.devAllowsLocalRegistry`), types with its package builds and codegen, and the lane's own tests (the unit specs its diff touches and the ones whose closure
reaches a changed file); a screen's design needs no owner approval. The heavy gates (the contract emit, the architecture machine and the unused-symbol analysis when
their committed record no longer holds, the project and nivoos package checks, the whole test suite, lint, wiring, sonar and coverage, the build and the audit) run once
at the main cut (`--level full`); a red full run is fixed in a hardening lane before the cut. screen.yaml and audit records may be completed there.

One verb gates and lands (PROJECT-BRANCH-2):

1. `starci lane gate --push --land` in the worktree, tree committed (the check cache records an earlier gate left modified are its own output: the gate commits them first, `LANE_GATE_CACHE_DIRTY` when it cannot; a harness gate commits the records it writes after every finished run and ends with a clean `git status --porcelain`, `LANE_GATE_DIRTY_AFTER` when it does not): it merges `origin/dev`, installs when
   the merge changed a manifest or lockfile (`--install` forces a full `npm ci`; a fresh worktree is installed by the shared install below), runs `codegen` (and `build:modules` after an install), then
   under the gate lock of the lane the app's own `app push origin HEAD:lane/<lane>`, whose pre-push hook runs the fast level once. Without `--push`
   it runs `app check --env prod --level dev` only and reports the findings. A new `lane gate` of the same lane first cancels the lane's
   running gate: its process tree is killed, its lock dropped, and the new gate prints `superseded by <sha>`. A merge conflict refuses
   `LANE_GATE_CONFLICT` with its files: resolve, commit, run it again. With `--push`, right after the merge and before any install or check, the verb reads
   the remote `lane/<lane>`: when it exists and is not an ancestor of `HEAD`, git would reject the push as non-fast-forward (it does so before the hook runs, so the
   hook receives no refs), and the verb refuses `LANE_PUSH_NOT_FAST_FORWARD` with nothing checked or pushed. The fix keeps the tree: `git merge -s ours origin/lane/<lane>`
   (commit if git asks) and run the gate again, or continue under a new lane name; a force-push is never the fix (`cli/src/core/landing/lane-fast-forward.ts`, also run by `app push`).
2. Green and pushed, `--land` lands the lane at once as ONE squashed commit on `dev`, under the repository's dev lock, the check cache records
   the gate wrote committed with the lane first, re-checked only when dev moved since the gate, never forced: the rule, its refusals (`LANE_LAND_CONFLICT`, `LANE_LAND_RED`, `LANE_LAND_PUSH`) and its enforcer are
   [project/branches.md](../project/branches.md) PROJECT-BRANCH-2, stated there once.
3. After the push the landing stands, and what follows is reported, never thrown: the lane's status file (`<lanes>/_land-status/<lane>.json`,
   `starci lane status <lane>`) reads `landed` with the dev `sha` and the `migrations` it added; a harness landing that changed a published
   package publishes the dev line (`starci npm publish-dev`); and the app's dev checkout (`devSync.repos`), or after a harness publish every app's, is
   marked for its debounced sync (`starci dev sync-runner`, [project/cicd.md](../project/cicd.md) "The debounced dev sync"). A lane never runs
   the sync of the shared checkout itself.
4. A landing whose lockfile names a registry of this machine says `[skip ci]` ([packages.md](packages.md) "The local registry"): its verdict is `skipped` and nothing is watched.
   Any other landing starts the watch of the pushed sha's GitHub CI, detached so nothing waits for it (`starci lane ci-watch <sha>`,
   cli/src/core/integration/dev-ci-watch.ts). The watcher reads the push runs of the sha
   (`gh run list --commit`) until they settle or `ciWatch.minutes` (45) of `.config/settings.yaml` passes, and writes the verdict (`green`, `red`,
   `superseded` when a newer push cancelled the run, `pending` past the limit, `none`, `unreadable`) into `<lanes>/_land-status/_dev-ci/<sha>.json`
   and the `ci` of each landed lane's status. A red verdict is printed loudly in its log (`_dev-ci/<sha>.log`) and sent to the coordinator
   session `ciWatch.notifySession` names (`claude -p --resume <session>`) when one is set. A green verdict of an app then runs its automatic release
   (`starci app auto-release`, [project/branches.md](../project/branches.md) PROJECT-BRANCH-1 item 6), whose outcome the same log says. It never reverts or
   blocks dev: a red dev is fixed by a lane. The watcher stands in the repository's main checkout (its working folder, for `gh`) but runs the machine's CLI copy, `<lanes>/_cli-current/cli/dist/main.js`, never the install of the main checkout or of the lane's worktree: a process running from `node_modules/starci-harness` holds that folder for up to 45 minutes and a dev sync's swap of node_modules would refuse DEV_SYNC_SWAP (EPERM). A host with no `_cli-current` yet falls back to the caller's script and the start line says so.
5. Last, once dev is pushed, the lane's worktree is removed to save disk, the branch kept, local and remote
   (`cli/src/core/landing/land-cleanup.ts`): the same removal as `starci lane remove` (its removal lock, links unlinked as links, a lstat-checked
   delete) behind the install janitor's in-use guard, and only when the push succeeded. The command runs inside the worktree, and Windows cannot
   delete a folder a live process stands in, so it first leaves for the main checkout (`process.chdir`) and removes in-process. The guard keeps
   the worktree when a removal lock, a lock of the lane or a git operation holds it, a process works inside it, it holds uncommitted work or its
   branch has commits after the landed sha; a worktree another lane links its install into stays with that reason and a marker, so a later sweep takes it
   once the link is gone; the check-cache records under `.starcistacks/cache/` are no work and are discarded. `--keep` skips the
   removal (a lane that keeps its worktree to look at dev removes it afterwards with `starci lane remove <worktree> --execute`; an app lane and a harness lane are
   treated alike, and a worktree kept only because a process of the moment works in it leaves a marker too). Stale generated contexts files are no work; a worktree with
   other uncommitted changes is kept, and the printed line names the files and the path. A node_modules delete that hits EBUSY, EPERM or ENOTEMPTY (an antivirus scan, a shell standing in the folder) is retried with
   backoff (6 attempts, 0.5 s doubling to 8 s); if it still fails the verb leaves a marker (`<lanes>/_land-cleanup/<lane>.json`), the landing
   stands, and the next `starci lane remove <worktree> --execute` (which clears it), the next landing or `starci lane prune-installs --execute` (the janitor)
   finishes it. The verb prints one line, `worktree removed` or `kept: <reason>`; it never changes the exit code.
   A landing then sweeps the markers earlier landings left, with the same guard, and clears the marker of a folder that is gone. A shell of the caller that
   stands in another lane's worktree keeps that one. It judges no further marker after 60 seconds, prints what went and what stays with why, and never
   fails the landing.
   **The agent finishes its own landing** (owner 2026-12-24: "Với lane rồi nhớ xóa worktree"). `kept: pid <n> ... works there` is nearly always the shell of
   the agent that landed. It leaves the folder, runs `starci lane remove <worktree> --execute` from outside it, and reports the landing only with the
   worktree gone or with the reason it is not. The branch stays. Held by review.

`starci lane status` prints the dev lock, each lane's landing status and the lanes an integration branch holds that dev lacks.

Many ready lanes may land together instead, as one batch: `starci lane batch --push --land` merges them into one branch (one merge commit per lane), bumps
each changed package once, gates once and halves a red batch until the failing lanes are isolated. It is off unless `devSync.laneBatch.enabled` of the
machine's settings is true, and `lane gate` is the same either way ([../project/cicd.md](../project/cicd.md) "Batch landing").

### Landing into an integration branch

The owner's rule, in his words:

> "lane riêng vào dev2 và khi nào yêu cầu thì vào dev"

A repository may name an integration branch its lanes land into instead of dev (`landInto` of its `devSync.repos` entry, or `lane gate --push --land
--into <branch>` for one landing). Every step above then runs on that branch: `lane gate` merges `origin/<branch>`, and `--land` lands under the
branch's own lock as one squashed commit with its `Landed-lane:` trailer, writes the status and starts the CI watch; it marks no dev sync and publishes no
harness dev line, so the app's dev stack does not move. Dev takes the branch only when the owner asks: `starci dev promote --dir <app> --from <branch>`
(dry: the lanes that would arrive) and then `--execute` (dev fast-forwarded, or one merge commit, pushed under the dev lock, the dev sync marked once). A lane
never runs the promote. The rule, its refusals and its enforcers are [project/branches.md](../project/branches.md) PROJECT-BRANCH-4.

**A harness lane** (a worktree of the harness repository itself, [project/branches.md](../project/branches.md) PROJECT-BRANCH-3) runs the same verb.
`lane gate` picks the harness profile there (or `--profile harness`): it merges `origin/dev`, installs nothing at the root, runs under the
gate lock of the lane the harness FAST gate `starci check --level dev` (the install, build and typecheck of the packages the lane changed and of their
dependents, the CLI when affected, the publish checks, and the `npm test` of each of those packages that declares one, as CI's
`package (...)` jobs run it; the typechecks of those folders run together, each `tsc` and each package test booked in the pool on its own; the CLI's
own suite runs only in the train's full gate: [project/branches.md](../project/branches.md) PROJECT-BRANCH-3 item 2). A red package test refuses the gate with
`HARNESS_GATE_TEST`, the failing test names and the run's last lines, before anything is pushed; with `--push`
pushes `lane/<lane>` with git once it is green (first committing the harness check cache records the gate wrote, [harness/check-cache.md](../harness/check-cache.md), so a re-gate or another lane reuses them), and with `--land` lands it on the harness's `dev` with `git push`. Before that gate the lane's own tree is brought up to the generator: `lane gate` regenerates the
generated contexts files (`contexts/project/index.md`, anatomy.md's block and slices, every `*-sections.md`: what `starci contexts anatomy --execute` writes, and
what the train's full gate compares) and commits those that changed with the lane (cli/src/core/landing/lane-generated.ts), so a lane that edits a page never lands a
stale size line. `contexts anatomy --execute` writes into the harness of `--cwd` (else of the working folder), never into the checkout the CLI was built in.

**A harness lane that changes a published package raises its version, and `lane gate` checks it first.** Right after the merge, before any install or check, the gate runs
the release train's own comparison with npm (`judgeVersions`, the version step of `judgePlan`, through `cli/src/core/lane/version-gate.ts`), so the slip is refused
in seconds in the lane that makes it and not at the train, where it blocks every release:

- **Refused, `RELEASE_VERSION_NOT_BUMPED`:** a public package whose content the lane changed while its number is taken, because npm serves it with other content or
  the land branch already holds it (another lane landed with the same number first). The message names the package, its number, the number to raise to and the
  files. Content is what the publish judgement digests: a README counts, specs, test folders and the changelog do not.
- **Passes:** a raised number that neither npm nor the land branch holds.
- **A `REMINDER` line, never a block:** a package the land branch already held unraised and the lane did not change. It still blocks the next release, so raise it in a lane.
- **npm unreachable:** the gate says the comparison did not run. It refuses `DEPS_REGISTRY_UNREACHABLE` when the lane changed a public package (like the gate's
  fetch: an unknown is never a yes) and only reminds otherwise.

The landing's re-check repeats it for the lane's own packages when the branch moved since the gate. An app's `lane gate` never runs it, and neither does a hotfix.

**The install of a fresh lane is shared.** When the lane's lockfiles and manifests equal those of a reference install, its `node_modules` is made
by hard links from the repository's install cache (`<lanes>/_install-cache/<repo>/<key>`, keyed by the bytes of every lockfile, manifest and
`.npmrc` and by the Node and npm versions) instead of `npm ci`: the entry is filled once per key by COPYING the app's dev checkout's install when that
checkout holds a finished one with the same key, else from the first lane's own `npm ci` of the dev line's lockfile. The dev checkout is never a link
source (the running dev stack serves from it, and a write through a hard link would change a served file), and a later `npm ci` there removes names, so
no lane or entry is touched. npm's record (`node_modules/.package-lock.json`) and the `.bin` shims, which npm rewrites in place, are copied; a tool's
`node_modules/.cache` is not shared; the workspace links are junctions re-made to the lane's own folders and unlinked first when the worktree is removed.
The root lifecycle scripts of `npm ci` (`prepare` for husky and the like) run after the links. A differing lockfile, a node_modules already there, a
workspace member with an install script, a link or a removal lock on the worktree, a failed link or a failed check of the result send the lane to
`npm ci` and leave nothing behind. `STARCI_SHARED_INSTALL=off` turns it off, `copy` fills by copying. The gate prints where `node_modules` came from
and the seconds each phase took.

A lane never adds an hfs exception (that needs the owner: stop and report), never uses `--no-verify` and never force-pushes; the
pre-push hook needs `.husky/_` present. Before every commit run `git diff --cached --stat`.

## Hotfix

The owner's rule, in his words:

> ".claude thêm 1 phần là hot fix, ví dụ không cần mở lane thì fix thẳng ở chat và restart dev lại luôn hiểu không? trừ khi việc fix quá nặng. xác định rõ scope."

> "hotfix là sửa xong chạy lại luôn, không gate gì hết"

A hotfix is a small fix the **coordinator** makes directly in the app's dev checkout from the chat, with no lane and no worktree, landed on dev and restarted at
once. It is coordinator-only (`owner`, `coordinator`): a subagent never runs `starci hotfix`; it works in a lane.

| | a hotfix | a lane |
|---|---|---|
| who | the coordinator, in the chat | any lane agent, in its own worktree |
| where | the app's dev checkout, edited in place | `lane/<lane>`, a worktree |
| size | at most 5 files and 200 changed lines (added plus deleted), one repository | no limit |
| gate | none: no typecheck, hfs, secrets or spec | `lane gate`, the fast level |
| lands | one `Hotfix:` commit pushed to dev at once | `lane gate --push --land` |
| dev | restarts right away | the debounced sync |

**Scope.** The limits are `ops/hotfix.yaml` (`maxFiles`, `maxLines`), the owner's. Adding, editing and deleting files, a migration, a lockfile and a schema are all
allowed inside them. A change over either limit is refused `HOTFIX_SCOPE` with "quá lớn cho hotfix (N file / M dòng), mở lane" and goes through a lane. Typical
hotfixes: a copy or i18n string, a CSS value, a one-line logic bug, a seed typo, a config value. A hotfix is the wrong tool when the fix needs thought: open a lane.

**Use.** Edit the files in the dev checkout (an app's main checkout, or `D:/.claude` on `dev` for the harness; the CLI that runs it is the machine's
`_cli-current`, never the checkout's own build), then:

1. `starci hotfix status [--only <path>...]` (reads only): the files and lines against the limits, tracked changes outside the hotfix, whether the restart is light or full, the dev lock and whether a dev sync runs.
2. `starci hotfix land --message "<what it fixes>" [--only <path>...] [--health-url <url>] [--dry-run] [--profile harness]`.
3. `starci hotfix abort [--only <path>...] [--execute]` gives the checkout its HEAD back instead (tracked files restored, named new files deleted; dry until `--execute`).

`--only` names the hotfix's paths (a folder ends with a slash). Without it every tracked change is the hotfix and no untracked file is: a stray file of the checkout is
never swept in, so a NEW file lands only when `--only` names it. With it, a tracked change outside the list refuses `HOTFIX_FOREIGN` (nothing is committed) and a named
path with no change refuses `HOTFIX_ONLY_UNCHANGED`. The harness checkout holds other work, so `--only` is required there (`HOTFIX_ONLY_REQUIRED`). The files dev sync's local overlay rewrote (the manifests
its `install-local.json` record names and their lockfiles) are sync-owned: a hotfix neither takes them nor refuses them as foreign, and never commits them.

`hotfix land` judges only the size. Under the dev lock (the one `lane gate --land` takes) it refuses `HOTFIX_SYNC_BUSY` while a dev sync of the
checkout runs, makes ONE commit with a `Hotfix:` trailer, rebases it onto the newest `origin/dev` (a conflict puts the edit back and lands nothing) and pushes
`dev`, never forced. Then the stack restarts through `dev sync` told where the checkout was before the hotfix: **light** (only the api and/or web the change
reaches, no install and no prepare) or, when a lockfile or manifest, a migration, a schema or a workspace package changed, the **full sync steps** (npm ci,
build, migrate); the output says which and why. It waits for `--health-url` to answer 200 (without it, the restart's own health wait stands) and starts the CI
watch, which judges the commit after the fact; a red CI is the cost of skipping the gate and is fixed forward, never reverted. A failed restart or health wait
does not undo the landing: it is reported and the exit is red.

**What follows the push depends on the repository kind** (`--profile`, by default `harness` in the harness checkout, else `app`):

| | an app repo (NIVO, StarCi Next, ...) | the harness (`D:/.claude`, `--profile harness`) |
|---|---|---|
| the checkout | the app's main dev checkout, on `dev` | `D:/.claude` on `dev`; the commit is rebased onto `origin/dev` first |
| after the push | an immediate `dev sync` of the checkout, light or the full steps | nothing is a dev server, so: (1) the CLI copy is rebuilt |
| | | (2) `starci npm publish-dev` when the hotfix changes a package the apps consume |
| | | (3) every app of `devSync.repos` syncs at once, after a publish only |
| health | `--health-url`, else the restart's own wait | each app's sync prints its restart and health |

*App repo.* The restart is `dev sync` told where the checkout was before the hotfix (`since`): light, or the full sync steps when a lockfile or manifest, a migration, a
schema or a workspace package changed, the output saying which.

*Harness.* (1) When the hotfix touches `cli/`, `ops/`, `policy/`, `contexts/` or `skills/`, a new `<lanes>/_cli-<sha9>` worktree of the pushed commit is made (`git worktree
add --detach`, `npm ci` and `npm run build` in its `cli/`, under the heavy governor) and the junction `<lanes>/_cli-current` is repointed to it by renaming a new junction
into place, so the next command of the machine runs the hotfix; a failed build leaves the junction where it was and the exit is red, and old copies stay for the janitor.
(2) When the hotfix's own files change a package the apps consume (a package folder, `cli/`, `ops/` or `policy/`; never `contexts/`, `skills/` or Markdown, which
no app runs), the dev line is published (`starci npm publish-dev`: `X.Y.Z-dev.N` of each changed package and of every package that pins one, never a committed pin); a docs
or contexts hotfix publishes nothing and restarts and syncs no app, and says so. A package whose dev build fails is printed with its cause and the exit is red, while
the packages published beside it still reach the apps. (3) After a
publish, every app checkout of `devSync.repos` gets an IMMEDIATE sync with no debounce, the same marking `--land` makes after a harness publish; each app's machine
overlay (`devSync.local`) installs the new dev build, so the change shows on every app's dev within minutes without changing any app's committed pins. The output lists
each app's sync and its restart result.

**The dev checkout stays sync-owned** (only `dev sync` and a landing move it), **except during a coordinator hotfix**, which holds the dev lock from its first
step to the end of the restart and is the only thing that edits the checkout in place.

**Hotfix is the only path that skips the pre-push gate.** The skip lives in the CLI: while `hotfix land` pushes its one commit it writes a pass beside the
repository's git objects (`core/hotfix/pass.ts`), and the fast-level check the pre-push hook runs reads it. The pass covers exactly the push of that commit to `dev`
alone, while that `hotfix land` process lives and for at most 10 minutes; there is no flag, variable or setting for anything else, and an agent never skips a
gate any other way. An app whose pinned `starci-harness` predates this build still runs the fast level on a hotfix push, which is slow but correct: bump the pin.

## Shots and looks: the one web and one api server of the app

The owner's rule, in his words:

> "chốt vậy chỉ có 1 next server fe chạy thôi, lane xong f5 lại, chấp nhận giật ở fe"

> "Tương tự 1 be server"

Each app runs ONE web (Next) server and ONE api server (with its workers, one stack): the shared dev stack's. A lane never starts a web or api
server of its own to look or to shoot. It lands, the dev sync brings the change into the shared checkout, and the lane looks at the running
dev stack: `starci app look` (PROJECT-GALLERY-7 step 2b, real data) or `starci gallery shoot --port <the dev stack's web port>
[--ready-url <api health>] -- <the app's capture command, {url}>`, which waits for the api, refuses when nothing listens on
the port (`GALLERY_SHOOT_NO_SERVER`) and never starts a server. The owner refreshes the page (F5) after a land and accepts a brief flicker.
Shoot every screen you need in one go. Screens, sizes (1440 and 390) and what a shot records are the app's gallery rules
([project/gallery.md](../project/gallery.md)). A shoot or look is recorded as a harness run, so one whose caller died is stopped by the reaper
with its browser.

A back-end change that truly cannot wait for a land to be seen runs its api only under `starci lane lock stack -- <the api command>`, a job of
its own, recorded and reaped with its caller; a lane never runs a second web server. On the stack itself, `app stack up` keeps one copy of each
process: a recorded process whose port went silent is stopped before a fresh start, a port some other process already listens on refuses
`STACK_LOCAL_SECOND_COPY`, and the on-demand processes (the gallery, or any process declaring `onDemand: true`, a landing) start only with
`--with <name>`. `starci dev sync` builds the changed side and restarts it (`next start`, `node dist/...`), so each land restarts the changed side once.

`starci app look --env dev --paths <route,…> [--workspace <id>] [--widths 1440,390] [--out <dir>]` is the step 2b look of
PROJECT-GALLERY-7: against the RUNNING dev stack (it starts no server and refuses LOOK_DEV_DOWN when the declared web or api does not answer),
its browser booked in the pool, signed in as the app's seed owner the way the app's `gallery/look.json` declares (the password read from the app's
secret custody, never printed), in the installed Chrome. It writes the PNGs and `index.json` (route, width, time, the sha the dev checkout
runs) into `.starciwork/evidence/look/<stamp>-<env>/` of the app (git-ignored), or `--out`; a shot that landed on the sign-in page or
answered 4xx/5xx is listed and the verb exits 1.

## Processes and cleanup

- Kill only processes you started, by the pid you recorded; never by a command-line pattern (`node`, `next`, a script name),
  which other lanes run too. The verbs above stop what they start.
- **Orphans and temp files are reaped.** A run the harness starts for you (`lane lock`, `lane gate`, an install, `gallery shoot`, `app look`, `app check`) records its
  launchers in `<lanes>/_runs/`; once its launcher (your shell, or the agent above it) has been gone `reap.graceMinutes` of `.config/lanes.yaml`,
  `starci ops reap --execute` stops its process tree and logs it in `<lanes>/_reap.log`. Keep the launching shell alive
  for the run's life; a run started detached on purpose is reaped too. A process the harness did not record is never touched.
  `starci ops reap --temp [--temp-minutes <n>] [--execute]` sweeps stale OS temporary files safely (dry run first; `--execute` deletes).
- **Installs go back to the drive.** `starci lane prune-installs` deletes the reinstallable folders of a landed lane's worktree
  (`janitor.dirs` of `.config/lanes.yaml`: node_modules, .next, dist, .turbo, and a failed safe install's `.starci-trash-` folders), links unlinked
  first and never deleted through, the worktree, its branch and its tracked files kept, unless the worktree is live (a lock of the lane, a
  removal lock, a git operation, a process working inside it, uncommitted work, commits on its branch after the landed sha because the lane moved on to a follow-up, or a touch within `janitor.touchedMinutes`, default 60). `starci lane prune-installs [--idle-hours N] [--execute]` does the same for every
  lane worktree idle that long (dry run first: it prints what and how many MB). The next `lane gate` installs again. The same run then sweeps
  Docker (`janitor.docker`): build cache unused 72 h, dangling images and unused anonymous volumes in batches, never a named volume, a
  container or a tagged image ([../harness/host.md](../harness/host.md) "Docker's disk").
- Code first: no new unit specs, existing specs stay green; integration and e2e suites run only when asked (R12).
- At the end stop every process you started and remove the worktree with `starci lane remove <worktree> --execute` (it unlinks each
  install link first, never deletes through it, and takes the install with the worktree); keep the branch. Report what landed (the dev sha), what is open, and what needs
  the owner.
  A lane that changed a visible screen reports done only with its step 2b shots of [../project/gallery.md](../project/gallery.md)
  PROJECT-GALLERY-7 (`starci app look` on dev with real data, at 1440 and 390); without them it reports "chưa xem trên dev", never "done".
